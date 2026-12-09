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

## Error tracking and operational alerts

Create separate **Node.js** and **Browser JavaScript** projects in Sentry. Use their DSNs on the matching Railway services. Each SDK loads only with its DSN configured.

| Service | Variable                    | Value                                                                                                |
| ------- | --------------------------- | ---------------------------------------------------------------------------------------------------- |
| `api`   | `SENTRY_DSN`                | Node project DSN, set at runtime                                                                     |
| `api`   | `SENTRY_ENVIRONMENT`        | Optional override. Defaults to `NODE_ENV` or `development`.                                          |
| `api`   | `SENTRY_RELEASE`            | Optional commit SHA override. Defaults to `RAILWAY_GIT_COMMIT_SHA` when Railway provides it.         |
| `api`   | `METRICS_TOKEN`             | Optional random bearer token, at least 32 characters. Generate one with `openssl rand -hex 32`.      |
| `web`   | `PUBLIC_SENTRY_DSN`         | Browser project DSN, embedded in the static build                                                    |
| `web`   | `PUBLIC_SENTRY_ENVIRONMENT` | Defaults to `production` in the Docker build.                                                        |
| `web`   | `PUBLIC_SENTRY_RELEASE`     | Optional commit SHA override. Defaults to the Docker build's `RAILWAY_GIT_COMMIT_SHA` when provided. |

Redeploy both services after setting the DSNs. Browser variables take effect on rebuild. Releases fall back to `unknown` when there is no commit SHA. If that occurs on Railway, set the release override to the deployed commit SHA and update it on each deploy. The production CSP allows the browser project’s ingest origin, `https://o4512570889666560.ingest.de.sentry.io`. If the project moves to another ingest origin, update `connect-src` before switching DSNs. The API only needs outbound HTTPS to its ingest host.

Sentry receives fixed error labels, release and environment, status codes, registered API route templates and job names, and stack line/column numbers. Exception text, frame paths, requests, breadcrumbs and user fields are discarded, including sign-in codes and tokens wherever they appeared. Stack coordinates can identify a failure within a release. Use Railway logs and Bull Board for diagnosis. Sentry captures browser exceptions and unhandled rejections, plus errors handled by SvelteKit's client error hook. The API reports thrown and explicit 5xx responses and job failures, including retryable attempts.

Create [Sentry issue alerts](https://docs.sentry.io/api/monitors/create-an-alert-for-an-organization/) in the `production` environment and send them to the owner's verified email:

- **Dead-lettered jobs** (Node project, `signal=job_dead_lettered`). Notify on a new issue or regression and on another occurrence, with a 30-minute notification interval. This includes Email jobs that exhaust their retries. A retryable `job_attempt_failed` stays in Sentry for diagnosis.
- **Failed email** (Node project, `signal=email_delivery_failed`). Use the same rule. This covers direct mail provider failures and notification or Digest deliveries marked failed without a remaining retry, including when reconciliation marks them failed.
- **API 5xx** (Node project, `signal=request_5xx`). Notify when an issue is seen more than five times in an hour, with a 30-minute notification interval.
- **Process and browser errors** (both projects, `signal=unhandled_error`, and `process_startup_failed` on Node). Notify on new issues and regressions.

Verify the alert recipient with Sentry's test action. After deploying, visit production and use the browser console to throw a fixed, non-sensitive test exception with `setTimeout(() => { throw new Error('Production telemetry smoke test') }, 0)`. Confirm the Browser event has the expected release and environment. Verify the Node path with a controlled failure on a staging or local stack using a separate test environment. Resolve the test issues after verification.

### Queue and delivery metrics

Set `METRICS_TOKEN` to enable `GET /api/metrics`. Requests without the matching `Authorization: Bearer …` header receive 404. Fetch it over HTTPS from an authorized scraper or operator shell:

```bash
curl -fsS -H "Authorization: Bearer ${METRICS_TOKEN:?set the metrics token}" \
  https://web-production-f949fa7e.up.railway.app/api/metrics
```

`media_crawler_dead_letter_jobs` counts retained failures per BullMQ queue. `media_crawler_email_deliveries` counts durable PostgreSQL rows by `pending`, `sending` and `failed`. Failed rows reflect terminal delivery state and stay counted until the data changes. Investigate sustained pending or sending growth across multiple reconciliation intervals. Missing Redis or email series mean those counts could not be read. Each authorized scrape checks Redis and runs one grouped query over the existing email status index. A one-minute scrape interval is enough for these queues. Use a single scrape target for the shared counts across replicas.

### External readiness monitor

In [UptimeRobot](https://uptimerobot.com/free-uptime-monitoring/), create a keyword monitor for `https://web-production-f949fa7e.up.railway.app/api/health/ready`. Require the exact case-sensitive keyword `"ready"` (including quotes). Set a five-minute interval and enable down and recovery notifications to the owner's verified email. Its free plan supports this body check and email notifications. The public check exercises Caddy, the API and PostgreSQL, and also detects Redis degradation, which the API deliberately reports as HTTP 200 with `"status":"degraded"`. Keep Railway's deployment probe alongside it.

Verify the target from an external shell and confirm the monitor reports Up:

```bash
curl --fail --silent --show-error --max-time 10 \
  https://web-production-f949fa7e.up.railway.app/api/health/ready |
  jq -e '.ok == true and .status == "ready" and .redis == "up"'
```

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
