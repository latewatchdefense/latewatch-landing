# Late Watch Defense

Static one-page site for the Late Watch Defense channel. Astro builds it to plain files in `dist/`.

## Commands

```bash
npm install
npm run dev       # local dev server
npm run build     # write the static site to dist/
npm run preview   # serve dist/ locally
```

Node.js 22 or newer is required.

## Site URL

No channel domain is registered yet. `astro.config.mjs` sets `site` to `https://example.invalid` so canonical and social image URLs resolve. There is a TODO in that file to replace the placeholder before launch.

## Page

One route, `index`. Copy is the recommended landing draft: hero, about, content pillars, YouTube subscribe link, secondary links, and footer. The hero image is the cartoon banner (`src/assets/hero-banner.png`). The build emits AVIF, WebP, and JPEG versions at 480, 768, and 1024 pixels wide. Fonts are self-hosted with `@fontsource` (Anton, Inter, JetBrains Mono). No analytics, cookies, or third-party scripts.
