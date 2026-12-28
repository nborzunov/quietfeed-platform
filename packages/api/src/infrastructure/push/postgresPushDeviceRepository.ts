import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm"
import { MAX_PUSH_DEVICES, PushDevice } from "../../domain/push/pushDevice.js"
import type { PushDeviceRepository } from "../../domain/push/pushDeviceRepository.js"
import { MissingUser } from "../../domain/users/user.js"
import { batches } from "../db/batches.js"
import type { DatabaseHandle } from "../db/databaseHandle.js"
import { isForeignKeyViolation } from "../db/postgresError.js"
import { pushDevices } from "../db/schema.js"

function toDevice(row: typeof pushDevices.$inferSelect): PushDevice {
    return new PushDevice({
        id: row.id,
        userId: row.userId,
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh, auth: row.auth },
        names: { browser: row.browser, os: row.os },
        createdAt: row.createdAt,
    })
}

export class PostgresPushDeviceRepository implements PushDeviceRepository {
    constructor(private readonly database: DatabaseHandle) {}

    async save(device: PushDevice): Promise<PushDevice> {
        const values = {
            userId: device.userId,
            p256dh: device.keys.p256dh,
            auth: device.keys.auth,
            browser: device.names.browser,
            os: device.names.os,
            createdAt: device.createdAt,
            goneAt: null,
        }
        try {
            const [row] = await this.database.current
                .insert(pushDevices)
                .values({ id: device.id, endpoint: device.endpoint, ...values })
                .onConflictDoUpdate({
                    target: pushDevices.endpoint,
                    set: values,
                })
                .returning()
            return toDevice(row!)
        } catch (error) {
            if (
                isForeignKeyViolation(error, "push_devices_user_id_users_id_fk")
            )
                throw new MissingUser(device.userId)
            throw error
        }
    }

    async find(id: string): Promise<PushDevice | null> {
        const [row] = await this.database.current
            .select()
            .from(pushDevices)
            .where(and(eq(pushDevices.id, id), isNull(pushDevices.goneAt)))
        return row ? toDevice(row) : null
    }

    async listByUser(userId: string): Promise<PushDevice[]> {
        const rows = await this.database.current
            .select()
            .from(pushDevices)
            .where(
                and(eq(pushDevices.userId, userId), isNull(pushDevices.goneAt)),
            )
            .orderBy(desc(pushDevices.createdAt), pushDevices.id)
        return rows.map(toDevice)
    }

    async listByUsers(userIds: string[]): Promise<PushDevice[]> {
        const devices = []
        for (const ids of batches(userIds)) {
            const rows = await this.database.current
                .select()
                .from(pushDevices)
                .where(
                    and(
                        inArray(pushDevices.userId, ids),
                        isNull(pushDevices.goneAt),
                    ),
                )
            devices.push(...rows.map(toDevice))
        }
        return devices
    }

    async delete(userId: string, id: string): Promise<void> {
        await this.database.current
            .delete(pushDevices)
            .where(and(eq(pushDevices.id, id), eq(pushDevices.userId, userId)))
    }

    async markGone(userId: string, id: string, at: Date): Promise<void> {
        await this.database.current
            .update(pushDevices)
            .set({ goneAt: at })
            .where(and(eq(pushDevices.id, id), eq(pushDevices.userId, userId)))
        const gone = await this.listGoneByUser(userId)
        const old = gone.slice(MAX_PUSH_DEVICES).map((device) => device.id)
        if (old.length > 0)
            await this.database.current
                .delete(pushDevices)
                .where(
                    and(
                        inArray(pushDevices.id, old),
                        isNotNull(pushDevices.goneAt),
                    ),
                )
    }

    async listGoneByUser(userId: string): Promise<PushDevice[]> {
        const rows = await this.database.current
            .select()
            .from(pushDevices)
            .where(
                and(
                    eq(pushDevices.userId, userId),
                    isNotNull(pushDevices.goneAt),
                ),
            )
            .orderBy(desc(pushDevices.goneAt), pushDevices.id)
        return rows.map(toDevice)
    }

    async listWithGone(userId: string) {
        const rows = await this.database.current
            .select()
            .from(pushDevices)
            .where(eq(pushDevices.userId, userId))
            .orderBy(
                desc(pushDevices.goneAt),
                desc(pushDevices.createdAt),
                pushDevices.id,
            )
        const isGone = (row: (typeof rows)[number]) => row.goneAt !== null
        return {
            devices: rows.filter((row) => !isGone(row)).map(toDevice),
            gone: rows.filter(isGone).map(toDevice),
        }
    }

    async deleteByEndpoint(endpoint: string): Promise<void> {
        await this.database.current
            .delete(pushDevices)
            .where(eq(pushDevices.endpoint, endpoint))
    }
}
