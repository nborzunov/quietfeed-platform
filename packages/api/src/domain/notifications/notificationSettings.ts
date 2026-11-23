import { DIGEST_FREQUENCIES, type DigestFrequency } from "../digests/digest.js"

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7

export const DEFAULT_TIMEZONE = "UTC"
export const DEFAULT_DIGEST_WEEKDAY: IsoWeekday = 5
export const DEFAULT_DIGEST_TIME = "12:00"

const DIGEST_TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

export class InvalidNotificationSettings extends Error {
    constructor(message: string) {
        super(message)
    }
}

export function isTimeZone(value: string): boolean {
    if (value.trim().length === 0) return false
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: value })
        return true
    } catch {
        return false
    }
}

export type DigestScheduleInput = {
    enabled: boolean
    frequency: DigestFrequency
    weekday: IsoWeekday
    /** `HH:MM`, 24-hour, in the user's time zone. */
    time: string
    /** Saved Digest Email choice; applies only while the global Email channel is on. */
    email: boolean
}

export type DigestScheduleChange = Partial<DigestScheduleInput>

/** When and how a user receives Digests. In-app delivery is always on. */
export class DigestSchedule {
    readonly enabled: boolean
    readonly frequency: DigestFrequency
    readonly weekday: IsoWeekday
    readonly time: string
    readonly email: boolean

    constructor(input: DigestScheduleInput) {
        if (!DIGEST_FREQUENCIES.includes(input.frequency))
            throw new InvalidNotificationSettings("Digest frequency is invalid")
        if (
            !Number.isInteger(input.weekday) ||
            input.weekday < 1 ||
            input.weekday > 7
        )
            throw new InvalidNotificationSettings("Digest weekday is invalid")
        if (!DIGEST_TIME.test(input.time))
            throw new InvalidNotificationSettings("Digest time is invalid")

        this.enabled = input.enabled
        this.frequency = input.frequency
        this.weekday = input.weekday
        this.time = input.time
        this.email = input.email
    }

    static defaults(): DigestSchedule {
        return new DigestSchedule({
            enabled: false,
            frequency: "daily",
            weekday: DEFAULT_DIGEST_WEEKDAY,
            time: DEFAULT_DIGEST_TIME,
            email: false,
        })
    }

    with(change: DigestScheduleChange): DigestSchedule {
        return new DigestSchedule({ ...this, ...definedOnly(change) })
    }

    /** Minutes after local midnight. */
    get minuteOfDay(): number {
        const [hours, minutes] = this.time.split(":").map(Number)
        return hours! * 60 + minutes!
    }
}

/**
 * A user's notification channels, Digest schedule and the time zone the schedule uses.
 * Global channels mask per-item choices without erasing them: turning global Email
 * off or on never changes the Digest or Subscription Email choices.
 */
export class NotificationSettings {
    readonly userId: string
    /** IANA time zone; null until detected or chosen. */
    readonly timezone: string | null
    /** Global Email channel. */
    readonly emailEnabled: boolean
    readonly digest: DigestSchedule

    constructor(input: {
        userId: string
        timezone: string | null
        emailEnabled: boolean
        digest: DigestSchedule
    }) {
        const userId = input.userId.trim()
        if (userId.length === 0)
            throw new InvalidNotificationSettings("User id is required")
        if (input.timezone !== null && !isTimeZone(input.timezone))
            throw new InvalidNotificationSettings("Time zone is invalid")

        this.userId = userId
        this.timezone = input.timezone
        this.emailEnabled = input.emailEnabled
        this.digest = input.digest
    }

    static defaults(userId: string): NotificationSettings {
        return new NotificationSettings({
            userId,
            timezone: null,
            emailEnabled: true,
            digest: DigestSchedule.defaults(),
        })
    }

    /** The zone schedules run in: the saved one, or UTC until one is saved. */
    get effectiveTimezone(): string {
        return this.timezone ?? DEFAULT_TIMEZONE
    }

    changeTimezone(timezone: string): NotificationSettings {
        return new NotificationSettings({ ...this, timezone })
    }

    /** Changes only the global channel; per-item choices stay as saved. */
    changeChannels(change: { email: boolean }): NotificationSettings {
        return new NotificationSettings({ ...this, emailEnabled: change.email })
    }

    changeDigest(change: DigestScheduleChange): NotificationSettings {
        return new NotificationSettings({
            ...this,
            digest: this.digest.with(change),
        })
    }

    /** Whether a ready Digest is also emailed: Digest Email checked and global Email on. */
    get emailsDigests(): boolean {
        return this.digest.enabled && this.digest.email && this.emailEnabled
    }
}

function definedOnly<T extends object>(value: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(value).filter(([, entry]) => entry !== undefined),
    ) as Partial<T>
}
