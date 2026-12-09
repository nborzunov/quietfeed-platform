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

Redeploy both services after setting the DSNs. Browser variables take effect on rebuild. Releases fall back to `unknown` when there is no commit SHA. If that occurs on Railway, set the release override to the deployed commit SHA and update it on each deploy. With a Content Security Policy, add the exact browser DSN origin (for example `https://o123.ingest.de.sentry.io`) to `connect-src` before enabling browser reporting. The API only needs outbound HTTPS to its ingest host.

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
