import assert from "node:assert/strict"
import { test } from "node:test"
import { generateVAPIDKeys } from "web-push"
import { vapidKeys } from "./vapidKeys.js"

const pair = generateVAPIDKeys()
const config = {
    VAPID_PUBLIC_KEY: pair.publicKey,
    VAPID_PRIVATE_KEY: pair.privateKey,
    VAPID_SUBJECT: "mailto:push@example.com",
}

test("push keys are used together or not at all", () => {
    assert.deepEqual(vapidKeys(config), {
        ...pair,
        subject: "mailto:push@example.com",
    })
    assert.equal(vapidKeys({}), undefined)
    assert.equal(
        vapidKeys({
            VAPID_PUBLIC_KEY: "",
            VAPID_PRIVATE_KEY: "",
            VAPID_SUBJECT: "",
        }),
        undefined,
    )
    assert.throws(
        () => vapidKeys({ ...config, VAPID_SUBJECT: undefined }),
        /together/,
    )
})

test("unusable push keys stop the start without showing a value", () => {
    const other = generateVAPIDKeys()
    for (const wrong of [
        { VAPID_PRIVATE_KEY: "wrong-secret" },
        { VAPID_PRIVATE_KEY: other.privateKey },
        { VAPID_SUBJECT: "not an address" },
    ])
        assert.throws(
            () => vapidKeys({ ...config, ...wrong }),
            (error: Error) =>
                /malformed/.test(error.message) &&
                !error.message.includes(Object.values(wrong)[0]!),
        )
})
