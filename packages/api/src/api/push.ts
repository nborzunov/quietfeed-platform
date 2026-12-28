import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import {
    registerPushDevice,
    type PushDeviceDeps,
} from "../application/push/pushDevices.js"
import type { PushDevice } from "../domain/push/pushDevice.js"
import {
    listPushDevicesContract,
    registerPushDeviceContract,
    removePushDeviceContract,
    type PushDeviceView,
} from "./contracts/index.js"
import { NOT_FOUND } from "./errors.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"

export interface PushRouteOptions {
    deps: PushDeviceDeps
    /** The VAPID public key; null when this server sends no push notifications. */
    publicKey: string | null
    sessionUserId: SessionUserId
}

function view(device: PushDevice): PushDeviceView {
    return {
        deviceId: device.id,
        endpoint: device.endpoint,
        ...device.names,
        createdAt: device.createdAt.toISOString(),
    }
}

/** The browsers an account receives push notifications in. */
export function pushRoutes(options: PushRouteOptions): FastifyPluginAsyncZod {
    const { deps, publicKey } = options
    return async (app) => {
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        app.route({
            ...listPushDevicesContract,
            handler: async (request) => {
                const userId = signedInUserId(request)
                const [devices, gone] = await Promise.all([
                    deps.pushDevices.listByUser(userId),
                    deps.pushDevices.listGoneByUser(userId),
                ])
                return {
                    ok: true as const,
                    publicKey,
                    devices: devices.map(view),
                    ...(gone.length > 0
                        ? {
                              gone: gone.map(({ id, endpoint }) => ({
                                  deviceId: id,
                                  endpoint,
                              })),
                          }
                        : {}),
                }
            },
        })

        app.route({
            ...registerPushDeviceContract,
            handler: async (request, reply) => {
                if (!publicKey) return reply.code(404).send(NOT_FOUND)
                const device = await registerPushDevice(deps, {
                    userId: signedInUserId(request),
                    ...request.body,
                    userAgent: request.headers["user-agent"],
                })
                return { ok: true as const, device: view(device) }
            },
        })

        app.route({
            ...removePushDeviceContract,
            handler: async (request) => {
                await deps.pushDevices.delete(
                    signedInUserId(request),
                    request.params.deviceId,
                )
                return { ok: true as const }
            },
        })
    }
}
