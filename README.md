# Umme Hiba & Partners — Senior Systems & Web Performance Engineering

Public website: https://ummehibatech.pages.dev  
Registered correspondence address: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom.

This repository contains the Pages frontend, Cloudflare Worker API, D1-backed operations, 20-agent consent-based outreach pipeline and BSC BEP-20 USDT payment verification.

## Repository layout

- `public/` — static luxury landing page, browser application, legal drafts, unsubscribe page, robots.txt, sitemap, social preview image and SEO journal.
- `functions/` — Cloudflare Pages Functions for the API proxy, dynamic sitemap and SEO landing routes.
- `worker/src/index.js` — Worker API, D1 schema bootstrap, audit, payment, delivery and scheduler.
- `worker/src/reply.js` — authenticated inbound email reply and enterprise proposal routing.
- `worker/wrangler.toml` — Worker, assets and D1 binding configuration.
- `agents/index.js` — 20-agent pipeline.
- `.github/workflows/agent-orchestrator.yml` — two-hour GitHub Actions scheduler.

## Deploy

### Cloudflare Pages

Connect the repository to Cloudflare Pages with the repository root as the project root, no build command, and `public` as the build output directory. Pages Functions are in the root-level `functions/` directory.

Set the Pages Function secret:

- `WORKER_API_URL` — private HTTPS origin of the deployed Worker.

The Pages API proxy forwards same-origin `/api/*` requests to the Worker. Do not place the Worker URL or any secrets in browser JavaScript.

### Cloudflare Worker

From `worker/`:

```sh
npx wrangler deploy
```

The Worker uses the D1 binding `DB` configured in `worker/wrangler.toml`:

- Database: `ummehiba-web-audit`
- Database ID: `72403ca3-3ff7-47b1-805a-a791ab2719eb`

The Worker bootstraps its required tables with `ensureD1Schema` on API requests. Keep the D1 binding and database ID aligned with the Cloudflare account.

Configure Worker secrets:

- `CRON_SECRET` — protects `POST /api/cron`, `POST /api/outreach/run` and `POST /api/prospects/import`.
- `OUTREACH_ENABLED` — live email dispatch kill switch; defaults to `false`. Set to `true` only after explicit owner approval and controlled validation.
- `LIVE_FULFILLMENT_ENABLED` — payment verification and paid-package fulfilment kill switch; defaults to `false`. Set to `true` only after explicit owner approval and controlled validation.
- `INBOUND_WEBHOOK_SECRET` — protects `POST /api/inbound/reply`.
- `GEMINI_API_KEY` — Gemini API key.
- `RESEND_API_KEY` — outbound email provider key.
- `OUTREACH_FROM` — verified sender identity, e.g. a domain verified in Resend.
- `MY_CRYPTO_WALLET` — BSC EVM receiving address.
- `DISCORD_RUN_URL`, `DISCORD_DEALS_URL`, `DISCORD_ERROR_URL` — Discord webhook URLs.

Optional Worker variables/secrets include `PAGESPEED_API_KEY`, `OUTREACH_REPLY_TO`, `PROSPECT_SOURCE_URL`, `PROSPECT_SOURCE_TOKEN`, `PROSPECT_LOW_WATERMARK`, `GEMINI_MODEL`, `SITE_URL`, `PUBLIC_PAYMENT_URL`, `UNSUBSCRIBE_URL`, and `PRICE_USD`. Public URL variables should use `https://ummehibatech.pages.dev`; the default configured price is `199`.

### GitHub Actions

Configure repository secrets:

- `ORCHESTRATOR_URL` — HTTPS Worker base URL, not the Pages URL.
- `CRON_SECRET` — same value as the Worker secret.

Automatic GitHub Actions scheduling is disabled as a safety measure. The workflow is manual-dispatch only, and the Worker rejects dispatch unless `OUTREACH_ENABLED=true`. The D1-backed daily guard remains a secondary limit, not a substitute for the feature flag.

## Public routes

| Route | Purpose |
|---|---|
| `GET /` | Public landing page |
| `POST /api/audit` | Mobile PageSpeed/Core Web Vitals audit |
| `GET /api/payment/details` | BSC USDT wallet and QR details; supports approved quote amounts |
| `POST /api/verify-payment` | Verify the exact $199 BSC USDT audit-package payment |
| `GET /api/delivery/download?token=...` | Redeem a one-time paid package token |
| `GET /api/health` | D1 and BSC RPC health |
| `GET /sitemap.xml` | Sitemap (static public sitemap plus dynamic Pages Function route) |
| `POST /api/inbound/reply` | Authenticated inbound reply webhook |
| `POST /api/unsubscribe` | Store an email suppression request |

Operational routes `POST /api/cron`, `POST /api/outreach/run` and `POST /api/prospects/import` require `Authorization: Bearer <CRON_SECRET>`. The inbound webhook requires `Authorization: Bearer <INBOUND_WEBHOOK_SECRET>`.

## Legal and SEO

- `public/privacy.html` and `public/terms.html` are dark-mode legal drafts.
- They describe UK GDPR, the Data Protection Act 2018, PECR and relevant CAN-SPAM requirements, but they are not a legal certification or substitute for legal review.
- Confirm the legal controller/supplier identity, company number, privacy contact, data-retention schedule, VAT status and all processor/transfer arrangements before production reliance.
- `public/index.html` includes Schema.org `ProfessionalService` and `SoftwareApplication` structured data.
- `functions/sitemap.xml.js` serves the dynamic sitemap. Three Pages Functions provide the target SEO routes: Harley Street clinics (London), Dubai luxury real estate and Manhattan dental practices. `public/robots.txt` points to the sitemap.

