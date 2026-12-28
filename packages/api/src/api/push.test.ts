import assert from "node:assert/strict"
import { test, type TestContext } from "node:test"
import { MAX_PUSH_DEVICES } from "../domain/push/pushDevice.js"
import { createRouteTestApp } from "../test/support/createRouteTestApp.js"
import { testBrowser, testPushDevice } from "../test/support/testPushDevice.js"
import { testStorage } from "../test/support/testStorage.js"
import { testUser } from "../test/support/testUser.js"
import type { PushDeviceView } from "./contracts/index.js"
import { pushRoutes } from "./push.js"

const CHROME =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36"

async function start(t: TestContext, publicKey: string | null = "public-key") {
    const storage = await testStorage({
        users: [testUser("ada"), testUser("grace")],
    })
    let time = Date.parse("2026-12-01T12:00:00.000Z")
    const app = await createRouteTestApp(
        t,
        pushRoutes({
            deps: { ...storage, now: () => new Date((time += 1000)) },
            publicKey,
            // The session cookie is the reader's id.
            sessionUserId: async (token) => token,
        }),
    )
    return {
        app,
        pushDevices: storage.pushDevices,
        register: (
            userId: string,
            endpoint: string,
            options: { userAgent?: string; keys?: object } = {},
        ) =>
            app.inject({
                method: "PUT",
                url: "/push/devices",
                headers: {
                    cookie: `session=${userId}`,
                    "user-agent": options.userAgent ?? CHROME,
                },
                payload: { endpoint, keys: options.keys ?? testBrowser().keys },
            }),
        async list(userId: string) {
            const response = await app.inject({
                url: "/push/devices",
                headers: { cookie: `session=${userId}` },
            })
            assert.equal(response.statusCode, 200)
            return response.json<{
                publicKey: string | null
                devices: PushDeviceView[]
                gone?: { deviceId: string; endpoint: string }[]
            }>()
        },
    }
}

const at = (name: string) => `https://push.example.com/${name}`

test("a browser is registered once, however often it asks", async (t) => {
    const { register, list } = await start(t)
    const first = await register("ada", at("laptop"))
    assert.equal(first.statusCode, 200, first.body)
    const { device } = first.json<{ device: PushDeviceView }>()
    assert.deepEqual(
        [device.browser, device.os, device.endpoint],
        ["Chrome", "Windows", at("laptop")],
    )
    const again = await register("ada", at("laptop"))
    assert.equal(again.json().device.deviceId, device.deviceId)
    await register("ada", at("phone"), { userAgent: "unknown" })

    const { publicKey, devices } = await list("ada")
    assert.equal(publicKey, "public-key")
    assert.deepEqual(
        devices.map(({ endpoint, browser }) => [endpoint, browser]),
        [
            [at("phone"), null],
            [at("laptop"), "Chrome"],
        ],
    )
})

test("a browser moves to the account that turned Push on last", async (t) => {
    const { register, list } = await start(t)
    await register("ada", at("shared"))
    await register("grace", at("shared"))
    assert.deepEqual((await list("ada")).devices, [])
    assert.equal((await list("grace")).devices.length, 1)
})

test("a reader removes only their own browsers", async (t) => {
    const { app, register, list } = await start(t)
    const { deviceId } = (await register("ada", at("laptop"))).json().device
    const remove = async (userId: string) => {
        const response = await app.inject({
            method: "DELETE",
            url: `/push/devices/${deviceId}`,
            headers: { cookie: `session=${userId}` },
        })
        assert.equal(response.statusCode, 200)
    }
    await remove("grace")
    assert.equal((await list("ada")).devices.length, 1)
    await remove("ada")
    await remove("ada")
    assert.deepEqual((await list("ada")).devices, [])
})

test("over the limit the oldest browser goes", async (t) => {
    const { register, list } = await start(t)
    for (let i = 0; i <= MAX_PUSH_DEVICES; i++)
        await register("ada", at(String(i)))
    const { devices } = await list("ada")
    assert.equal(devices.length, MAX_PUSH_DEVICES)
    assert.equal(devices.at(-1)!.endpoint, at("1"))
})

test("an unusable push address or key is refused", async (t) => {
    const { register, list } = await start(t)
    for (const response of [
        await register("ada", "https://169.254.169.254/latest"),
        await register("ada", at("laptop"), {
            keys: { p256dh: "short", auth: "short" },
        }),
    ]) {
        assert.equal(response.statusCode, 400)
        assert.equal(response.json().error, "invalid-push-device")
    }
    assert.deepEqual((await list("ada")).devices, [])
})

