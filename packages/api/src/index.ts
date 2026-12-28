import closeWithGrace from "close-with-grace"
import { buildApp } from "./app.js"
import {
    assertProductionSettings,
    loadConfig,
} from "./infrastructure/config/configPlugin.js"
import { startErrorTracking } from "./infrastructure/observability/errorTracking.js"

/* The process around the app: settings, error tracking, shutdown and the port. */

const config = loadConfig()
assertProductionSettings(config)
const tracking = await startErrorTracking(config)

const app = await buildApp(config, {
    tracking,
    onCreate(app) {
        // Long enough for workers to finish their active jobs.
        closeWithGrace({ delay: 30_000, logger: false }, async (event) => {
            const { signal, err } = event
            if ("err" in event) {
                tracking?.capture(err, "unhandled_error")
                app.log.error({ err }, "shutting down because of an error")
            } else {
                app.log.info({ signal }, "shutting down")
            }
            try {
                await app.close()
            } finally {
                await tracking?.flush()
            }
        })
    },
})

try {
    await app.listen({ port: config.PORT, host: config.HOST })
    app.log.info(`Swagger UI: http://localhost:${config.PORT}/ui`)
} catch (error) {
    app.log.error({ err: error }, "failed to start")
    tracking?.capture(error, "process_startup_failed")
    await tracking?.flush()
    process.exit(1)
}
