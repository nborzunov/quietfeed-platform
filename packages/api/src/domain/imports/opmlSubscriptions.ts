import { MAX_TOPIC_NAME_LENGTH } from "../topics/topicTree.js"

/*
 * What an OPML file means here: which outlines are feeds and which are groups.
 * The inverse of the export (`api/opml.ts`), so our own file imports back whole.
 */

/** One `<outline>`, in file order: a parent comes before what it holds. */
export type OpmlOutline = {
    /** Index of the outline around it; null in the body itself. */
    parent: number | null
    /** By lowercase name: readers write `xmlUrl`, `xmlurl` and `XMLURL`. */
    attributes: Readonly<Record<string, string>>
}

export type OpmlFeed = {
    link: string
    title?: string
    /** Index in `groups`; null outside any group. */
    group: number | null
}

/** A group becomes a Topic. */
export type OpmlGroup = { name: string; parent: number | null }

export type OpmlSubscriptions = { feeds: OpmlFeed[]; groups: OpmlGroup[] }

export class InvalidOpml extends Error {
    constructor() {
        super("This file is not OPML")
    }
}

export class OpmlTooLarge extends Error {
    constructor() {
        super("This file is larger than an import may be")
    }
}

export class TooManyOpmlFeeds extends Error {
    constructor() {
        super("This file lists more feeds than an import may hold")
    }
}

export class NoOpmlFeeds extends Error {
    constructor() {
        super("This file lists no feeds")
    }
}

const MAX_TITLE_LENGTH = 500

/** The Source link of our own export, which the feed's address may differ from. */
const OWN_SOURCE_LINK = "mc:sourcelink"

function clean(value: string | undefined, length: number): string {
    // PostgreSQL stores no NUL.
    const text = (value ?? "").replaceAll("\0", "").trim()
    return [...text].slice(0, length).join("").trim()
}

/** A plain link names a Source without a feed only in our own export. */
function linkOf(
    { attributes }: OpmlOutline,
    ownExport: boolean,
): string | undefined {
    const link =
        attributes[OWN_SOURCE_LINK] ||
        attributes["xmlurl"] ||
        (ownExport && attributes["type"] === "link" && attributes["url"]) ||
        ""
    // Some readers write `feed://host/path` or `feed:https://host/path`.
    const address = link
        .replaceAll("\0", "")
        .trim()
        .replace(/^feed:(?=https?:)/i, "")
        .replace(/^feed:\/\//i, "http://")
    return address || undefined
}

/**
 * The feeds and groups of a file. A feed listed twice counts once, in its first
 * place, because a Subscription is in one Topic. Groups with the same name in
 * the same place are one; what an unnamed group holds moves up a level.
 */
export function opmlSubscriptions(
    outlines: readonly OpmlOutline[],
    { maxFeeds, ownExport = false }: { maxFeeds: number; ownExport?: boolean },
): OpmlSubscriptions {
    const feeds = new Map<string, OpmlFeed>()
    const groups: OpmlGroup[] = []
    const groupsByName = new Map<string, number>()
    /** The group each outline's children are in. */
    const inside: (number | null)[] = []
    const parents = new Set(outlines.map(({ parent }) => parent))

    outlines.forEach((outline, index) => {
        const group = outline.parent === null ? null : inside[outline.parent]!
        const { text, title } = outline.attributes
        const link = linkOf(outline, ownExport)
        inside.push(group)
        if (link) {
            const name = clean(title || text, MAX_TITLE_LENGTH)
            if (!feeds.has(link))
                feeds.set(link, {
                    link,
                    group,
                    ...(name && name !== link ? { title: name } : {}),
                })
            return
        }
        // Our export writes an empty Topic as an outline with a name only.
        const empty = Object.keys(outline.attributes).every((name) =>
            ["text", "title"].includes(name),
        )
        if (!parents.has(index) && !empty) return
        const name = clean(text || title, MAX_TOPIC_NAME_LENGTH)
        if (!name) return
        const key = JSON.stringify([group, name.toLowerCase()])
        const known = groupsByName.get(key)
        if (known !== undefined) return void (inside[index] = known)
        groupsByName.set(key, groups.length)
        inside[index] = groups.length
        groups.push({ name, parent: group })
    })

    if (feeds.size > maxFeeds || groups.length > maxFeeds)
        throw new TooManyOpmlFeeds()
    if (feeds.size === 0) throw new NoOpmlFeeds()
    return { feeds: [...feeds.values()], groups }
}