## Payment and self-serve delivery

Live payment verification and paid fulfilment are disabled by default via `LIVE_FULFILLMENT_ENABLED=false`. Do not enable this flag until the receiver, provider-side verification, order isolation, receipt, delivery and recovery paths have passed owner-approved controlled tests. When enabled, the checkout verifies a BSC BEP-20 USDT transfer against:

- BSC chain ID 56.
- USDT contract `0x55d398326f99059fF775485246999027B3197955`.
- `MY_CRYPTO_WALLET` recipient.
- Exact $199 USDT amount, 18-decimal units, successful receipt and at least 12 confirmations.
- A valid existing `auditId` and unique transaction hash.

After confirmation, Gemini generates a reviewable engineering package using the stored audit metrics. It includes suggested critical CSS/JavaScript, Apache/Nginx/Cloudflare cache guidance and setup notes for WordPress, Shopify, Webflow and custom HTML.

A cryptographically random 256-bit token is generated; only its SHA-256 hash is stored in D1. The download link expires after seven days and can be redeemed once. The browser receives a download button, and Resend emails the package and a payment-receipt attachment. If email delivery fails, the response still exposes the one-time download link and an error alert is attempted.

**Invoice limitation:** the current attachment is explicitly labelled a payment receipt, not a statutory VAT invoice. A valid tax invoice requires the supplier's confirmed legal entity details and, where applicable, VAT registration number and VAT treatment. Those facts are not established in this repository and must not be fabricated.

## Enterprise inbound proposals

The inbound handler identifies enquiries about custom portal/software development, booking or appointment systems, enterprise work, retainers and priority sprints. Gemini drafts a proposal with indicative ranges:

- Standard delivery: $1,800–$3,000 USD.
- Priority sprint: $2,250–$3,750 USD.

A Discord deals embed is sent to `DISCORD_DEALS_URL`. Proposal emails include a BSC USDT wallet/QR details link for an indicative minimum retainer and state that payment should not be made until scope and retainer are agreed in writing.

The enterprise payment-details link is not yet an enterprise order/contract acceptance or amount-specific on-chain verification workflow. Enterprise retainers are not automatically reconciled against a signed statement of work.

## Outreach and run reporting

Outreach is consent-gated. The pipeline filters for valid email addresses, recorded consent and consent timestamp, suppression status, duplicate claims and configured rate limits. It does not harvest or scrape email addresses.

Agent 13 selects 180–420 seconds of inter-message pacing. A run sends at most three eligible emails. Agent 20 writes a D1 run event and posts a Discord embed with run number, discovered prospect scores, dispatched email count, pacing and confirmed payment revenue for the UTC day. The score in this report is the prospect record score; the outreach run does not execute a fresh PageSpeed audit for every discovered prospect.

Payment confirmation posts a Discord celebration embed. Unhandled Worker exceptions attempt to post to `DISCORD_ERROR_URL`; retries are bounded to Agent 19's retry wrappers and GitHub Actions curl retries. This is not a guarantee of self-recovery from every failure.

## Production validation checklist

Before accepting live customers or relying on the autonomous pipeline:

1. Deploy Pages and Worker and confirm every route returns the expected response.
2. Confirm the D1 binding, schema bootstrap and `GET /api/health`.
3. Configure and test all Worker, Pages and GitHub secrets.
4. Verify the BSC receiver address and token contract independently; test with a controlled low-risk transaction before customer use.
5. Verify Resend sender-domain DNS (SPF, DKIM, DMARC) and attachment delivery.
6. Test inbound webhook authentication, duplicate handling, enterprise alerts and email retries.
7. Test token expiry, single-use download semantics and concurrent redemption.
8. Verify Discord webhooks and the daily run cap.
9. Have the Privacy Policy, Terms and supplier invoice identity reviewed by qualified UK professionals.
10. Run a full end-to-end browser and production smoke test.

Source commits alone do not prove deployment, D1 provisioning, webhook delivery or live payment correctness. Never place API keys, wallet private keys or other secrets in this repository.


### Search indexing, journal and inbound email DNS

- Static sitemap: `public/sitemap.xml` (published at `https://ummehibatech.pages.dev/sitemap.xml`). It lists the homepage, legal pages, unsubscribe page, journal and three existing SEO audit routes.
- Crawler policy: `public/robots.txt` allows all crawlers and references the sitemap.
- Search Console: replace `YOUR_VERIFICATION_CODE` in `public/index.html` with the exact token supplied by Google Search Console. The HTML verification file `public/google-verification.html` is a placeholder; for HTML-file verification, replace it with the exact downloaded Google file name and contents. Do not submit the placeholder as proof of ownership.
- Journal: `public/blog.html` lists three articles under `public/blog/`; each article includes Article JSON-LD, canonical/social metadata and an internal link to the audit form.
- Social sharing: the homepage and journal pages reference `public/og-image.svg` as the Open Graph/Twitter preview image.
- MX for inbound replies: add this record in the Cloudflare DNS zone for `ummehibatech.com`:

  | Type | Name | Target | Priority |
  |---|---|---|---:|
  | MX | `hello` | `inbound-smtp.resend.com` | 10 |

  This record is intended to enable inbound mail for `hello@hello.ummehibatech.com`. Confirm the exact receiving domain and setup in Resend before relying on replies; an MX record alone does not configure the Resend receiving webhook or mail routing. Preserve any existing MX records required by other mail services.
