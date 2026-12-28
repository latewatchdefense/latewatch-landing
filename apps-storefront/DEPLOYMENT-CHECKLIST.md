# Late Watch Defense™ Android App Storefront — deployment checklist

This checklist is for `apps.latewatchdefense.com`. Complete each step **only after owner approval**. This repository change does **not** provision live Cloudflare, Stripe, DNS, or R2 resources.

Existing `latewatchdefense.com` site files stay untouched. All storefront code lives in `apps-storefront/`.

## Cost note (read first)

Cloudflare R2 includes a free tier of **10 GB-month of Standard storage per month**, plus 1 million Class A operations and 10 million Class B operations. **R2 egress (data transfer to the Internet) is free**, including APK downloads streamed through the Worker. Signed APKs for these four apps are expected to stay well inside the 10 GB free storage tier.

## 0. Preconditions

- [ ] Owner approval is recorded for provisioning.
- [ ] Confirm the Cloudflare account that already hosts Late Watch Defense™ Workers.
- [ ] Keep `STRIPE_MODE` at `"test"` until a separate live-mode approval.
- [ ] Do not enable `workers.dev` or preview URLs (`workers_dev: false`, `preview_urls: false`).

## 1. Create the R2 bucket

- [ ] Create R2 bucket `latewatch-android-apks`.
- [ ] Leave the bucket **private**. Do not enable a public `r2.dev` URL.
- [ ] Confirm the Worker binding name remains `APKS`.

## 2. Deploy the Worker

From `apps-storefront/worker/`:

```bash
npm ci
npx tsc --noEmit
npm test
npx wrangler deploy
```

- [ ] Worker name is `latewatch-apps-storefront`.
- [ ] Observability is enabled with `"redact_query_string": true`.
- [ ] Vars remain `STRIPE_MODE: "test"` and `STOREFRONT_ORIGIN: "https://apps.latewatchdefense.com"`.

## 3. Attach the custom domain

- [ ] Add custom domain `apps.latewatchdefense.com` to the Worker (or to the Pages project plus Worker routes).
- [ ] Route these paths to the Worker:
  - `/releases.json`
  - `/releases/*`
  - `/download/*`
  - `/api/storefront/*`
- [ ] Confirm HTTPS on `https://apps.latewatchdefense.com`.
- [ ] Do **not** attach this Worker to `latewatchdefense.com`.

## 4. Deploy the static storefront UI

From `apps-storefront/web/`:

```bash
npm ci
npm run build
```

- [ ] Publish `apps-storefront/web/dist/` to Cloudflare Pages (or Worker static assets) on `apps.latewatchdefense.com`.
- [ ] Confirm `public/_headers` is applied (nosniff, DENY, strict-origin referrer, CSP with no third-party scripts).
- [ ] Confirm the homepage, Copy SHA-256, Download Signed APK on all four cards, Intel 3-plan selector, and disabled Pro Upgrade labels on the other three apps.

## 5. Upload the signed APKs and publish the manifest

- [ ] Build and sign each Standard Android APK offline. Verified catalog values:
  - Late Watch Intel™ `1.1.0` (`versionCode` 11), `5,669,401` bytes, SHA-256 `75c32e7a37d68c35c393725ef39fb450e4bdf8109cf276f8d4a3ffb51cd69b72`
  - Late Watch Prep: CompTIA Security+ & CompTIA CySA+ `1.1.0` (`versionCode` 5, `minAndroidSdk` 24, `targetSdk` 36), `4,313,132` bytes, SHA-256 `b5e9a54081ed501420dbfeffb63294d507cd13372a1bcdef2c1932f8c54d9450`
  - Late Watch Prep: CompTIA A+ & CompTIA Network+ `1.1.0` (`versionCode` 4, `minAndroidSdk` 24, `targetSdk` 36), `4,092,233` bytes, SHA-256 `7ab416989fb0aac2527b81935780b022e7397f613eceeb2dae68516a683677a2`
  - Scam & Log Check `1.0.21` (`versionCode` 23, `minAndroidSdk` 26, `targetSdk` 36), `11,236,248` bytes, SHA-256 `3f6818c40520cb466d8906ee592d7d4d5d848c8942cf185e9f4ba618902f5166`
- [ ] Compute SHA-256 and byte size of each **signed** file. The checksum must be 64 hexadecimal characters.
- [ ] Upload to:

```text
apks/com.latewatchdefense.intel/1.1.0/late-watch-intel-1.1.0.apk
apks/com.latewatchdefense.prep/1.1.0/LateWatchPrep-SecPlus-1.1.0-android.apk
apks/com.latewatchdefense.aplusnetwork/1.1.0/LateWatchPrep-APlusNetwork-1.1.0-android.apk
apks/com.latewatchdefense.scamlogcheck/1.0.21/ScamAndLogCheck-1.0.21-android.apk
```

