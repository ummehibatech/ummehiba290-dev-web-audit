# Velocity Audit — AI Website Speed Audit SaaS

Public client domain: **https://ummehibatech.pages.dev**. The Pages site is the only browser-facing API and link origin. Cloudflare Worker handles the backend privately.

## Setup
1. Connect Cloudflare Pages to this repository with build command empty and output directory `public`.
2. In Pages → Settings → Functions → Variables and Secrets, add secrets `WORKER_API_URL` (private Worker origin) and `WORKER_PROXY_SECRET` (a long random value). Never put either in `public/` or browser code.
3. Deploy the Worker from `worker/` with its D1 binding and Worker secrets configured.
4. Set the same random value as `PAGES_PROXY_SECRET` in Worker secrets. Set GitHub Actions secret `ORCHESTRATOR_URL` to the Worker origin for CRON only, plus `CRON_SECRET`. Set the GitHub Actions variable `SITE_URL` to `https://ummehibatech.pages.dev`.
5. Keep Worker variables `SITE_URL` and `PUBLIC_PAYMENT_URL` set to `https://ummehibatech.pages.dev`, and `UNSUBSCRIBE_URL` set to `https://ummehibatech.pages.dev/unsubscribe.html`.

## Public API
The browser calls same-origin `/api/*` routes on Pages. `functions/api/[[path]].js` proxies requests server-to-server to the Worker using the Pages secret `WORKER_API_URL`; the Worker origin is not exposed to the browser.
- `POST /api/audit` — PageSpeed audit and AI explanation.
- `POST /api/payment/details` — returns receiving address and QR payload.
- `POST /api/payment/verify` — verifies the BSC USDT payment.
- `GET /api/result?id=...` — retrieves the generated review package.

## Outreach
The GitHub Actions workflow sends invitations only to contacts explicitly listed in `leads/opted-in.csv` with consent=true and a consent timestamp. It intentionally does not scrape websites or harvest emails. Add GitHub secrets `RESEND_API_KEY`, `OUTREACH_FROM`; variables `SITE_URL=https://ummehibatech.pages.dev`, optional `OUTREACH_REPLY_TO`.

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

Add Worker secrets in Cloudflare. Add GitHub Actions secrets `ORCHESTRATOR_URL` (private Worker base URL, used only by the CRON workflow) and `CRON_SECRET`. Set the GitHub Actions variable `SITE_URL` to `https://ummehibatech.pages.dev`.

### Consent and exact batch size
Add only contacts with documented permission to `prospects`; score must be below 50. The workflow runs at `0 */2 * * *`. Each invocation sends three only when three eligible, never-before-contacted domains are available. If fewer than three qualify, it sends zero and returns HTTP 409 rather than harvesting contacts or sending to unconsented recipients. A unique domain claim prevents duplicate sends, including after a provider error (at-most-once safety).

### Payment
`GET /api/payment/details` returns a Polygon USDT QR/address and `POST /api/payment/verify` checks the receipt, 12 confirmations, token contract, recipient and exact $199 amount. Set and independently verify the official Polygon USDT contract and wallet before accepting funds. The current fulfillment response is an AI-generated proposal payload; add authenticated customer delivery/storage before production use.

This is an engineering scaffold and needs integration tests, abuse controls, D1 provisioning, valid wallet/token configuration and security review before live payments or outreach.

## Umme Hiba autonomous system

Brand: Umme Hiba Tech / Umme Hiba Solutions. The 20-agent pipeline is implemented in agents/index.js and worker/src/index.js.

### Scheduling and outreach
- GitHub Actions schedule: 0 */2 * * * (12 scheduled invocations per UTC day). GitHub may delay scheduled jobs during load.
- A run sends exactly three messages only when three valid, explicitly opted-in, low-score (<50), non-suppressed, never-contacted domains are available. Otherwise it sends none and reports a shortfall.
- Domains are reserved in outreach_claims before sending and recorded in contacted_leads with status and timestamp. This is deliberately at-most-once: a provider failure after reservation is not automatically resent.
- The two inter-message waits are randomly selected from 180 to 420 seconds for conservative pacing, not to bypass spam filters. Do not use purchased, scraped, or non-consenting contacts.
- Gemini generates an individual plain-text message for each recipient. Model is configurable with GEMINI_MODEL; Gemini 1.5 Flash availability depends on Google's current model access.

