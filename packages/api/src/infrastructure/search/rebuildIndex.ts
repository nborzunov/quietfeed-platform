import { loadConfig } from "../config/configPlugin.js"
import { rebuildIndexCommand } from "./rebuildIndexCommand.js"

// `pnpm --filter api search:rebuild`; in production `node dist/infrastructure/search/rebuildIndex.js`.
await rebuildIndexCommand(loadConfig(), (line) => console.log(line))
