import assert from "node:assert/strict"
import { Subscription } from "../../domain/subscriptions/subscription.js"
import { PAST, source, storageScenario, user } from "./storageScenario.js"

const notifying = { notify: true, notifyEmail: true }

storageScenario(
    "the Notify count holds the reader's active Subscriptions only",
    async ({ open, id, link }) => {
        const [ada, grace] = [id("ada"), id("grace")]
        const [on, off, left] = [link("on"), link("off"), link("left")]
        const { subscriptions } = await open({
            users: [user(ada), user(grace)],
            sources: [on, off, left].map(source),
            subscriptions: [
                new Subscription({ userId: ada, rssLink: on, ...notifying }),
                new Subscription({ userId: ada, rssLink: off }),
                new Subscription({
                    userId: ada,
                    rssLink: left,
                    ...notifying,
                    removedAt: PAST,
                }),
                new Subscription({ userId: grace, rssLink: on, ...notifying }),
            ],
        })
        assert.equal(await subscriptions.countNotify(ada), 1)
        assert.deepEqual((await subscriptions.listNotifyByLink(left)).length, 0)
    },
)

storageScenario(
    "turning Source email off changes that reader's Subscription to that Source only, even an ended one",
    async ({ open, id, link }) => {
        const [ada, grace] = [id("ada"), id("grace")]
        const [first, second] = [link("first"), link("second")]
        const { subscriptions } = await open({
            users: [user(ada), user(grace)],
            sources: [first, second].map(source),
            subscriptions: [
                new Subscription({
                    userId: ada,
                    rssLink: first,
                    ...notifying,
                    removedAt: PAST,
                }),
                new Subscription({
                    userId: ada,
                    rssLink: second,
                    ...notifying,
                }),
                new Subscription({
                    userId: grace,
                    rssLink: first,
                    ...notifying,
                }),
            ],
        })
        await subscriptions.disableSourceEmail(ada, first)

        const preference = async (userId: string, rssLink: string) =>
            (await subscriptions.find(userId, rssLink))?.notifyPreference
        assert.deepEqual(await preference(grace, first), {
            notify: true,
            email: true,
        })
        assert.deepEqual(await preference(ada, second), {
            notify: true,
            email: true,
        })
        // Resubscribing keeps Notify on and Email off.
        await subscriptions.create(
            new Subscription({ userId: ada, rssLink: first }),
        )
        assert.deepEqual(await preference(ada, first), {
            notify: true,
            email: false,
        })
    },
)
