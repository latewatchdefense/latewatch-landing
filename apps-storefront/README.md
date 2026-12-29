# Late Watch Defense™ Android App Storefront

Standalone storefront for `https://apps.latewatchdefense.com`.

- `worker/` — Cloudflare Worker, R2 APK streaming, release JSON, Stripe Checkout, catalog, receipts, billing portal, signature-verified webhooks, and D1 license verification
- `web/` — Astro static UI matching the `/live/` midnight-indigo HUD, including `/checkout/`, `/checkout/success/`, and `/billing/`
- `DEPLOYMENT-CHECKLIST.md` — resources to create only after explicit approval

The existing root `latewatchdefense.com` site is separate and is not modified by this directory.

## Local checks

```bash
cd worker && npm ci && npm test && npx tsc --noEmit
cd ../web && npm ci && npm run build
```
