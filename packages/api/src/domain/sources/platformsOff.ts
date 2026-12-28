import { platformGroupOf, type PlatformGroup } from "./platformHealth.js"
import { platformAt, PLATFORM_NAMES, type PlatformName } from "./sourceLink.js"

/** The setting names something that is not a platform. */
export class UnknownPlatform extends Error {
    constructor(names: readonly string[]) {
        super(
            `Unknown platform: ${names.join(", ")}. Known platforms: ${PLATFORM_NAMES.join(", ")}`,
        )
    }
}

/** The operator switched this Source's platform off: it is not asked for anything. */
export class PlatformOff extends Error {
    constructor(readonly platform: PlatformGroup) {
        super(`The platform ${platform} is switched off`)
    }
}

/**
 * The due Sources of a platform that is off are given new times spread over
 * this long, again and again, so that they do not all wait for the moment it
 * is switched on.
 */
export const OFF_SOURCES_SPREAD_MS = 3 * 60 * 60 * 1000
/** A page of older Posts looks again this often whether its platform is on. */
export const OFF_PAGE_WAIT_MS = 60 * 60 * 1000

/**
 * The platforms the operator switched off (`PLATFORMS_OFF`). Their Sources are
 * neither read nor added; what is stored stays readable. RSS cannot be off.
 */
export class PlatformsOff {
    static readonly none = new PlatformsOff([])

    constructor(readonly names: readonly PlatformName[]) {}

    /** From names separated by commas; throws `UnknownPlatform`. */
    static from(setting = ""): PlatformsOff {
        const given = setting
            .split(",")
            .map((name) => name.trim().toLowerCase())
            .filter((name) => name.length > 0)
        const names = PLATFORM_NAMES.filter((name) => given.includes(name))
        const unknown = given.filter(
            (name) => !names.some((known) => known === name),
        )
        if (unknown.length > 0) throw new UnknownPlatform(unknown)
        return new PlatformsOff(names)
    }

    includes(platform: PlatformGroup): boolean {
        return this.names.some((name) => name === platform)
    }

    /** Whether a stored Source is on a platform that is off. */
    holds(rssLink: string): boolean {
        return this.includes(platformGroupOf(rssLink))
    }

    /**
     * Throws `PlatformOff` for a pasted link, or the Source link it led to,
     * of a platform that is off. A Mastodon link shows only once it is
     * resolved, because any site may be a server.
     */
    refuse(link: string): void {
        const platform = platformAt(new URL(link))
        if (platform && this.includes(platform)) throw new PlatformOff(platform)
    }
}