test("a server without push keys registers nothing", async (t) => {
    const { register, list } = await start(t, null)
    assert.equal((await register("ada", at("laptop"))).statusCode, 404)
    assert.deepEqual(await list("ada"), {
        ok: true,
        publicKey: null,
        devices: [],
    })
})

test("push routes need a session", async (t) => {
    const { app } = await start(t)
    for (const [method, url] of [
        ["GET", "/push/devices"],
        ["PUT", "/push/devices"],
        ["DELETE", "/push/devices/d"],
    ] as const) {
        const response = await app.inject({
            method,
            url,
            ...(method === "PUT"
                ? {
                      payload: { endpoint: at("x"), keys: testBrowser().keys },
                  }
                : {}),
        })
        assert.equal(response.statusCode, 401, `${method} ${url}`)
    }
})

test("a browser its push service gave up on is told apart from one the reader removed", async (t) => {
    const { app, register, list, pushDevices } = await start(t)
    const id = async (name: string) =>
        (await register("ada", at(name))).json().device.deviceId as string
    const remove = (deviceId: string) =>
        app.inject({
            method: "DELETE",
            url: `/push/devices/${deviceId}`,
            headers: { cookie: "session=ada" },
        })
    const [lost, removed] = [await id("lost"), await id("removed")]
    await pushDevices.markGone("grace", lost, new Date())
    assert.equal((await list("ada")).devices.length, 2)
    await pushDevices.markGone("ada", lost, new Date())
    await remove(removed)
    // A push that was under way when the reader removed the browser.
    await pushDevices.markGone("ada", removed, new Date())
    const answer = await list("ada")
    assert.deepEqual(answer.devices, [])
    assert.deepEqual(answer.gone, [{ deviceId: lost, endpoint: at("lost") }])
    assert.equal((await list("grace")).gone, undefined)

    await remove(lost)
    assert.equal((await list("ada")).gone, undefined)
})

test("a browser that registers again is no longer gone", async (t) => {
    const { register, list, pushDevices } = await start(t)
    const { deviceId } = (await register("ada", at("laptop"))).json().device
    await pushDevices.markGone("ada", deviceId, new Date())
    await register("ada", at("laptop"))
    const { devices, gone } = await list("ada")
    assert.deepEqual([devices.length, gone], [1, undefined])
})

test("only the latest gone browsers are kept", async (t) => {
    const { register, list, pushDevices } = await start(t)
    for (let i = 0; i <= MAX_PUSH_DEVICES; i++) {
        const { deviceId } = (await register("ada", at(String(i)))).json()
            .device
        await pushDevices.markGone("ada", deviceId, new Date(i * 1000))
    }
    const { gone } = await list("ada")
    assert.equal(gone?.length, MAX_PUSH_DEVICES)
    assert.ok(!gone.some(({ endpoint }) => endpoint === at("0")))
})

test("a browser that becomes gone while the list is read is still in the answer", async (t) => {
    const { pushDevices } = await testStorage({ users: [testUser("ada")] })
    const device = await pushDevices.save(testPushDevice({ userId: "ada" }))
    let goneRead = () => {}
    const afterGoneRead = new Promise<void>((resolve) => (goneRead = resolve))
    const app = await createRouteTestApp(
        t,
        pushRoutes({
            deps: {
                now: () => new Date(),
                // Between two reads, a push gets a 410.
                pushDevices: Object.assign(Object.create(pushDevices), {
                    async listGoneByUser(userId: string) {
                        const gone = await pushDevices.listGoneByUser(userId)
                        goneRead()
                        return gone
                    },
                    async listByUser(userId: string) {
                        await afterGoneRead
                        await pushDevices.markGone("ada", device.id, new Date())
                        return pushDevices.listByUser(userId)
                    },
                }) as typeof pushDevices,
            },
            publicKey: "public-key",
            sessionUserId: async (token) => token,
        }),
    )
    const answer = (
        await app.inject({
            url: "/push/devices",
            headers: { cookie: "session=ada" },
        })
    ).json<{ devices: unknown[]; gone?: unknown[] }>()
    assert.equal(answer.devices.length + (answer.gone?.length ?? 0), 1)
})
