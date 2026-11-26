import assert from "node:assert/strict"
import { test } from "node:test"
import { emailLinkBuilder } from "./emailLinks.js"

const sign = () => "signed.token"
const now = () => new Date("2026-11-19T09:00:00Z")

test("email links: pages on the web origin, one-click POST through the web origin's /api prefix by default", () => {
    const links = emailLinkBuilder({
        webOrigin: "https://app.example/",
        sign,
        now,
    })
    assert.equal(
        links.manageNotificationsUrl,
        "https://app.example/settings?tab=notifications",
    )
    assert.equal(links.appUrl("/digests/d1"), "https://app.example/digests/d1")
    const { pageUrl, oneClickUrl } = links.unsubscribe({
        purpose: "digest_email",
        userId: "u1",
    })
    assert.equal(pageUrl, "https://app.example/unsubscribe?token=signed.token")
    assert.equal(
        oneClickUrl,
        "https://app.example/api/unsubscribe/one-click?token=signed.token",
    )
})

test("email links: API_PUBLIC_URL is the API's public base URL, used as given", () => {
    const links = emailLinkBuilder({
        webOrigin: "https://app.example",
        apiOrigin: "https://api.example/",
        sign,
        now,
    })
    const { pageUrl, oneClickUrl } = links.unsubscribe({
        purpose: "digest_email",
        userId: "u1",
    })
    assert.equal(pageUrl, "https://app.example/unsubscribe?token=signed.token")
    assert.equal(
        oneClickUrl,
        "https://api.example/unsubscribe/one-click?token=signed.token",
    )
})
