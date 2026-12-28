import assert from "node:assert/strict"
import { test } from "node:test"
import { PlatformOff, PlatformsOff, UnknownPlatform } from "./platformsOff.js"

test("the setting names platforms, in any case and spacing; nothing means none", () => {
    assert.deepEqual(PlatformsOff.from(" Telegram,twitch,, telegram ").names, [
        "telegram",
        "twitch",
    ])
    assert.deepEqual(PlatformsOff.from("").names, [])
    assert.deepEqual(PlatformsOff.from(undefined).names, [])
})

test("an unknown name, rss included, is refused with the known ones", () => {
    for (const name of ["telegrm", "rss"])
        assert.throws(
            () => PlatformsOff.from(`twitch,${name}`),
            (error) =>
                error instanceof UnknownPlatform &&
                error.message.startsWith(`Unknown platform: ${name}. `) &&
                error.message.includes("mastodon"),
        )
})

test("only the Sources and links of a platform that is off are held", () => {
    const off = PlatformsOff.from("youtube,medium,soundcloud,mastodon")
    for (const link of [
        "https://www.youtube.com/feeds/videos.xml?channel_id=UC1",
        "https://medium.com/feed/@one",
        "https://api.soundcloud.com/users/1",
        "https://mastodon.social/api/v1/accounts/13179",
    ]) {
        assert.equal(off.holds(link), true, link)
        assert.throws(() => off.refuse(link), PlatformOff, link)
    }
    for (const link of [
        "https://m.youtube.com/@name",
        "https://on.soundcloud.com/abc",
        "https://one.medium.com",
    ])
        assert.throws(() => off.refuse(link), PlatformOff, link)
    for (const link of [
        "https://t.me/s/telegram",
        "https://example.com/feed",
    ]) {
        assert.equal(off.holds(link), false, link)
        off.refuse(link)
    }
})
