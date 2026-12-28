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

`/cram-sheets` lists the free CompTIA Security+ PBQ and CompTIA CySA+ PDF downloads. The list lives in `src/data/cram-sheets.json`. Sheets tagged with a `SY0-` exam appear under CompTIA Security+ PBQ cram sheets. Sheets tagged `CS0-004` appear under CompTIA CySA+ cram sheets.

`/study-guides` lists the free CompTIA CySA+ V4 (CS0-004) study-guide PDFs. Metadata lives in `src/data/study-guides.ts`. The files themselves are static downloads under `public/downloads/cysa-v4/`.

Each sheet needs `slug`, `code`, `title`, `exams`, `pages`, `summary`, and `pdfFileId`. Security+ PBQ sheets also keep `episodeTitle`. `folderUrl` and `preview` are optional: omit `folderUrl` to hide the Drive folder link, and omit `preview` to show the sheet code in the card. A `preview` value such as `cysa-01-preview.png` points at a page-1 image in `src/assets/cram-sheets/`. Existing previews are 1275×1650 PNG. Both the page and the download allowlist read that file, so one complete entry updates `/cram-sheets` and `dist/_worker.js` on the next build. `npm run build` fails and names the slug and field if `pages`, `summary`, or `pdfFileId` is missing, so an unfinished sheet cannot ship.

To add PBQ-05 or a later CySA+ sheet, append one complete object to that file.

`/intel` lists CISA KEV entries with FIRST EPSS scores, CISA and UK NCSC advisories, and vetted security headlines. The page reads `/api/intel.json`.

`/live` is the Live CVE & Threat Command dashboard. It reads `/api/intel.json` and falls back to `/data/live-intel-snapshot.json` if the live feed is slow or unreachable. Rebuild the snapshot with `node scripts/build-live-snapshot.mjs`.

`/check` is a public URL and domain lookup. The page loads Cloudflare Turnstile only on that route, using `PUBLIC_TURNSTILE_SITE_KEY`. The form posts to `/api/check`.

`npm run build` writes `dist/_routes.json` and `dist/_worker.js` after the static site. Cloudflare Pages runs the worker for `/dl/*`, `/api/intel.json`, and `/api/check`. The intel endpoint aggregates public CISA, FIRST, NCSC, and publisher feeds, strips HTML on the server, and caches at the edge. `/api/check` verifies Turnstile with `TURNSTILE_SECRET_KEY`, queries Cloudflare URL Scanner and Domain Intelligence with `CF_INTEL_API_TOKEN` and `CF_ACCOUNT_ID`, caches each hostname in the `INTEL_KV` binding for 6 hours, and caps Domain Intelligence calls at 80 per UTC month. A known cram-sheet slug redirects to that sheet's Google Drive PDF. `GET` records the download when the D1 binding `DB` is present. `HEAD` redirects and does not count. An unknown slug returns 404 and writes nothing. There is no public stats URL. Counts are read privately from D1.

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
