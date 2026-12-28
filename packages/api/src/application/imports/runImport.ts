import {
    type ImportEntry,
    type ImportOutcome,
    type ImportRound,
} from "../../domain/imports/importRun.js"
import type { ImportRunRepository } from "../../domain/imports/importRunRepository.js"
import type { EventPayloads } from "../../domain/events/payloads.js"
import {
    RefreshesBusy,
    SourceUnavailable,
} from "../../domain/sources/refreshPolicy.js"
import { siteOf } from "../../domain/sources/site.js"
import {
    AlreadySubscribed,
    type Subscription,
} from "../../domain/subscriptions/subscription.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import type { PreviewFeedDeps } from "../feeds/previewFeed.js"
import { previewFeed } from "../feeds/previewFeed.js"
import { followedAddresses } from "./importSubscriptions.js"
import type { StoredSourceLinks } from "../sources/storedSourceLinks.js"
import {
    subscribeToSource,
    type SubscribeDeps,
} from "../subscriptions/subscribeToSource.js"

export interface ImportQueue {
    enqueueImport(run: ImportRound): Promise<void>
}

export type RunImportDeps = PreviewFeedDeps &
    SubscribeDeps & {
        importRuns: ImportRunRepository
        topics: TopicRepository
        /** Knows the link of a stored Source without asking its platform. */
        followedLinks: StoredSourceLinks
        /** Waits for the site's turn, so that a file full of one site's feeds is gentle on it. */
        takeTurn: (link: string, signal: AbortSignal) => Promise<void>
        /** The API's code for an error a reader can cause; undefined for any other. */
        errorCode: (error: unknown) => string | undefined
        events: {
            publish(
                name: "import.progress",
                payload: EventPayloads["import.progress"],
            ): Promise<void>
        }
        log: { warn(details: object, message: string): void }
        now: () => Date
    }

/** The page behind the link has several feeds; only the reader can pick one. */
class SeveralFeeds extends Error {}

/** Live progress at most this often: known feeds take no time at all. */
const PROGRESS_EVERY_MS = 500

type Result = { outcome: ImportOutcome; error?: string }

/** Someone who followed the Source before gets it back as an import leaves it, not as it was. */
async function placeImported(
    { userId, rssLink }: Subscription,
    topicId: string | null,
    deps: Pick<RunImportDeps, "subscriptions" | "topics">,
) {
    await deps.subscriptions.saveNotify(userId, rssLink, { notify: false })
    if (topicId === null) return
    const tree = await deps.topics.load(userId, { forUpdate: true })
    if (!tree.topics.some(({ id }) => id === topicId)) return
    await deps.topics.save(
        tree,
        tree.moveSubscription(rssLink, { parentId: topicId }),
    )
}

/** The path of Add a subscription, for one feed of the file. */
async function follow(
    entry: ImportEntry,
    userId: string,
    deps: RunImportDeps,
    signal: AbortSignal,
): Promise<ImportOutcome> {
    const follows = async (rssLink: string) => {
        const known = await deps.subscriptions.find(userId, rssLink)
        if (known && !known.removedAt) return true
        // Or the feed's address of an account followed by another link.
        return (await deps.subscriptions.listByUser(userId)).some(
            (own) =>
                !own.removedAt &&
                followedAddresses(own.rssLink).includes(rssLink),
        )
    }
    let asked = false
    const turn = async () => {
        if (!asked) await deps.takeTurn(entry.link, signal)
        asked = true
    }
    const rssLink = await deps.followedLinks.resolve(entry.link, turn)
    if (await follows(rssLink)) return "alreadySubscribed"
    const heldUntil = await deps.siteWaits.heldUntil(
        siteOf(rssLink),
        deps.now(),
    )
    if (heldUntil)
        throw new SourceUnavailable(
            "Its site asked us to wait",
            heldUntil.getTime(),
        )
    await turn()
    const found = await previewFeed(
        { userId, rawRssLink: rssLink },
        { ...deps, sourceLinks: deps.followedLinks },
    )
    if ("choices" in found) throw new SeveralFeeds()
    await subscribeToSource(
        { userId, rawRssLink: found.rssLink },
        { ...deps, sourceLinks: deps.followedLinks },
        (subscription) => placeImported(subscription, entry.topicId, deps),
    )
    return "subscribed"
}

async function resultOf(
    entry: ImportEntry,
    userId: string,
    deps: RunImportDeps,
    signal: AbortSignal,
): Promise<Result> {
    try {
        return { outcome: await follow(entry, userId, deps, signal) }
    } catch (error) {
        if (signal.aborted || error instanceof RefreshesBusy) throw error
        if (error instanceof AlreadySubscribed)
            return { outcome: "alreadySubscribed" }
        if (error instanceof SeveralFeeds)
            return { outcome: "failed", error: "several-feeds" }
        const code = deps.errorCode(error)
        // One feed that breaks us must not end the import of the others.
        if (!code)
            deps.log.warn({ err: error, link: entry.link }, "import failed")
        return { outcome: "failed", error: code ?? "internal" }
    }
}

/**
 * Gives up to `feeds` waiting feeds of a run their turn. Each outcome is stored
 * at once, so a restart goes on where it stopped. A feed that got no turn to
 * refresh ends the run's turn with its position, to come back to later; the
 * one at `giveUpOn` is reported as failed instead.
 */
export async function runImport(
    { id, userId }: Pick<ImportRound, "id" | "userId">,
    deps: RunImportDeps,
    {
        feeds,
        signal,
        giveUpOn,
    }: { feeds: number; signal: AbortSignal; giveUpOn?: number },
): Promise<"waiting" | "finished" | { busyAt: number }> {
    const publish = async (state: "running" | "finished") => {
        try {
            await deps.events.publish("import.progress", {
                userId,
                runId: id,
                state,
                ...(await deps.importRuns.progress(id)),
            })
        } catch (err) {
            // The report is read over REST; live progress is a comfort.
            deps.log.warn({ err, run: id }, "import progress not published")
        }
    }
    let publishedAt = -Infinity
    let unpublished = false
    for (let turn = 0; turn < feeds; turn += 1) {
        if (signal.aborted) return "waiting"
        const entry = await deps.importRuns.nextWaiting(id)
        if (!entry) {
            if (await deps.importRuns.finish(id, deps.now()))
                await publish("finished")
            return "finished"
        }
        let result: Result
        try {
            result = await resultOf(entry, userId, deps, signal)
        } catch (error) {
            if (signal.aborted) return "waiting"
            if (!(error instanceof RefreshesBusy)) throw error
            if (entry.position !== giveUpOn) {
                // The count stays on screen for the whole wait.
                if (unpublished) await publish("running")
                return { busyAt: entry.position }
            }
            result = { outcome: "failed", error: "unavailable" }
        }
        await deps.importRuns.record(id, entry.position, result)
        unpublished = true
        const at = performance.now()
        if (at - publishedAt < PROGRESS_EVERY_MS) continue
        publishedAt = at
        await publish("running")
        unpublished = false
    }
    return "waiting"
}
