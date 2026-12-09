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

`web`: `PORT=8080`, `API_HOST=${{api.RAILWAY_PRIVATE_DOMAIN}}`, `API_PORT=3000`, `MEDIA_HOST=${{minio.RAILWAY_PRIVATE_DOMAIN}}:9000`.

`minio`: `MINIO_ROOT_USER` (at least 3 characters) and a random `MINIO_ROOT_PASSWORD`.

## Limits

Without a verified email domain, Resend delivers only to the Resend account owner, so only that address can sign in. The Hobby plan caps each volume at 5 GB.

## Edge security

Caddy serves HSTS for one year, blocks framing with CSP and `X-Frame-Options`, sets
`nosniff`, sends the origin on cross-origin navigation from HTTPS, and disables
camera, microphone and geolocation. Configure additional production CSP origins
in `deploy/web.Caddyfile`. The Docker build hashes the inline theme initializer and
SvelteKit bootstrap from the exact fallback served by Caddy.

The CSP denies resource loads by default. It allows self-hosted application assets,
`/media` and the same-origin `/api` SSE stream, HTTPS image hosts for feed artwork,
and data images for bundled artwork. It permits style attributes used by the app
and allows the YouTube and Spotify player frames and script origins. Spotify
also uses oEmbed requests to open.spotify.com from the page. Its iframe API
loads `embed-cdn.spotifycdn.com`, which currently serves an eval-based bundle.
The main document therefore permits string evaluation for player compatibility.
Remove `'unsafe-eval'` once testing confirms the provider bundle no longer needs it.
Inline scripts in the main document require a build hash.

Caddy takes the client IP from `X-Real-IP` on trusted peers and passes a single
`X-Forwarded-For` value to the private API. Railway replaces caller-supplied values
on public HTTP ingress. Caddy defaults to private and shared carrier-grade peer
addresses, and `EDGE_PROXY_RANGES` overrides this list with space-separated CIDRs.
Railway does not guarantee exclusive or stable ingress peer ranges. Private
services can reach the same Caddy listener and bypass Railway's header cleanup,
so keep the application services in a trusted environment and keep TCP ingress
off. Verify that production sign-in requests from separate public IPs still reach
the API with distinct client IPs after changing the proxy configuration. Seeing only
a proxy IP indicates that the immediate peer is outside the configured ranges.
[Railway's forwarding contract](https://station.railway.com/questions/official-x-real-ip-trust-guarantees-for-baaf8ac9)

Run the browser checks against the production image locally:

```sh
docker build -f deploy/web.Dockerfile -t media-crawler-web .
docker run --rm -p 127.0.0.1:5189:8080 -e API_HOST=127.0.0.1 media-crawler-web
# In another terminal, with Playwright Chromium installed:
UI_SERVER=caddy UI_TEST_PORT=5189 pnpm test:ui security-headers.spec.ts legal.spec.ts
```

These browser checks use deterministic API and player fixtures. The CSP smoke
test checks the headers and browser violations during full document loads.

## Crawler identity and request limits

The Source and image transports send
`MediaCrawler/1.0 (+<WEB_ORIGIN>/privacy)`. Publish the operator contact there
before using the draft as a production notice. Only HTTPS show pages on
`open.spotify.com` use the compatibility agent `Mozilla/5.0`. Spotify delivered
HTTP 200 and a metadata-only shell to both the identified crawler and the
browser-prefix-plus-crawler agent, while the legacy agent returned the episode
state. The transport applies the exception individually on each redirect hop.

Automatic refresh is serialized across workers, scheduled per Source and slows
down when the Source stays quiet. Failed requests back off and honor valid
`Retry-After` on feed and provider responses. A Source's manual refresh has a
five-minute cooldown and also honors the provider retry time. Image downloads
use a bounded, deduplicated queue and handle HTTP 429 as retryable. The crawler
fetches reader-selected public Sources and their linked artwork. It does not
currently parse `robots.txt` or enforce per-host quotas across different Sources.

## Legal copy

Sign-in, Settings, and Digest and Notification email footers link to `/privacy`
and `/terms`. Both pages are marked as drafts. Before public roll-out, replace the
visible TODOs with the controller and operator identities, postal and email
contacts, effective date, governing law and jurisdiction, legal bases, retention
periods, Resend processing locations and transfer safeguards, and the supervisory
authority's details. Confirm the backup schedule before stating a backup retention
period.
