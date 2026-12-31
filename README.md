# Velocity Audit — AI Website Speed Audit SaaS

Cloudflare Pages + Pages Functions starter for PageSpeed audits, Gemini explanations, USDT payment verification, and reviewable optimization packages.

## Setup
1. Create a Cloudflare KV namespace and replace `REPLACE_WITH_KV_ID` in `wrangler.toml`.
2. In Cloudflare Pages > Settings > Functions, bind KV as `AUDIT_KV`.
3. Add Worker secrets: `GEMINI_API_KEY`, `POLYGON_RPC_URL`, `SOLANA_RPC_URL`, `POLYGON_RECEIVER`, `SOLANA_RECEIVER`.
4. Add variables: `PAGESPEED_API_KEY` (optional), `GEMINI_MODEL=gemini-2.5-flash`, `USDT_POLYGON_CONTRACT` (verify official Polygon USDT contract before production), `USDT_SOLANA_MINT` (official mint for chosen cluster), `PRICE_USD=199`.
5. Connect Pages to this repo; build command empty, output directory `public`. Functions in `functions/api/` deploy with Pages.

## API
- `POST /api/audit` — Google PageSpeed Insights + Gemini-generated factual summary.
- `POST /api/payment-details` — returns receiving address and QR payload.
- `POST /api/verify-payment` — checks exact token, recipient, amount and finality on Polygon/Solana.
- `GET /api/result?id=...` — retrieves generated review package.

## Outreach
The GitHub Actions workflow sends invitations only to contacts explicitly listed in `leads/opted-in.csv` with consent=true and a consent timestamp. It intentionally does not scrape websites or harvest emails. Add GitHub secrets `RESEND_API_KEY`, `OUTREACH_FROM`; variables `SITE_URL`, optional `OUTREACH_REPLY_TO`.

## Important production notes
This is an initial MVP scaffold, not a fully autonomous production service. Validate the official token contract/mint and wallet addresses, add rate limits/Turnstile, authenticated order ownership, abuse protection, privacy/retention controls, and professional security review. Transaction RPC providers and token decimal/transfer edge cases need monitoring. Generated files are delivered for human review and staging; this starter does not deploy arbitrary AI-generated code to client production. Never put private keys or API secrets in Git.


## 20-agent D1 orchestration (new)
The expanded implementation lives in `/frontend`, `/worker`, `/agents`, and `.github/workflows/agent-orchestrator.yml`.

### Provision D1
From the repository root:
```sh
cd worker
npx wrangler d1 create velocity-audit
# Put returned database_id in worker/wrangler.toml
npx wrangler d1 execute velocity-audit --remote --file= schema.sql
```
Correct the final command to `--file=schema.sql` (no space) when running it.

Add worker secrets: `CRON_SECRET`, `RESEND_API_KEY`, `OUTREACH_FROM`, `SITE_URL`, `GEMINI_API_KEY`, `POLYGON_RPC_URL`, `POLYGON_RECEIVER`, `USDT_POLYGON_CONTRACT`. Set the matching environment values in Cloudflare. Add GitHub Actions secrets `ORCHESTRATOR_URL` (Worker base URL) and `CRON_SECRET`.

### Consent and exact batch size
Add only contacts with documented permission to `prospects`; score must be below 50. The workflow runs at `0 */2 * * *`. Each invocation sends three only when three eligible, never-before-contacted domains are available. If fewer than three qualify, it sends zero and returns HTTP 409 rather than harvesting contacts or sending to unconsented recipients. A unique domain claim prevents duplicate sends, including after a provider error (at-most-once safety).

### Payment
`GET /api/payment/details` returns a Polygon USDT QR/address and `POST /api/payment/verify` checks the receipt, 12 confirmations, token contract, recipient and exact $199 amount. Set and independently verify the official Polygon USDT contract and wallet before accepting funds. The current fulfillment response is an AI-generated proposal payload; add authenticated customer delivery/storage before production use.

This is an engineering scaffold and needs integration tests, abuse controls, D1 provisioning, valid wallet/token configuration and security review before live payments or outreach.
