import { watchPlatforms } from "../../application/sources/watchPlatforms.js"
import type { PlatformGroup } from "../../domain/sources/platformHealth.js"
import type { PlatformsOff } from "../../domain/sources/platformsOff.js"
import type { PlatformHealthRepository } from "../../domain/sources/platformHealthRepository.js"
import type { JobLog, JobRuntime } from "../queue/jobRuntime.js"

export const PLATFORM_WATCH_EVERY_MS = 5 * 60 * 1000

/** Looks every few minutes for a platform that stopped working (`watchPlatforms`). */
export function registerPlatformWatch(
    jobs: JobRuntime,
    platformHealth: PlatformHealthRepository,
    platformsOff: PlatformsOff,
    options: {
        log: JobLog
        report?: (platform: PlatformGroup) => void
    },
): void {
    jobs.handle("platforms.watch", () =>
        watchPlatforms(platformHealth, platformsOff, new Date(), (failing) => {
            options.log.error(failing, "most refreshes of a platform fail")
            options.report?.(failing.platform)
        }),
    )
    jobs.schedule({
        id: "platforms.watch",
        jobName: "platforms.watch",
        every: PLATFORM_WATCH_EVERY_MS,
    })
}
