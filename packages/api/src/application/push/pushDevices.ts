import { randomUUID } from "node:crypto"
import {
    deviceNames,
    MAX_PUSH_DEVICES,
    PushDevice,
    type PushKeys,
} from "../../domain/push/pushDevice.js"
import type { PushDeviceRepository } from "../../domain/push/pushDeviceRepository.js"

export interface PushDeviceDeps {
    pushDevices: PushDeviceRepository
    now: () => Date
}

/**
 * Registers the browser the request came from. Throws `InvalidPushDevice` when
 * its address or keys are unusable. Over the limit, the oldest browsers go.
 */
export async function registerPushDevice(
    deps: PushDeviceDeps,
    input: {
        userId: string
        endpoint: string
        keys: PushKeys
        userAgent: string | undefined
    },
): Promise<PushDevice> {
    const saved = await deps.pushDevices.save(
        new PushDevice({
            id: randomUUID(),
            userId: input.userId,
            endpoint: input.endpoint,
            keys: input.keys,
            names: deviceNames(input.userAgent),
            createdAt: deps.now(),
        }),
    )
    const devices = await deps.pushDevices.listByUser(input.userId)
    for (const { id } of devices.slice(MAX_PUSH_DEVICES))
        await deps.pushDevices.delete(input.userId, id)
    return saved
}
