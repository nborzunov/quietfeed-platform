# Quietfeed

A reader for RSS feeds, YouTube channels and podcasts that puts deliberate source selection ahead of recommendation feeds. Follow the sources you care about and read, watch or listen on your own terms.

## Features

- Subscribe to feeds, channels and podcast shows; browse and search posts in one place.
- Track unread posts and keep independent Favorites and Later collections.
- Refresh sources manually or through adaptive background scheduling.
- Receive in-app and optional email notifications and scheduled digests.
- Keep reading state and collections synchronized across tabs and devices.

## Architecture

Quietfeed is a TypeScript monorepo with a SvelteKit web client and a Fastify API. The API separates domain rules, application use cases and infrastructure adapters.

Sources and posts are shared between subscribers; reading state and collections belong to each individual account. Refreshes are coordinated and stored transactionally so they do not overwrite existing user state. PostgreSQL is the source of truth; Redis and BullMQ coordinate background jobs and live events across API instances. Media images use S3-compatible storage.

| Area | Technologies |
| --- | --- |
| Web | SvelteKit, Svelte, TypeScript |
| API | Fastify, TypeScript, Zod |
| Data | PostgreSQL, Drizzle ORM, Redis |
| Infrastructure | BullMQ, Docker Compose, MinIO, Caddy |
| Quality | Node.js test runner, Playwright, TypeScript |

## Repository structure

- [packages/web](packages/web) — reader interface and client state
- [packages/api](packages/api) — API, domain logic, jobs and persistence
- [tests](tests) — browser and end-to-end scenarios
- [docs/adr](docs/adr) — architecture decision records

## Local development

Requirements: Node.js 24 or later, pnpm, Docker with Compose, and optionally [just](https://github.com/casey/just).

```bash
pnpm install
pnpm setup:env
docker compose up -d --build
pnpm dev
```

The environment setup creates missing local configuration from the examples without overwriting existing files. Review `packages/api/.env.example` and `packages/web/.env.example` before starting. The Compose stack includes PostgreSQL, Redis, object storage and API instances behind a local proxy on port 3000.

With just installed, `just up` starts the local stack and web development server, while `just db-down` stops the stack.

## Verification

```bash
pnpm check
pnpm test
pnpm test:ui
```

For full verification, configure a disposable PostgreSQL database using `TEST_DATABASE_URL` and run `pnpm verify`. Database, Redis and real-stack browser tests require their corresponding services. See the [API README](packages/api/README.md) for the test boundaries.

## License

[MIT](LICENSE)
