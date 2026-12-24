# Late Watch Defense

Static site for the Late Watch Defense channel. Astro builds it to plain files in `dist/`.

## Commands

```bash
npm install
npm run dev       # local dev server
npm run build     # write the static site to dist/ and generate the download worker
npm run preview   # serve dist/ locally
```

Node.js 22 or newer is required.

## Site URL

`astro.config.mjs` sets `site` to `https://latewatchdefense.com`. Canonical and social image URLs use that origin.

## Page

The home route is `index`. Copy is the recommended landing draft: hero, about, content pillars, YouTube subscribe link, secondary links, and footer. The home and cram-sheet heroes use the host banners in `src/assets/brand/`. Fonts are self-hosted with `@fontsource` (Anton, Inter, JetBrains Mono). No cookies or third-party ad trackers. The site uses cookie-free Cloudflare Web Analytics, and /check/ loads Cloudflare Turnstile.

## Cram sheets

`/cram-sheets` lists the free PBQ PDF downloads. The list lives in `src/data/cram-sheets.json`.

To add PBQ-05 or any later sheet, append one object to that file (`slug`, `code`, `title`, `episodeTitle`, `exams`, `pages`, `summary`, `pdfFileId`, `folderUrl`, and an optional `preview` filename). Both the page and the download allowlist read that file, so one entry updates `/cram-sheets` and `dist/_worker.js` on the next build. A `preview` value such as `pbq-05-preview.png` points at a page-1 image in `src/assets/cram-sheets/`. If it is omitted, the card still renders.

`/intel` lists CISA KEV entries with FIRST EPSS scores, CISA and UK NCSC advisories, and vetted security headlines. The page reads `/api/intel.json`.

`/live` is the Live CVE & Threat Command dashboard. It reads `/api/intel.json` and falls back to `/data/live-intel-snapshot.json` if the live feed is slow or unreachable. Rebuild the snapshot with `node scripts/build-live-snapshot.mjs`.

`/check` is a public URL and domain lookup. The page loads Cloudflare Turnstile only on that route, using `PUBLIC_TURNSTILE_SITE_KEY`. The form posts to `/api/check`.

`/contact` is the contact form. It posts to `/api/contact`. The Pages worker verifies Turnstile, then calls the private `latewatch-contact-mail` Worker through the `CONTACT_MAIL` service binding. That Worker rate-limits by the Cloudflare `CF-Connecting-IP` header and sends plain-text mail with a `send_email` binding.

`npm run build` writes `dist/_routes.json` and `dist/_worker.js` after the static site. Cloudflare Pages runs the worker for `/dl/*`, `/api/intel.json`, `/api/check`, and `/api/contact`. The intel endpoint aggregates public CISA, FIRST, NCSC, and publisher feeds, strips HTML on the server, and caches at the edge. `/api/check` verifies Turnstile with `TURNSTILE_SECRET_KEY`, queries Cloudflare URL Scanner and Domain Intelligence with `CF_INTEL_API_TOKEN` and `CF_ACCOUNT_ID`, caches each hostname in the `INTEL_KV` binding for 6 hours, and caps Domain Intelligence calls at 80 per UTC month. A known cram-sheet slug redirects to that sheet's Google Drive PDF. `GET` records the download when the D1 binding `DB` is present. `HEAD` redirects and does not count. An unknown slug returns 404 and writes nothing. There is no public stats URL. Counts are read privately from D1.

`downloads` keeps one row per slug (`total`, `last_download_at`). `downloads_daily` keeps one row per slug per UTC day (`count`).

```sql
CREATE TABLE downloads (
  slug TEXT PRIMARY KEY,
  total INTEGER NOT NULL,
  last_download_at TEXT NOT NULL
);

CREATE TABLE downloads_daily (
  slug TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (slug, day)
);
```
