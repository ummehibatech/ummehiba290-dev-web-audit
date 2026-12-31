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
