import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export function migrationsFolder(): string {
    return join(dirname(fileURLToPath(import.meta.url)), "../../../drizzle")
}
