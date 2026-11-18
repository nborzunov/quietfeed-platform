import { defineConfig } from "drizzle-kit";
export default defineConfig({
    schema: "./src/infrastructure/db/schema.ts",
    out: "./drizzle",
    dialect: "postgresql",
    dbCredentials: {
        url: process.env.DATABASE_URL ?? "postgres://root:mysecretpassword@localhost:5432/local",
    },
    strict: true,
    verbose: true,
});
