# Cloudflare Worker backend

This directory is the project root for the Cloudflare Workers Builds project
`ummehiba290web-audit`.

## Workers Builds settings

In Cloudflare Dashboard → Workers & Pages → `ummehiba290web-audit` → Settings → Builds:

- Root directory: `worker`
- Build command: `npm run build`
- Deploy command: `npm run deploy`
- Production branch: the repository's production branch (normally `main`)

The build script runs Wrangler's dry-run bundle validation. The deploy script
publishes the Worker using the adjacent `wrangler.toml`.

## Layout

- `wrangler.toml`: Worker name, entry point, and D1 binding.
- `src/index.js`: Worker fetch/scheduled entry point.
- `src/reply.js`: inbound reply handler.
- `../agents/index.js`: shared agent implementations imported by the Worker.
- `schema.sql` and `migrations/`: D1 schema and migrations.

The Pages frontend remains in the repository-level `public/` directory and
continues to use the repository-level Pages `wrangler.toml`. Do not change
the Pages project's root directory when configuring this Worker project.

## Required Worker secrets

Configure secrets in the Cloudflare Worker environment, not in Git:

- `CRON_SECRET`
- `INBOUND_WEBHOOK_SECRET`
- `GEMINI_API_KEY`
- `RESEND_API_KEY`
- `OUTREACH_FROM`
- `MY_CRYPTO_WALLET`

Configure any optional Discord webhook and reply/payment URL variables in the
Worker environment as required by the deployment.

## Prospect replenishment

Agent 01 replenishes the D1 `prospects` table when the count of eligible,
un-contacted, non-suppressed prospects falls below the configured watermark.
Configure these Worker variables/secrets:

- `PROSPECT_SOURCE_URL` (variable): HTTPS endpoint returning JSON as
  `{"prospects":[{"domain":"example.com","email":"person@example.com","name":"Name","score":25,"consent":true,"consented_at":"2026-01-01T00:00:00Z"}]}`.
  A top-level array of the same records is also accepted.
- `PROSPECT_SOURCE_TOKEN` (secret): bearer token for that endpoint.
- `PROSPECT_LOW_WATERMARK` (optional variable): minimum eligible un-contacted
  prospects to maintain; defaults to 10.

The source must supply genuine, documented consent. Scout rejects records
without `consent: true` (or `1`), a parseable `consented_at`, a valid email
and domain, and an integer score from 0 through 49. It inserts new domains
only; it does not overwrite existing prospect records. If no source is
configured, Scout reports that replenishment is unavailable and continues
with existing eligible records. No contacts are fabricated or scraped.

The Worker runs idempotent D1 schema initialization at the start of each
request and scheduled invocation. The migration in
`migrations/0004-prospects-agent-events-unsubscribes.sql` is also available
for applying through Wrangler's migration workflow.


## Public Pages gateway (keep the Worker URL private)

- Public client and email URLs use `https://ummehibatech.pages.dev`.
- Configure Pages Functions secrets `WORKER_API_URL` (private Worker origin) and `WORKER_PROXY_SECRET` (a long random shared value). These are server-side secrets; never put them in `public/` or browser JavaScript.
- Set the same shared value as Worker secret `PAGES_PROXY_SECRET`. `functions/api/[[path]].js` sends it only server-to-server when proxying same-origin `/api/*` requests. Worker rejects direct requests without it, except the CRON endpoint, which independently requires `CRON_SECRET`. Browsers should call relative `/api/...` paths only.
- Keep GitHub Actions secret `ORCHESTRATOR_URL` pointing to the Worker origin for the scheduled CRON workflow. It is used server-to-server and must not appear in emails or public links.
- Set Pages/GitHub `SITE_URL` to `https://ummehibatech.pages.dev`, Worker `PUBLIC_PAYMENT_URL` to the same public base URL, and Worker `UNSUBSCRIBE_URL` to `https://ummehibatech.pages.dev/unsubscribe.html`.
