import assert from "node:assert/strict"
import { test } from "node:test"
import {
    InvalidMuteRule,
    MAX_MUTE_PHRASE_LENGTH,
    MuteRule,
    muteReasonFor,
    type MuteScope,
} from "./muteRule.js"
import { muteText } from "./muteText.js"

const now = new Date("2026-12-01T12:00:00.000Z")
const day = 24 * 60 * 60 * 1000

function rule(phrase: string, fields: Partial<MuteRule> = {}): MuteRule {
    return new MuteRule({
        id: `rule-${phrase}`,
        userId: "ada",
        phrase,
        field: "title",
        scope: { kind: "all" },
        createdAt: now,
        ...fields,
    })
}

const post = (title: string, content = "") => muteText({ title, content })

test("a phrase matches whole words in any letter case", () => {
    for (const [phrase, title, matches] of [
        ["AI", "Ai is here", true],
        ["AI", "She said so", false],
        ["AI", "The AI-first office", true],
        ["give away", "We Give  Away\na bike", true],
        ["give away", "We give it away", false],
        ["ПРИВЕТ", "Ну, привет!", true],
        ["вет", "Ну, привет!", false],
        ["Straße", "Neue straße", true],
        // Composed and decomposed letters are the same letter.
        ["café", "Cafe\u0301 news", true],
        ["cafe", "Cafe\u0301 news", false],
        ["it's", "It\u2019s live", true],
        ["C++", "Modern C++20", true],
        ["#ad", "Great shoes #ad", true],
        ["a.b", "axb", false],
        ["2026", "In 12026", false],
        // These scripts put no spaces between words.
        ["広告", "新しい広告です", true],
        ["AI", "新しいAIツール", true],
        ["AI", "データーAI", true],
        ["AI", "新しいRAIDツール", false],
        // A mark that no single letter holds is still inside its word.
        ["mbarag", "Mbarag\u0303a rehegua", false],
        ["กิน", "ไปกินข้าว", true],
        ["AI", "ใช้AIดี", true],
        // NFC has no letter for this kana with its voicing mark.
        ["live", "あ\u3099LIVE配信", true],
        ["e-mail", "Your E-Mail is full", true],
        ["give-away", "A give away", false],
        ["a/b|c", "Test a/b|c now", true],
    ] as const)
        assert.equal(
            rule(phrase).matches(post(title)),
            matches,
            `${phrase} in ${title}`,
        )
})

test("a rule reads the title, or the title and the text", () => {
    const hidden = post("Weekly", "<p>A <b>giveaway</b></p><p>today</p>")
    assert.equal(rule("giveaway").matches(hidden), false)
    const thorough = rule("giveaway", { field: "titleAndText" })
    assert.equal(thorough.matches(hidden), true)
    assert.equal(thorough.matches(post("Giveaway")), true)
    const text = (phrase: string) => rule(phrase, { field: "titleAndText" })
    // Paragraphs are apart, markup is not text, and entities are characters.
    assert.equal(text("giveawaytoday").matches(hidden), false)
    assert.equal(
        text("spam").matches(post("x", '<a href="/spam">y</a>')),
        false,
    )
    assert.equal(
        text("spam").matches(post("x", "<style>.spam{}</style>ok")),
        false,
    )
    assert.equal(text("Q&A").matches(post("x", "<p>Q&amp;A</p>")), true)
})

test("a phrase is trimmed, never empty and at most 100 characters", () => {
    assert.equal(rule("  give\n away ").phrase, "give away")
    assert.throws(() => rule(" \n "), InvalidMuteRule)
    assert.equal(
        rule("x".repeat(MAX_MUTE_PHRASE_LENGTH)).phrase.length,
        MAX_MUTE_PHRASE_LENGTH,
    )
    assert.throws(
        () => rule("x".repeat(MAX_MUTE_PHRASE_LENGTH + 1)),
        InvalidMuteRule,
    )
})

test("a rule covers every Subscription, the ones under a Topic, or one", () => {
    const place = { rssLink: "feed-a", topicIds: ["child", "parent"] }
    const covers = (scope: MuteScope) => rule("x", { scope }).covers(place)
    assert.equal(covers({ kind: "all" }), true)
    assert.equal(covers({ kind: "topic", topicId: "parent" }), true)
    assert.equal(covers({ kind: "topic", topicId: "other" }), false)
    // Its Topic was deleted.
    assert.equal(covers({ kind: "topic", topicId: null }), false)
    assert.equal(covers({ kind: "subscription", rssLink: "feed-a" }), true)
    assert.equal(covers({ kind: "subscription", rssLink: "feed-b" }), false)
})

test("a rule lasts 7 days, 30 days or forever", () => {
    const week = MuteRule.create(
        {
            id: "1",
            userId: "ada",
            phrase: "x",
            field: "title",
            scope: { kind: "all" },
            duration: "7d",
        },
        now,
    )
    assert.equal(week.expiresAt?.getTime(), now.getTime() + 7 * day)
    assert.equal(week.isActive(new Date(now.getTime() + 7 * day - 1)), true)
    assert.equal(week.isActive(new Date(now.getTime() + 7 * day)), false)
    const later = new Date(now.getTime() + 8 * day)
    const renewed = week.edit(
        {
            phrase: "y",
            field: "titleAndText",
            scope: week.scope,
            duration: "30d",
        },
        later,
    )
    assert.equal(renewed.expiresAt?.getTime(), later.getTime() + 30 * day)
    assert.deepEqual(
        [renewed.id, renewed.phrase, renewed.createdAt],
        ["1", "y", now],
    )
    const kept = week.edit({ ...week }, later)
    assert.equal(kept.expiresAt?.getTime(), week.expiresAt?.getTime())
    const forever = week.edit({ ...week, duration: "forever" }, later)
    assert.equal(forever.expiresAt, undefined)
    assert.equal(forever.isActive(new Date("2100-01-01")), true)
})

test("a new Post is muted by the reader's first matching rule, then as a Short", () => {
    const place = { rssLink: "feed-a", topicIds: [] }
    const rules = [
        rule("late", { createdAt: new Date(now.getTime() + 1) }),
        rule("post"),
        rule("elsewhere", { scope: { kind: "subscription", rssLink: "b" } }),
    ]
    const reason = (title: string, isShort?: boolean, hideShorts = true) =>
        muteReasonFor(
            { rules, place, hideShorts },
            muteText({ title, isShort }),
            now,
        )
    assert.deepEqual(reason("a late post"), {
        kind: "rule",
        ruleId: "rule-post",
    })
    assert.deepEqual(reason("a late post", true), {
        kind: "rule",
        ruleId: "rule-post",
    })
    assert.equal(reason("elsewhere"), undefined)
    assert.deepEqual(reason("clip", true), { kind: "short" })
    assert.equal(reason("clip", true, false), undefined)
    assert.equal(reason("clip", false), undefined)
    // Unknown counts as a normal video.
    assert.equal(reason("clip"), undefined)
})
