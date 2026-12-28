/**
 * Mute rules: a word or phrase a reader writes, which mutes matching new Posts
 * in a scope they choose. A muted Post is one that, for this reader, is read,
 * never notifies, is in no Digest, and is out of Post lists unless they turn on
 * Show muted. Sources are shared, so muting changes the reader's UserPost and
 * never the Post.
 *
 * This file imports nothing: the web suites' stand-in server runs it too.
 */

export const MAX_MUTE_PHRASE_LENGTH = 100
/** Every new Post is checked against each of them. */
export const MAX_MUTE_RULES = 200

export const MUTE_FIELDS = ["title", "titleAndText"] as const
export type MuteField = (typeof MUTE_FIELDS)[number]

export type MuteScope =
    | { kind: "all" }
    /** Every Subscription under the Topic; null once the Topic is deleted. */
    | { kind: "topic"; topicId: string | null }
    | { kind: "subscription"; rssLink: string }

export const MUTE_DURATIONS = ["7d", "30d", "forever"] as const
export type MuteDuration = (typeof MUTE_DURATIONS)[number]

const DAY_MS = 24 * 60 * 60 * 1000
const DURATION_DAYS: Record<Exclude<MuteDuration, "forever">, number> = {
    "7d": 7,
    "30d": 30,
}

/** Why a Post is muted for a reader. */
export type MuteReason = { kind: "rule"; ruleId: string } | { kind: "short" }

/** Where a Post's Subscription is: its Source and the Topics that hold it. */
export type MutePlace = { rssLink: string; topicIds: readonly string[] }

/** What rules read of a Post, ready to match: made once by `muteText`. */
export type MuteText = {
    readonly title: string
    /** The content without its markup. */
    readonly text: string
    /** Null while nobody could tell. */
    readonly isShort: boolean | null
}

export class InvalidMuteRule extends Error {
    constructor(message: string) {
        super(message)
    }
}

export class MissingMuteRule extends Error {
    constructor() {
        super("This Mute rule doesn't exist")
    }
}

export class TooManyMuteRules extends Error {
    constructor() {
        super(`At most ${MAX_MUTE_RULES} Mute rules`)
    }
}

function expiry(duration: MuteDuration, now: Date): Date | undefined {
    return duration === "forever"
        ? undefined
        : new Date(now.getTime() + DURATION_DAYS[duration] * DAY_MS)
}

/** Letters as one code point and one apostrophe, so typed and printed text agree. */
export function normalized(text: string): string {
    return text.normalize("NFC").replace(/[\u2018\u2019\u02BC]/g, "'")
}

/**
 * Scripts written without spaces: a word there has no edge to find. Letters
 * they share, such as a long vowel sign, count. Marks count only when no other script
 * has them: kana voicing and Han tone marks, which Unicode gives no script.
 */
const UNSPACED_LETTER =
    /[\p{scx=Hani}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}]/u
const UNSPACED_MARK =
    /[\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Thai}\p{sc=Laoo}\p{sc=Khmr}\p{sc=Mymr}\u3099\u309A\u302A-\u302D]/u
/** A letter, mark or digit that a word could go on with. */
const WORD = `(?:(?!${UNSPACED_LETTER.source})[\\p{L}\\p{N}_]|(?!${UNSPACED_MARK.source})\\p{M})`
const isWordEdge = (char: string) => new RegExp(WORD, "u").test(char)

function phrasePattern(phrase: string): RegExp {
    const text = normalized(phrase)
    const chars = [...text]
    const body = text
        .split(" ")
        .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"))
        .join("\\s+")
    return new RegExp(
        `${isWordEdge(chars[0]!) ? `(?<!${WORD})` : ""}${body}${
            isWordEdge(chars.at(-1)!) ? `(?!${WORD})` : ""
        }`,
        "iu",
    )
}

export class MuteRule {
    readonly id: string
    readonly userId: string
    readonly phrase: string
    readonly field: MuteField
    readonly scope: MuteScope
    /** When it stops muting new Posts; absent for a rule that lasts forever. */
    readonly expiresAt?: Date
    readonly createdAt: Date
    #pattern?: RegExp

    constructor(input: {
        id: string
        userId: string
        phrase: string
        field: MuteField
        scope: MuteScope
        expiresAt?: Date
        createdAt: Date
    }) {
        const phrase = input.phrase.trim().replace(/\s+/g, " ")
        if (phrase.length === 0)
            throw new InvalidMuteRule("A Mute rule needs a word or phrase")
        if ([...phrase].length > MAX_MUTE_PHRASE_LENGTH)
            throw new InvalidMuteRule(
                `A phrase has at most ${MAX_MUTE_PHRASE_LENGTH} characters`,
            )
        this.id = input.id
        this.userId = input.userId
        this.phrase = phrase
        this.field = input.field
        this.scope = input.scope
        if (input.expiresAt) this.expiresAt = input.expiresAt
        this.createdAt = input.createdAt
    }

    static create(
        input: {
            id: string
            userId: string
            phrase: string
            field: MuteField
            scope: MuteScope
            duration: MuteDuration
        },
        now: Date,
    ): MuteRule {
        return new MuteRule({
            ...input,
            expiresAt: expiry(input.duration, now),
            createdAt: now,
        })
    }

    /** Changes what the rule does to future Posts; without a duration its end stays. */
    edit(
        change: {
            phrase: string
            field: MuteField
            scope: MuteScope
            duration?: MuteDuration
        },
        now: Date,
    ): MuteRule {
        return new MuteRule({
            id: this.id,
            userId: this.userId,
            createdAt: this.createdAt,
            phrase: change.phrase,
            field: change.field,
            scope: change.scope,
            expiresAt: change.duration
                ? expiry(change.duration, now)
                : this.expiresAt,
        })
    }

    isActive(now: Date): boolean {
        return !this.expiresAt || now.getTime() < this.expiresAt.getTime()
    }

    covers(place: MutePlace): boolean {
        const { scope } = this
        if (scope.kind === "all") return true
        if (scope.kind === "subscription")
            return scope.rssLink === place.rssLink
        return scope.topicId !== null && place.topicIds.includes(scope.topicId)
    }

    /** The phrase stands in the text as whole words, in any letter case. */
    matches(post: MuteText): boolean {
        this.#pattern ??= phrasePattern(this.phrase)
        return (
            this.#pattern.test(post.title) ||
            (this.field === "titleAndText" && this.#pattern.test(post.text))
        )
    }
}

/** Why a reader's new Post is muted: their oldest matching rule, then Hide Shorts. */
export function muteReasonFor(
    reader: {
        rules: readonly MuteRule[]
        place: MutePlace
        hideShorts: boolean
    },
    post: MuteText,
    now: Date,
): MuteReason | undefined {
    const rule = reader.rules
        .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .find(
            (rule) =>
                rule.isActive(now) &&
                rule.covers(reader.place) &&
                rule.matches(post),
        )
    if (rule) return { kind: "rule", ruleId: rule.id }
    return reader.hideShorts && post.isShort ? { kind: "short" } : undefined
}
