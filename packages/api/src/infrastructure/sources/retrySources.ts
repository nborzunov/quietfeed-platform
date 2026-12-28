import { loadConfig } from "../config/configPlugin.js"
import { retrySourcesCommand } from "./retrySourcesCommand.js"

// `pnpm --filter api sources:retry telegram`; in production `node dist/infrastructure/sources/retrySources.js telegram`.
const done = await retrySourcesCommand(process.argv[2], loadConfig(), (line) =>
    console.log(line),
)
if (!done) process.exitCode = 1