- [ ] Keep the catalog SHA-256 and `sizeBytes` values aligned with the uploaded signed files.
- [ ] Upload `releases/manifest.json` (see `worker/r2-layout.json`).
- [ ] Enable each storefront **Download Signed APK** button only after that signed APK and 64-hex checksum are published.
- [ ] Verify:
  - `GET https://apps.latewatchdefense.com/releases.json`
  - `GET https://apps.latewatchdefense.com/releases/com.latewatchdefense.intel.json`
  - `GET https://apps.latewatchdefense.com/releases/com.latewatchdefense.prep.json`
  - `GET https://apps.latewatchdefense.com/releases/com.latewatchdefense.aplusnetwork.json`
  - `GET https://apps.latewatchdefense.com/releases/com.latewatchdefense.scamlogcheck.json`
  - `GET https://apps.latewatchdefense.com/download/com.latewatchdefense.intel/late-watch-intel-1.1.0.apk`
  - `GET https://apps.latewatchdefense.com/download/com.latewatchdefense.prep/LateWatchPrep-SecPlus-1.1.0-android.apk`
  - `GET https://apps.latewatchdefense.com/download/com.latewatchdefense.aplusnetwork/LateWatchPrep-APlusNetwork-1.1.0-android.apk`
  - `GET https://apps.latewatchdefense.com/download/com.latewatchdefense.scamlogcheck/ScamAndLogCheck-1.0.21-android.apk`
- [ ] Confirm response headers: `Content-Type: application/vnd.android.package-archive`, `Content-Disposition`, `X-Content-Type-Options: nosniff`, `Cache-Control: public, max-age=3600`. Emit `X-APK-SHA256` only when the published checksum is 64-hex.

Until the object exists, the download route returns JSON 404 (`apk_not_uploaded`). If the `APKS` binding is missing, it returns JSON 503 (`r2_unbound`).

## 6. Stripe sandbox secrets and D1 (STRIPE-01)

Do this only after owner approval for Stripe work. Default remains sandbox/test.

- [ ] Use the dedicated storefront D1 database `latewatch-apps-storefront-orders` (`eb2f55a7-1a42-445a-b8e0-3149674976d9`).
- [ ] Apply `apps-storefront/worker/migrations/0001_stripe_orders.sql` (or `schema/stripe_orders.sql`).
- [ ] Keep the D1 binding named `DB` in `wrangler.jsonc` pointed at `latewatch-apps-storefront-orders`.
- [ ] Set Worker secrets (never commit values):

```bash
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
npx wrangler secret put STRIPE_PRICE_INTEL_MONTHLY
npx wrangler secret put STRIPE_PRICE_INTEL_YEARLY
npx wrangler secret put STRIPE_PRICE_INTEL_LIFETIME
npx wrangler secret put LICENSE_SIGNING_SECRET
```

- [ ] Use **test-mode** Stripe keys (`sk_test_…`) while `STRIPE_MODE` is `"test"`.
- [ ] Point the Stripe webhook endpoint at `POST /api/storefront/webhook`.
- [ ] Set the Stripe webhook endpoint API version to `2025-03-31.basil` or later. The handler reads legacy `invoice.subscription` and basil `invoice.parent.subscription_details.subscription`.
- [ ] Keep webhook `event.livemode` aligned with `STRIPE_MODE`. Test-mode events are rejected when `STRIPE_MODE` is `"live"`, and live-mode events are rejected unless `STRIPE_MODE` is `"live"`.
- [ ] `POST /api/storefront/checkout` must keep using the server-side price allowlist. Ignore any client-supplied price. Checkout Sessions must include `metadata[app_id]` and `metadata[plan]`.
- [ ] `POST /api/storefront/webhook` verifies `Stripe-Signature` with HMAC-SHA256 and writes paid orders into `stripe_orders`.
- [ ] `POST /api/storefront/license/verify` reads only webhook-verified `stripe_orders` rows and never mints a license from an unverified `checkoutSessionId`.
- [ ] Until D1 is bound, license verify and the webhook return structured 503.
- [ ] Until Stripe secrets are bound, checkout returns structured 503.
- [ ] Keep Pro Upgrade checkout enabled only on the Late Watch Intel™ card. The other three apps stay disabled with **Pro Upgrade coming soon**.

### Mandatory pre-live Stripe gates

Do **not** enable live Stripe Checkout or label Pro Upgrade as an active purchase path until all three gates are complete:

- [ ] **(a)** A signature-verified Stripe webhook handler records paid orders into `stripe_orders`.
- [ ] **(b)** An Android app release can redeem storefront licenses.
- [ ] **(c)** The Privacy Policy and Terms of Use cover Stripe billing, cancellations, refunds, and non-transferability with Google Play and the Apple App Store.

Live-mode keys and `"STRIPE_MODE": "live"` require a separate explicit owner approval after those gates.

## 7. Rollback

If a deploy misbehaves:

1. [ ] Roll the Worker back to the previous version in the Cloudflare dashboard, or:

```bash
npx wrangler rollback
```

2. [ ] Restore the previous Pages/static deployment if the UI is wrong.
3. [ ] If a bad APK was published, delete or replace the R2 object and republish `releases/manifest.json` with the last known-good SHA-256.
4. [ ] If Stripe checkout is faulty, delete `STRIPE_SECRET_KEY` (or rotate it) so `/api/storefront/checkout` returns 503 again.
5. [ ] Custom domain `apps.latewatchdefense.com` can be detached without affecting `latewatchdefense.com`.
6. [ ] Worker rollback does **not** roll back R2 objects, D1 rows, or secrets. Revert those separately.

## 8. Out of scope until approved

- Creating the R2 bucket, D1 database, Worker, Pages project, DNS records, or custom domain
- Uploading a real signed APK
- Setting Stripe live keys
- Enabling Pro Upgrade checkout on apps other than Late Watch Intel™
- Changing landing-site files other than the Late Watch Intel™ Privacy Policy and Terms of Use
