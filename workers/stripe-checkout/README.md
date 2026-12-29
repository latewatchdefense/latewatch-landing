# Late Watch Defense™ Stripe Checkout Worker

Standalone Cloudflare Worker for Stripe Hosted Checkout (`hosted_web_0001`) on `latewatchdefense.com`. This package is sandbox / test mode only until secrets and D1 are configured. It does not deploy itself and does not change the Astro site.

## What it serves

| Route | Purpose |
| --- | --- |
| `POST /api/checkout` | Create or reuse a Hosted Checkout Session. Default response is `303` to Stripe. Send `Accept: application/json` without `text/html` for `{ url, orderId, status }`. |
| `POST /api/stripe-webhook` | Verify the Stripe signature, retrieve the fresh Checkout Session, and fulfill only when payment is confirmed. |
| `GET /api/checkout/catalog` | Public catalog of allowlisted prices used by Checkout. |
| `GET /api/checkout/receipt?session_id=` | Sanitized receipt for a paid Checkout Session. If the webhook is late, a paid Stripe session still fulfills the order here. |
| `GET /api/checkout/download?session_id=&exp=&sig=` | Signed Study Pack PDF download. Links expire after 24 hours. |
| `POST /api/billing-portal` | Create a Stripe Customer Portal session from a paid Checkout Session id. |
| `GET /checkout/return?token=` | Legacy D1 order status page. A visit to this URL never marks an order paid. |
| `GET /checkout/cancel?token=` | Same token lookup as return, with cancel copy. |
| `GET /api/checkout/status?token=` | JSON status for the same unguessable lookup token. |

Hosted Checkout `success_url` is now `/checkout/success/?session_id={CHECKOUT_SESSION_ID}&token=...`. Cancel returns to `/checkout/study-pack/?canceled=1`. One-time `invoice_creation` stays off unless `STRIPE_INVOICE_CREATION_ENABLED=true`.

Authorization for return, cancel, and status is the 32-byte lookup token. The Worker stores only `SHA-256(token)`. A bare `order_id` or Stripe `session_id` is not accepted.

Retrying `POST /api/checkout` with the same idempotency key reuses an open Checkout Session. After the order is `paid`, the same key returns `409 Conflict` and does not create another Session.

## Local setup

```bash
cd workers/stripe-checkout
npm install
npx wrangler d1 create latewatch-stripe-orders
```

Copy the returned `database_id` into `wrangler.jsonc` in place of `REPLACE_WITH_D1_DATABASE_ID`. Then apply the schema:

```bash
npx wrangler d1 migrations apply latewatch-stripe-orders --local
```

Create `.dev.vars` from `.dev.vars.example`. Use a restricted sandbox key (`rk_test_...`) with Checkout Sessions read and write. Do not use a live key. Do not commit `.dev.vars`.

```bash
npx wrangler dev
```

## Worker secrets

Set these on the Worker after a future deploy. This PR does not deploy.

```bash
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
```

| Secret | Notes |
| --- | --- |
| `STRIPE_SECRET_KEY` | Restricted sandbox key (`rk_test_...`) with Checkout Sessions write/read. |
| `STRIPE_WEBHOOK_SECRET` | Endpoint signing secret (`whsec_...`) for `POST /api/stripe-webhook`. |

Non-secret vars in `wrangler.jsonc`:

| Var | Default | Notes |
| --- | --- | --- |
| `STRIPE_MODE` | `test` | Sandbox allowlist is used only when this is not `live`. |
| `STRIPE_AUTOMATIC_TAX_ENABLED` | `false` | Keep off until head office and tax registrations exist in Stripe. |
| `SITE_ORIGIN` | `https://latewatchdefense.com` | Origin for Checkout success and cancel URLs. |
| `STRIPE_ALLOWED_PRICES_JSON` | unset | Optional JSON map of `priceId -> { productId, name, unitAmount, currency }`. |
| `STRIPE_INVOICE_CREATION_ENABLED` | `false` | Leave off unless one-time invoice creation is approved. |
| `STUDY_PACK_DIRECT_CHECKOUT_ENABLED` | `false` | Keep off until the paid Study Pack PDF is uploaded and downloadable. |
| `DOWNLOAD_SIGNING_SECRET` | unset | Optional. If unset, download links are signed with `STRIPE_WEBHOOK_SECRET`. |

R2 binding `STUDY_PACK` is reserved for `study-pack/late-watch-security-fundamentals-study-pack.pdf`. The paid PDF is not in this public repository, and the `latewatch-study-pack` bucket does not exist yet. Direct checkout stays off until that file can be delivered. |

Default sandbox price when `STRIPE_MODE !== "live"` and no allowlist JSON is set:

- Price: `price_1Ur2jdH5s4hs2UvcZ5VsAnk4`
- Product: `prod_VsoMcnMEnETev4`
- Name: `Late Watch Defense™ — CompTIA Security+ Study Pack`
- Amount: `1900` USD cents

## Tests

```bash
cd workers/stripe-checkout
npm test
npm run typecheck
```

Tests mock Stripe Checkout Session create/retrieve/list and sign webhook payloads with real HMAC-SHA256 in Stripe's `t=...,v1=...` format.

## Remote D1 (later, not part of this PR)

```bash
npx wrangler d1 migrations apply latewatch-stripe-orders --remote
```

Do not switch `STRIPE_MODE` to `live` until live prices, tax, and webhook endpoints are ready.
