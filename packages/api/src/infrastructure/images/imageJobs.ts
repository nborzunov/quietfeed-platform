import {
    archiveImage,
    type ArchiveImageDeps,
} from "../../application/images/archiveImage.js"
import {
    backfillImages,
    DEFAULT_BACKFILL_OPTIONS,
    type BackfillCursor,
    type BackfillImagesDeps,
    type BackfillOptions,
} from "../../application/images/backfillImages.js"
import type {
    ImageArchiveQueue,
    ImageArchiveRequests,
} from "../../application/images/imageArchive.js"
import {
    requestImageArchive,
    type RequestImageArchiveDeps,
} from "../../application/images/requestImageArchive.js"
import type { ImageUse } from "../../domain/images/imageSizes.js"
import { batches } from "../db/batches.js"
import type { JobLog, JobRuntime, JobSchedule } from "../queue/jobRuntime.js"
import { deterministicJobId } from "../queue/jobs.js"
import { originUrlHash } from "./postgresImageAssetRepository.js"

export interface ArchiveJobData {
    originUrl: string
    /** How the image is shown (#80); missing (and in jobs queued before #80): every size. */
    uses?: ImageUse[]
}

export interface BackfillJobData {
    /** Shared by every step of one run; the first step takes its own job id. */
    runId?: string
    cursor?: BackfillCursor
    /** Consecutive steps postponed because the archive queue was backed up. */
    waits?: number
}

/** Daily sweep at 03:30 UTC; it also re-queues archive jobs lost while Redis was down. */
export const IMAGE_BACKFILL_SCHEDULE: JobSchedule = {
    id: "image.backfill",
    jobName: "image.backfill",
    pattern: "30 3 * * *",
}

export interface ImageJobSettings {
    /** Pause between backfill steps. */
    backfillDelayMs: number
    /** A backfill step waits while more archive jobs than this are queued. */
    backlogLimit: number
    backfill: BackfillOptions
}

export const DEFAULT_IMAGE_JOB_SETTINGS: ImageJobSettings = {
    backfillDelayMs: 5_000,
    backlogLimit: 500,
    backfill: DEFAULT_BACKFILL_OPTIONS,
}

/**
 * BullMQ takes jobs without a priority before any prioritized job, so `low`
 * images wait until no normal image is queued.
 */
const LOW_PRIORITY = 100

/** Jobs added to Redis at the same time: a Source may have 20,000 images. */
const ENQUEUE_BATCH = 100

/** One archive job per origin URL: later adds, whatever their uses, collapse into it. */
export function archiveJobId(originUrl: string): string {
    return deterministicJobId("image.archive", originUrlHash(originUrl))
}

export function bullmqImageArchiveQueue(jobs: JobRuntime): ImageArchiveQueue {
    return {
        async enqueue(originUrls, options = {}) {
            const priority =
                options.priority === "low" ? LOW_PRIORITY : undefined
            for (const batch of batches(originUrls, ENQUEUE_BATCH))
                await Promise.all(
                    batch.map((originUrl) => {
                        const uses = options.uses?.get(originUrl)
                        return jobs.enqueue<ArchiveJobData>(
                            "image.archive",
                            {
                                originUrl,
                                // No uses, like an empty list: every size.
                                ...(uses?.length ? { uses: [...uses] } : {}),
                            },
                            {
                                jobId: archiveJobId(originUrl),
                                ...(priority ? { priority } : {}),
                            },
                        )
                    }),
                )
        },
    }
}

/** Ingest-time requests: failures are logged, never thrown; the backfill retries them. */
export function imageArchiveRequests(
    deps: RequestImageArchiveDeps,
    log: Pick<JobLog, "warn">,
): ImageArchiveRequests {
    return {
        async request(originUrls, options) {
            try {
                await requestImageArchive(originUrls, deps, options)
            } catch (error) {
                log.warn(
                    { err: error, images: originUrls.length },
                    "could not queue image archiving",
                )
            }
        },
    }
}

function cursorKey(cursor: BackfillCursor): string {
    if (cursor.phase === "sources") return "sources"
    return `posts-${cursor.afterPostId ?? ""}`
}

/**
 * Registers the archive and backfill handlers and the daily backfill schedule.
 * Each backfill step handles one batch, then queues the next step with a delay
 * and a deterministic id (run, cursor), so a crashed step resumes where it was
 * and a duplicate step collapses into one.
 */
export function registerImageJobs(
    jobs: JobRuntime,
    deps: ArchiveImageDeps & BackfillImagesDeps,
    options: { log: JobLog; settings?: Partial<ImageJobSettings> },
): void {
    const settings = { ...DEFAULT_IMAGE_JOB_SETTINGS, ...options.settings }
    jobs.configureQueue("images", { concurrency: 2, globalConcurrency: 4 })

    jobs.handle<ArchiveJobData>("image.archive", async (job, { signal }) => {
        const asset = await archiveImage(job.data.originUrl, deps, {
            signal,
            uses: job.data.uses,
        })
        if (asset.status === "failed") {
            options.log.info(
                { originUrl: asset.originUrl, reason: asset.lastError },
                "image not archived; the provider URL stays in use",
            )
        }
        return { status: asset.status }
    })

    jobs.handle<BackfillJobData>("image.backfill", async (job) => {
        const runId = job.data.runId ?? String(job.id ?? Date.now())
        const cursor = job.data.cursor ?? { phase: "sources" }
        const waiting = await jobs.queue("images").getWaitingCount()
        let next: BackfillCursor
        let waits = 0
        if (waiting > settings.backlogLimit) {
            next = cursor
            waits = (job.data.waits ?? 0) + 1
        } else {
            const step = await backfillImages(cursor, deps, settings.backfill)
            if (!step.next) return { done: true }
            next = step.next
        }
        await jobs.enqueue<BackfillJobData>(
            "image.backfill",
            { runId, cursor: next, waits },
            {
                jobId: deterministicJobId(
                    "image.backfill",
                    runId,
                    cursorKey(next),
                    waits,
                ),
                delay: settings.backfillDelayMs,
            },
        )
        return { next }
    })

    jobs.schedule(IMAGE_BACKFILL_SCHEDULE)
}