### Cloudflare Worker and D1
1. Create a D1 database and replace the placeholder database_id in worker/wrangler.toml.
2. For a fresh database, run: npx wrangler d1 execute umme-hiba --remote --file=worker/schema.sql
3. If upgrading a database that already has the original contacted_leads table, apply worker/migrations/0002-contacted-status.sql once. Do not apply it to a fresh database created from the updated schema.
4. Deploy from worker/ with npx wrangler deploy.
5. Configure Worker secrets: CRON_SECRET, INBOUND_WEBHOOK_SECRET, GEMINI_API_KEY, RESEND_API_KEY, OUTREACH_FROM, POLYGON_RPC_URL, POLYGON_RECEIVER, USDT_POLYGON_CONTRACT. Configure `OUTREACH_REPLY_TO`, `PUBLIC_PAYMENT_URL=https://ummehibatech.pages.dev`, `SITE_URL=https://ummehibatech.pages.dev`, `UNSUBSCRIBE_URL=https://ummehibatech.pages.dev/unsubscribe.html`, and the Discord webhook URLs DISCORD_RUN_URL, DISCORD_DEALS_URL, DISCORD_ERROR_URL as appropriate.
6. Add GitHub repository secrets ORCHESTRATOR_URL (Worker base URL) and CRON_SECRET.

### Inbound replies
POST JSON to /api/inbound/reply with Authorization: Bearer INBOUND_WEBHOOK_SECRET. Expected fields: message_id, from (or sender), text (or text_body), and optional domain. Configure your Cloudflare Email Routing destination/Email Worker or inbound-email provider to securely deliver parsed replies to this endpoint. Cloudflare Email Routing itself does not automatically create an HTTP webhook; the routing rule and forwarding/bridge must be configured in your Cloudflare account. Replies are idempotently recorded in inbound_messages.

### USDT payment and fulfillment
GET /api/payment/details returns the Polygon receiver, price, and QR image URL. POST /api/payment/verify with auditId, txHash, and optional domain/email checks a successful Polygon receipt, 12 confirmations, the configured token contract, recipient and exact 199 USDT transfer. On confirmation, Gemini generates a reviewable optimization package and Resend emails it to the supplied customer email. Configure the official Polygon USDT contract and wallet only after independent verification.

### Email authentication and deliverability
Verify the sending domain in Resend and publish the exact SPF, DKIM, and DMARC records Resend provides. The API cannot manufacture valid DKIM/SPF authentication headers; authentication is established by DNS and the sending provider. Use a real monitored reply-to address, a valid unsubscribe endpoint, and honor suppression requests. The system must not be used to evade provider anti-abuse systems.

### Production limitations
This code is committed but not deployed or runtime-tested. You must provision D1, set secrets, configure Cloudflare Email Routing, verify Resend DNS, and supply valid Discord webhooks and Polygon settings. Gemini 1.5 Flash may not be available to every API project; set GEMINI_MODEL to a model enabled for your key. PageSpeed score is sourced from the prospect record; this version does not fetch a fresh PageSpeed score during each outreach run. Generated fixes are emailed as reviewable suggestions and must be tested in staging; they are not remotely deployed to customer websites. The QR image service is external. Review webhook authenticity, payment transaction race handling, privacy, and security before live use.

## Official corporate identity and email compliance

Company: Umme Hiba AI & Software Engineering
Tagline: Software engineering and AI automation for ambitious businesses.
Registered UK Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom.

The public landing page, audit report header, payment confirmation and generated optimization package use this identity. The payment panel displays the UK Registered Tech Agency trust label.

Outbound prospect emails append a fixed sender signature and physical postal address after Gemini generation. Set `UNSUBSCRIBE_URL` to the public Pages unsubscribe page (`https://ummehibatech.pages.dev/unsubscribe.html`) and configure Resend's verified sending domain. The page submits an opt-out to `/api/unsubscribe`, which records the address in the D1 `unsubscribes` table; Agent 08 checks that table before dispatch. The sending Worker adds List-Unsubscribe headers when `UNSUBSCRIBE_URL` is configured.

Inbound replies append the company signature and London office address. Payment fulfillment email and generated deliverables include the company header and signature.

Compliance note: this provides several CAN-SPAM-style elements (accurate identity, postal address, and opt-out path), but it is not a legal certification. Confirm the opt-out route is reachable through the public Pages domain and its server-side Worker proxy, process opt-outs promptly, use accurate sender/subject information, and obtain legal review for the jurisdictions and recipient types you contact. SPF, DKIM and DMARC must be published in DNS using the records supplied by Resend; do not add forged authentication headers.


### Runtime diagnostics and cron route
- `GET /api/health` reports only configuration-presence booleans and whether the D1 `contacted_leads` and `deals` tables can be queried. It never returns secret values.
- `POST /api/cron` is an authenticated alias for `POST /api/outreach/run`; both require `Authorization: Bearer <CRON_SECRET>`.
- For an existing D1 database, apply `npx wrangler d1 execute umme-hiba --remote --file=migrations/0003-deals.sql` from the `worker/` directory. For a fresh database, the current `schema.sql` includes `deals`.
- Public Pages API routes are proxied server-side to the Worker. The Worker currently verifies BSC BEP-20 USDT payments; test the live receiver, token, amount and confirmation flow before accepting funds.


