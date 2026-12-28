import type { RateLimitPluginOptions } from "@fastify/rate-limit"
import rateLimit from "@fastify/rate-limit"
import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod"
import type { FastifyError, FastifyRequest } from "fastify"
import {
    previewImport,
    retryImport,
    startImport,
    type ImportDeps,
} from "../application/imports/importSubscriptions.js"
import { importProgress, type ImportRun } from "../domain/imports/importRun.js"
import { ImportFileTooLarge } from "../domain/imports/importedSubscriptions.js"
import { SESSION_COOKIE } from "./auth.js"
import {
    getImportContract,
    previewImportContract,
    retryImportContract,
    startImportContract,
    type ImportRunView,
} from "./contracts/index.js"
import { ERROR_CODES, type ErrorCode } from "./errorCodes.js"
import {
    requireSignedIn,
    signedInUserId,
    type SessionUserId,
} from "./session.js"

export interface ImportRouteOptions {
    deps: ImportDeps
    sessionUserId: SessionUserId
    /** Store settings for the limit, such as a shared Redis store. */
    rateLimit?: RateLimitPluginOptions
}

/** A stored code this version no longer has is still a failure. */
const codeOf = (error: string): ErrorCode =>
    ERROR_CODES.find((code) => code === error) ?? "internal"

function view(run: ImportRun): ImportRunView {
    return {
        id: run.id,
        startedAt: run.startedAt.toISOString(),
        ...(run.finishedAt ? { finishedAt: run.finishedAt.toISOString() } : {}),
        ...importProgress(run.entries),
        entries: run.entries.map(({ link, title, outcome, error }) => ({
            link,
            ...(title !== undefined ? { title } : {}),
            ...(outcome ? { outcome } : {}),
            ...(error !== undefined ? { error: codeOf(error) } : {}),
        })),
    }
}

export function importRoutes(
    options: ImportRouteOptions,
): FastifyPluginAsyncZod {
    const { deps } = options
    const file = {
        // JSON escapes quotes and line breaks, so the body outgrows the file.
        bodyLimit: deps.importLimits.maxBytes * 2 + 1024,
        errorHandler: (error: FastifyError) => {
            throw error.code === "FST_ERR_CTP_BODY_TOO_LARGE"
                ? new ImportFileTooLarge()
                : error
        },
        // Reading a large file is work, so each session is throttled.
        config: {
            rateLimit: {
                max: 20,
                timeWindow: "1 minute",
                keyGenerator: (request: FastifyRequest) =>
                    request.cookies[SESSION_COOKIE] ?? request.ip,
            },
        },
    }
    return async (app) => {
        await app.register(rateLimit, { ...options.rateLimit, global: false })
        app.addHook("preHandler", requireSignedIn(options.sessionUserId))

        app.route({
            ...previewImportContract,
            ...file,
            handler: async (request) => ({
                ok: true as const,
                ...(await previewImport(
                    {
                        userId: signedInUserId(request),
                        file: request.body.file,
                    },
                    deps,
                )),
            }),
        })

        app.route({
            ...startImportContract,
            ...file,
            handler: async (request) => ({
                ok: true as const,
                run: view(
                    await startImport(
                        {
                            userId: signedInUserId(request),
                            file: request.body.file,
                        },
                        deps,
                    ),
                ),
            }),
        })

        app.route({
            ...getImportContract,
            handler: async (request) => {
                const run = await deps.importRuns.find(signedInUserId(request))
                return { ok: true as const, run: run && view(run) }
            },
        })

        app.route({
            ...retryImportContract,
            handler: async (request) => ({
                ok: true as const,
                run: view(await retryImport(signedInUserId(request), deps)),
            }),
        })
    }
}
