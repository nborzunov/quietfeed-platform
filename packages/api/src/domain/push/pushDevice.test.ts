import assert from "node:assert/strict"
import { test } from "node:test"
import { testPushDevice } from "../../test/support/testPushDevice.js"
import { deviceNames, InvalidPushDevice } from "./pushDevice.js"

const ends = {
    chrome: "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0",
    windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    android: "Mozilla/5.0 (Linux; Android 10; K)",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)",
}

test("a browser is named after its User-Agent", () => {
    const names: [string | undefined, string | null, string | null][] = [
        [`${ends.windows} ${ends.chrome} Safari/537.36`, "Chrome", "Windows"],
        [
            `${ends.windows} ${ends.chrome} Safari/537.36 Edg/148.0.0.0`,
            "Edge",
            "Windows",
        ],
        [
            `${ends.android} ${ends.chrome} Mobile Safari/537.36`,
            "Chrome",
            "Android",
        ],
        [
            `${ends.android} AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36`,
            "Samsung Internet",
            "Android",
        ],
        [
            "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0",
            "Firefox",
            "Linux",
        ],
        [
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
            "Safari",
            "macOS",
        ],
        [
            `${ends.iphone} Version/26.0 Mobile/15E148 Safari/604.1`,
            "Safari",
            "iPhone",
        ],
        // From the Home Screen the User-Agent names no browser.
        [`${ends.iphone} Mobile/15E148`, "Safari", "iPhone"],
        ["curl/8.0", null, null],
        [undefined, null, null],
    ]
    for (const [userAgent, browser, os] of names)
        assert.deepEqual(deviceNames(userAgent), { browser, os })
})

test("a push address is a public https name, and the keys are whole", () => {
    for (const endpoint of [
        "http://push.example.com/a",
        "https://127.0.0.1/a",
        "https://2130706433/a",
        "https://[::1]/a",
        "https://localhost/a",
        // Chromium hands this out for a subscription that no longer works.
        "https://permanently-removed.invalid/fcm/send/a",
        "https://push.example.com:8443/a",
        "https://user:secret@push.example.com/a",
        "nonsense",
        `https://push.example.com/${"a".repeat(2048)}`,
    ])
        assert.throws(
            () => testPushDevice({ userId: "u", endpoint }),
            InvalidPushDevice,
            endpoint,
        )
    const { keys } = testPushDevice({ userId: "u" })
    for (const broken of [
        { ...keys, p256dh: keys.p256dh.slice(4) },
        { ...keys, auth: "c2hvcnQ" },
    ])
        assert.throws(
            () => testPushDevice({ userId: "u", keys: broken }),
            InvalidPushDevice,
        )
})