### BSC BEP-20 payment configuration
- The checkout verifier uses Binance Smart Chain RPC `https://bsc-dataseed.binance.org/` and official USDT contract `0x55d398326f99059fF775485246999027B3197955`.
- Configure the receiver as the Worker secret `MY_CRYPTO_WALLET` (a 20-byte EVM address). The verifier checks the USDT Transfer event, exact $199 amount using 18 decimals, receiver address, successful receipt, and at least 12 confirmations.
- The QR uses an EIP-681 transfer URI for chain ID 56 and amount in 18-decimal base units.
- `worker/wrangler.toml` declares D1 binding `DB` with database name `ummehiba-web-audit` and database UUID `72403ca3-3ff7-47b1-805a-a791ab2719eb`. The live binding and deployment still need Cloudflare dashboard/runtime verification.
- After deployment, `GET /api/health` should return `{ "status": "HEALTHY", "d1": true, "bsc_rpc": true }` only when the DB and BSC RPC checks both pass.


## Current master-upgrade implementation (1 January 2027)

This section supersedes earlier references above where they conflict with the current BSC BEP-20 implementation.

### Public legal and SEO routes
- `public/privacy.html` and `public/terms.html` use the dark brand styling. They are review drafts, not a legal opinion or certification of UK GDPR, DPA 2018, PECR or CAN-SPAM compliance.
- The Privacy Policy describes the current audit data, optional marketing consent, PageSpeed Insights, Gemini, Resend, Cloudflare and Discord processing. A documented retention schedule, confirmed legal controller identity and privacy contact still need business/legal confirmation.
- The Terms explain that generated code is advisory and must be tested in staging. No automated production changes are made to customer sites.
- `public/index.html` contains Schema.org `ProfessionalService` and `SoftwareApplication` JSON-LD.
- `functions/sitemap.xml.js` dynamically serves `/sitemap.xml`; Pages Functions under `functions/audit/` serve the three keyword routes. `public/robots.txt` points crawlers to the sitemap. The Worker also has equivalent sitemap and landing-route handlers for direct Worker access.

### Paid package delivery
- After a verified $199 BSC BEP-20 USDT transfer tied to a real audit reference, the Worker generates a Gemini-assisted, reviewable optimization package using the stored audit metrics.
- Package content includes CSS/JavaScript suggestions, Apache/Nginx/Cloudflare caching guidance and WordPress, Shopify, Webflow and custom HTML setup notes.
- A random 256-bit token is stored as a SHA-256 hash in D1. Its download URL is valid for seven days and can be redeemed once. The UI reveals a download link after confirmation; the email includes the package and a payment receipt attachment.
- The attached receipt is explicitly **not a statutory VAT invoice**. Do not describe it as a tax invoice until the supplier's exact legal entity, company number, VAT registration status/number and required invoice details have been verified and incorporated.
- If email delivery fails after payment confirmation, the download link is still returned to the browser and an error alert is attempted.

### Enterprise inbound negotiation
- `POST /api/inbound/reply` remains protected by `INBOUND_WEBHOOK_SECRET`.
- Messages mentioning custom portal/software development, booking or appointment systems, enterprise work, retainers or priority sprints are routed to a Gemini proposal path.
- Indicative ranges are $1,800–$3,000 standard and $2,250–$3,750 priority. The proposal links to BSC USDT wallet/QR details for the minimum indicative retainer and explicitly says not to pay until scope and retainer are agreed in writing.
- Important limitation: the enterprise payment-details link is a wallet/QR display, not an enterprise order, quote acceptance or amount-specific on-chain verification workflow. Enterprise deposits are not automatically reconciled to a signed statement of work.

### Scheduler and operations
- `.github/workflows/agent-orchestrator.yml` remains active with `0 */2 * * *`. A D1-backed UTC daily guard permits at most 12 orchestration invocations per day; manual dispatches also consume a slot.
- Agent 13 retains the 180–420 second inter-message pacing. Outreach remains consent-gated and suppresses unsubscribed contacts.
- Agent 20 writes a run event and posts a Discord embed with run number, discovered prospect scores, dispatch count, pacing and confirmed payment revenue for the UTC day. Prospect scores are not fresh PageSpeed audit scores; the outreach pipeline does not run a new PageSpeed audit for every discovered prospect.
- Payment success posts a Discord celebration embed. Unhandled Worker errors attempt an alert to `DISCORD_ERROR_URL`; retries are bounded to the existing Agent 19 retry paths and GitHub curl retries, not a guarantee of automatic recovery from every failure.

### Production verification still required
The latest source is committed to `main`, and JavaScript syntax checks were performed against the Worker, inbound handler, Pages Functions and browser script. This does not prove runtime correctness. Cloudflare deployment, Pages routing, live D1 migrations, webhook secrets, Resend attachment delivery, BSC wallet configuration, Discord delivery and a live end-to-end payment/download test remain unverified. The most recent observed scheduled Actions run before this upgrade had failed; a new post-upgrade run has not yet been observed.
