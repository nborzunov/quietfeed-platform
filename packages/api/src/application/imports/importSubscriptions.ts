import { randomUUID } from "node:crypto"
import {
    ImportRunning,
    MissingImportRun,
    type ImportRun,
} from "../../domain/imports/importRun.js"
import type { ImportRunRepository } from "../../domain/imports/importRunRepository.js"
import {
    ImportFileTooLarge,
    type ImportedSubscriptions,
} from "../../domain/imports/importedSubscriptions.js"
import { canonicalizeRssLink } from "../../domain/sources/canonicalizeRssLink.js"
import {
    isPersonalFeed,
    withoutPersonalPart,
} from "../../domain/sources/personalFeed.js"
import { exportedFeedLink } from "../../domain/sources/sourceLink.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import type { Transaction } from "../transaction.js"
import type { ImportQueue } from "./runImport.js"

export interface ImportLimits {
    maxBytes: number
    maxFeeds: number
}

/** Reads a file of any format an import takes; throws `InvalidImportFile` for others. */
export type ReadImportFile = (
    text: string,
    limits: Pick<ImportLimits, "maxFeeds">,
) => ImportedSubscriptions

export interface ImportDeps {
    importRuns: ImportRunRepository
    topics: TopicRepository
    transaction: Transaction
    readImportFile: ReadImportFile
    importLimits: ImportLimits
    importQueue: ImportQueue
    log: { warn(details: object, message: string): void }
    now: () => Date
    newId?: () => string
}

function read(
    file: string,
    {
        readImportFile,
        importLimits,
    }: Pick<ImportDeps, "readImportFile" | "importLimits">,
): ImportedSubscriptions {
    if (Buffer.byteLength(file) > importLimits.maxBytes)
        throw new ImportFileTooLarge()
    return readImportFile(file, importLimits)
}

function canonical(link: string): string {
    try {
        return canonicalizeRssLink(link)
    } catch {
        return link
    }
}

/** What a file may call a followed Source: its link, or the feed our export names. */
export function followedAddresses(rssLink: string): string[] {
    return [rssLink, exportedFeedLink(rssLink) ?? rssLink]
}

/**
 * What a file holds, before anything is imported. Nothing is asked outside, so
 * a followed account written in an unusual way may not count as subscribed yet.
 */
export async function previewImport(
    { userId, file }: { userId: string; file: string },
    deps: Pick<ImportDeps, "readImportFile" | "importLimits" | "topics">,
): Promise<{ feeds: number; groups: number; alreadySubscribed: number }> {
    const { feeds, groups } = read(file, deps)
    const { subscriptions } = await deps.topics.load(userId)
    const followed = new Set(
        subscriptions.flatMap(({ rssLink }) => followedAddresses(rssLink)),
    )
    return {
        feeds: feeds.length,
        groups: groups.length,
        alreadySubscribed: feeds.filter(({ link }) =>
            followed.has(canonical(link)),
        ).length,
    }
}

/** The API's code for `PersonalFeed`, stored like any failed feed's. */
const PERSONAL_FEED_CODE = "personal-feed"

/** Records an import run, with a Topic for each of the file's groups, and queues it. */
export async function startImport(
    { userId, file }: { userId: string; file: string },
    deps: ImportDeps,
): Promise<ImportRun> {
    const { feeds, groups } = read(file, deps)
    const newId = deps.newId ?? randomUUID
    const run = await deps.transaction(async () => {
        // Locks the reader's Topics, so two confirmations come one after the other.
        const tree = await deps.topics.load(userId, { forUpdate: true })
        const latest = await deps.importRuns.find(userId)
        if (latest && !latest.finishedAt) throw new ImportRunning()
        const { tree: next, topicIds } = tree.withGroups(groups, newId)
        await deps.topics.save(tree, next)
        const run: ImportRun = {
            id: newId(),
            userId,
            round: 0,
            startedAt: deps.now(),
            entries: feeds.map(({ link, title, group }, position) => ({
                position,
                // A member's own address is not kept, not even in the report.
                ...(isPersonalFeed(link)
                    ? {
                          link: withoutPersonalPart(
                              link,
                              `removed-${position}`,
                          ),
                          outcome: "failed" as const,
                          error: PERSONAL_FEED_CODE,
                      }
                    : { link }),
                ...(title ? { title } : {}),
                topicId: group === null ? null : topicIds[group]!,
            })),
        }
        await deps.importRuns.replace(run)
        return run
    })
    await queue(run, deps)
    return run
}

/** "Try failed again": only the failed feeds of the latest run get another turn. */
export async function retryImport(
    userId: string,
    deps: Pick<
        ImportDeps,
        "importRuns" | "topics" | "transaction" | "importQueue" | "log"
    >,
): Promise<ImportRun> {
    await deps.transaction(async () => {
        await deps.topics.load(userId, { forUpdate: true })
        const latest = await deps.importRuns.find(userId)
        if (!latest) throw new MissingImportRun()
        if (!latest.finishedAt) throw new ImportRunning()
        if (latest.entries.some(({ outcome }) => outcome === "failed"))
            await deps.importRuns.retryFailed(latest)
    })
    const run = await deps.importRuns.find(userId)
    if (!run) throw new MissingImportRun()
    if (!run.finishedAt) await queue(run, deps)
    return run
}

/** The run is stored: without Redis the reconciler queues it later. */
async function queue(
    run: ImportRun,
    deps: Pick<ImportDeps, "importQueue" | "log">,
) {
    try {
        await deps.importQueue.enqueueImport(run)
    } catch (err) {
        deps.log.warn({ err, run: run.id }, "import not queued yet")
    }
}
