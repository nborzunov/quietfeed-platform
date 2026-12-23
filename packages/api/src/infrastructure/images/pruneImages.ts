import { loadConfig } from "../config/configPlugin.js"
import { pruneImagesCommand } from "./pruneImagesCommand.js"

// `pnpm --filter api images:prune`; in production `node dist/infrastructure/images/pruneImages.js`.
await pruneImagesCommand(loadConfig(), (line) => console.log(line))
