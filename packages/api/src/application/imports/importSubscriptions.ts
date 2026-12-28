import { randomUUID } from "node:crypto"
import {
    ImportRunning,
    MissingImportRun,
    type ImportRun,
} from "../../domain/imports/importRun.js"
import type { ImportRunRepository } from "../../domain/imports/importRunRepository.js"
import {
    OpmlTooLarge,
    opmlSubscriptions,
    type OpmlOutline,
    type OpmlSubscriptions,
} from "../../domain/imports/opmlSubscriptions.js"
import { canonicalizeRssLink } from "../../domain/sources/canonicalizeRssLink.js"
import { exportedFeedLink } from "../../domain/sources/sourceLink.js"
import type { TopicRepository } from "../../domain/topics/topicRepository.js"
import type { Transaction } from "../transaction.js"
import type { ImportQueue } from "./runImport.js"

export interface ImportLimits {
    maxBytes: number
    maxFeeds: number
}

export interface ImportDeps {
    importRuns: ImportRunRepository
    topics: TopicRepository
    transaction: Transaction
    readOpml: (text: string) => {
        outlines: OpmlOutline[]
        ownExport: boolean
    }
    importLimits: ImportLimits
    importQueue: ImportQueue
    log: { warn(details: object, message: string): void }
    now: () => Date
    newId?: () => string
}

function read(
    opml: string,
    { readOpml, importLimits }: Pick<ImportDeps, "readOpml" | "importLimits">,
): OpmlSubscriptions {
    if (Buffer.byteLength(opml) > importLimits.maxBytes)
        throw new OpmlTooLarge()
    const { outlines, ownExport } = readOpml(opml)
    return opmlSubscriptions(outlines, {
        maxFeeds: importLimits.maxFeeds,
        ownExport,
    })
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
    { userId, opml }: { userId: string; opml: string },
    deps: Pick<ImportDeps, "readOpml" | "importLimits" | "topics">,
): Promise<{ feeds: number; groups: number; alreadySubscribed: number }> {
    const { feeds, groups } = read(opml, deps)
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

/** Records an import run, with a Topic for each of the file's groups, and queues it. */
export async function startImport(
    { userId, opml }: { userId: string; opml: string },
    deps: ImportDeps,
): Promise<ImportRun> {
    const { feeds, groups } = read(opml, deps)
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
                link,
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
