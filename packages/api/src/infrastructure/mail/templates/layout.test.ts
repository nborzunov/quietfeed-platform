import assert from "node:assert/strict"
import { test } from "node:test"
import { emailLinkTo } from "../../../test/support/emailLinks.js"
import { messages as m } from "../../i18n/en.js"
import { escapeHtml, markup, safeHref } from "./html.js"
import { emailButton, emailLink, renderEmailLayout } from "./layout.js"

test("markup escapes interpolated text but keeps nested html and joins arrays", () => {
    const title = `<script>alert("x")</script> & 'co'`
    const items = ["a<b", "c"].map((item) => markup`<li>${item}</li>`)
    assert.equal(
        markup`<p>${title}</p><ul>${items}</ul>${false}${null}`.value,
        "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;co&#39;</p><ul><li>a&lt;b</li><li>c</li></ul>",
    )
    assert.equal(escapeHtml("\"'<>&"), "&quot;&#39;&lt;&gt;&amp;")
})

test("only http(s) URLs become links", () => {
    assert.equal(safeHref("javascript:alert(1)"), undefined)
    assert.equal(safeHref("not a url"), undefined)
    assert.equal(
        safeHref("https://example.com/a b"),
        "https://example.com/a%20b",
    )
    assert.equal(emailLink("Open", "javascript:alert(1)").value, "Open")
    assert.match(
        emailButton(m.digest.viewInApp, "https://reader.example/").value,
        /href="https:\/\/reader\.example\/"/,
    )
})

test("the layout wraps the body with the unsubscribe action and Manage notifications", () => {
    const footer = {
        manageNotificationsUrl:
            "https://reader.example/settings?tab=notifications",
        privacyUrl: "https://reader.example/privacy",
        termsUrl: "https://reader.example/terms",
        unsubscribe: {
            purpose: "source_email" as const,
            url: "https://reader.example/unsubscribe?token=a.b",
        },
    }
    const { html: document, text } = renderEmailLayout(
        {
            subject: "Example <Feed>: new Post",
            preheader: "A new Post",
            html: markup`<h1>${"Title & more"}</h1>`.value,
            text: "Title & more\n",
        },
        footer,
    )
    assert.match(document, /^<!doctype html>/)
    assert.match(document, /<title>Example &lt;Feed&gt;: new Post<\/title>/)
    assert.match(document, /<h1>Title &amp; more<\/h1>/)
    assert.match(document, />A new Post<\/div>/)
    assert.match(
        document,
        emailLinkTo(footer.unsubscribe.url, m.footer.stopSourceEmails),
    )
    assert.match(
        document,
        emailLinkTo(
            footer.manageNotificationsUrl,
            m.footer.manageNotifications,
        ),
    )
    assert.match(
        document,
        emailLinkTo(footer.privacyUrl, m.footer.privacyPolicy),
    )
    assert.match(
        document,
        emailLinkTo(footer.termsUrl, m.footer.termsOfService),
    )
    assert.equal(
        text,
        [
            "Title & more",
            "",
            "--",
            `${m.footer.stopSourceEmails}: https://reader.example/unsubscribe?token=a.b`,
            `${m.footer.manageNotifications}: https://reader.example/settings?tab=notifications`,
            `${m.footer.privacyPolicy}: https://reader.example/privacy`,
            `${m.footer.termsOfService}: https://reader.example/terms`,
            "",
        ].join("\n"),
    )

    const digest = renderEmailLayout(
        { subject: "Digest", html: "", text: "" },
        {
            ...footer,
            unsubscribe: {
                purpose: "digest_email",
                url: footer.unsubscribe.url,
            },
        },
    )
    assert.ok(digest.html.includes(`>${m.footer.stopDigestEmails}</a>`))
    assert.ok(digest.text.includes(`\n${m.footer.stopDigestEmails}: `))
})
