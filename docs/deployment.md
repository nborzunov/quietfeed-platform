# Deployment

Production runs on Railway in one project (`media-crawler`) with one environment (`production`), in the EU West region. Railway rebuilds each app service from `main` after the `Verify` workflow passes ("Wait for CI").

[`.railway/railway.ts`](../.railway/railway.ts) defines the services, sources, builds, health checks, replicas, volumes and the public domain. Preview changes with `railway config plan` and apply them with `railway config apply`. Variables are unmanaged: they live only in Railway and are listed below.

## Services

| Service    | Source                                       | Notes                                                                                                                        |
| ---------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `web`      | `deploy/web.Dockerfile`                      | The only public service. Caddy serves the static SvelteKit build, proxies `/api` to every API replica and `/media` to MinIO. |
| `api`      | `deploy/api.Dockerfile`                      | Two replicas, private only. Each replica applies pending migrations at start under a PostgreSQL advisory lock.               |
| `Postgres` | Railway PostgreSQL                           | Sessions and all durable state.                                                                                              |
| `Redis`    | Railway Redis                                | Jobs, schedules, rate limits and live fan-out. Must run with `--appendonly yes --maxmemory-policy noeviction`.               |
| `minio`    | `pgsty/minio` image with a volume on `/data` | Image archive bucket `media-crawler-images` with anonymous download; reachable only through `web` at `/media`.               |

MinIO's start command creates the bucket on every boot; it is idempotent.

## Variables

`api`:

| Variable                                                        | Value                                                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                  | `${{Postgres.DATABASE_URL}}`                                                          |
| `REDIS_URL`                                                     | `${{Redis.REDIS_URL}}`                                                                |
| `HOST` / `PORT`                                                 | `::` / `3000` (private networking needs the IPv6 bind)                                |
| `NODE_ENV`                                                      | `production`                                                                          |
| `SESSION_SECRET`                                                | random, at least 32 characters                                                        |
| `WEB_ORIGIN`                                                    | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}`                                              |
| `COOKIE_SECURE`                                                 | `true`                                                                                |
| `TRUST_PROXY_HOPS`                                              | `1` (the web Caddy)                                                                   |
| `RESEND_API_KEY` / `MAIL_FROM`                                  | set by the owner; `MAIL_FROM` uses `onboarding@resend.dev` until a domain is verified |
| `IMAGE_BUCKET` / `IMAGE_BUCKET_ENDPOINT`                        | `media-crawler-images` / `http://${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000`              |
| `IMAGE_BUCKET_ACCESS_KEY_ID` / `IMAGE_BUCKET_SECRET_ACCESS_KEY` | `${{minio.MINIO_ROOT_USER}}` / `${{minio.MINIO_ROOT_PASSWORD}}`                       |
| `IMAGE_BUCKET_FORCE_PATH_STYLE`                                 | `true`                                                                                |
| `IMAGE_PUBLIC_BASE_URL`                                         | `https://${{web.RAILWAY_PUBLIC_DOMAIN}}/media/media-crawler-images`                   |
| `YOUTUBE_API_KEY`                                               | set by the owner; without it YouTube channels load no older Posts (logged once)       |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`                   | owner's app; without them shows poll their web page, load no older Posts              |
| `SPOTIFY_MARKET`                                                | optional; default `US` (the country the Spotify catalog is read in)                   |
| `OLDER_POSTS_CAP` / `OLDER_POSTS_PAGES_PER_SECOND`              | optional; default `1000` / `2`                                                        |

`web`: `PORT=8080`, `API_HOST=${{api.RAILWAY_PRIVATE_DOMAIN}}`, `API_PORT=3000`, `MEDIA_HOST=${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000`.

`minio`: `MINIO_ROOT_USER` (at least 3 characters) and a random `MINIO_ROOT_PASSWORD`.

## Limits

Without a verified email domain, Resend delivers only to the Resend account owner, so only that address can sign in. The Hobby plan caps each volume at 5 GB.
