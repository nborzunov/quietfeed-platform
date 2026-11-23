import { createBullBoard } from "@bull-board/api"
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter"
import { FastifyAdapter } from "@bull-board/fastify"
import type { Queue } from "bullmq"
import type { FastifyPluginAsync, FastifyRequest } from "fastify"
import { isAdminEmail } from "./adminAccess.js"

export const BULL_BOARD_PATH = "/admin/queues"

export interface BullBoardPluginOptions {
    queues: Queue[]
    admins: ReadonlySet<string>
    /** The signed-in user's email for the request, if any. */
    signedInEmail: (request: FastifyRequest) => Promise<string | undefined>
}

/**
 * Mounts Bull Board at /admin/queues. Anyone who is not a signed-in admin
 * gets the ordinary 404, so the page's existence is not revealed.
 */
export function bullBoardPlugin(
    options: BullBoardPluginOptions,
): FastifyPluginAsync {
    return async (app) => {
        app.addHook("onRequest", async (request, reply) => {
            const email =
                options.admins.size > 0
                    ? await options.signedInEmail(request)
                    : undefined
            if (!isAdminEmail(email, options.admins))
                return reply.callNotFound()
        })
        const serverAdapter = new FastifyAdapter()
        serverAdapter.setBasePath(BULL_BOARD_PATH)
        createBullBoard({
            queues: options.queues.map((queue) => new BullMQAdapter(queue)),
            serverAdapter,
        })
        await app.register(serverAdapter.registerPlugin(), {
            prefix: BULL_BOARD_PATH,
        })
    }
}
