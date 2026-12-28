import {
    mostRefreshesFail,
    PLATFORM_ALERT_AGAIN_AFTER_MS,
    PLATFORM_JUDGED_OVER_MS,
    REFRESHES_KEPT_MS,
    type PlatformAttempts,
} from "../../domain/sources/platformHealth.js"
import type { PlatformsOff } from "../../domain/sources/platformsOff.js"
import type { PlatformHealthRepository } from "../../domain/sources/platformHealthRepository.js"

/**
 * Tells the operator about each platform most refreshes of which fail, again
 * only after a while (never about one that is off), and deletes old counts. All it knows is stored, so it
 * may run on any instance, or on several at once.
 */
export async function watchPlatforms(
    platformHealth: PlatformHealthRepository,
    platformsOff: PlatformsOff,
    now: Date,
    report: (failing: PlatformAttempts) => void,
): Promise<void> {
    const ago = (ms: number) => new Date(now.getTime() - ms)
    await platformHealth.forgetBefore(ago(REFRESHES_KEPT_MS))
    const platforms = await platformHealth.attemptsSince(
        ago(PLATFORM_JUDGED_OVER_MS),
    )
    for (const attempts of platforms) {
        if (platformsOff.includes(attempts.platform)) continue
        if (!mostRefreshesFail(attempts)) continue
        const toldBefore = ago(PLATFORM_ALERT_AGAIN_AFTER_MS)
        if (await platformHealth.claimAlert(attempts.platform, now, toldBefore))
            report(attempts)
    }
}
