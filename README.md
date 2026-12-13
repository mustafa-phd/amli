# مفاتيح الجنان (Amli)

A Progressive Web App for Shia daily prayer times, Hijri calendar occasions, and Mafatih al-Jinan deeds and supplications, deployed as **100% pure Cloudflare Workers Static Assets** with zero Worker script invocations, zero `/api/*` endpoints, and zero per-request billing.

## Architecture

The site is served exclusively from Cloudflare's edge static asset network (`wrangler.jsonc` declares `"assets": { "directory": "." }` with no `"main"` Worker entrypoint and no server-side scripts):

- **`data/mafatih_index.json`**: Minified slim catalog index loaded directly as a static asset for fast startup rendering.
- **`data/details/chunk_*.json`**: 50-item static detail chunks loaded on demand when a user opens an entry modal or full-screen reader.
- **`data/catalog_manifest.json`**: Tiny SHA-256 hash manifest used by the client for targeted IndexedDB cache invalidation without re-downloading unchanged JSON files.
- **`data/calendar_schedule.json`**, **`data/cities.json`**, **`data/hijri_months.json`**, **`data/sources_catalog.json`**, **`data/citations_by_id.json`**: Static JSON datasets loaded directly from edge storage on demand.
- **`.assetsignore`**: Excludes development, test, and repository files (`tests/`, `scripts/`, `node_modules/`, `.git/`, `.github/`, `wrangler.jsonc`, `package.json`, `README.md`, `data/mafatih_full.json`) from deployment.

### Prayer Time Notifications

Prayer times are calculated 100% client-side using our zero-dependency astronomical engine (`src/astro-engine.js`). Browser notifications (`Notification` API + Service Worker `showNotification`) run locally in the foreground while the app is open, with zero backend push server or Cron triggers.

### Dataset Schema Note (`guide.niyyah`)

To prevent intention prompts from drifting out of sync with devotional titles, standard-template `guide.niyyah` strings are omitted from `data/mafatih_full.json` (and derived `data/details/chunk_*.json` files). At render time, `index.html` dynamically generates the intention step from `title` and `type`:

- For `type === "تعقيبات"`: `البقاء في مصلاك متجهاً للقبلة بعد التسليم مباشرة بنية تعقيب الصلاة بـ «{title}».`
- For all other types: `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «{title}» قربةً إلى الله تعالى.`
- Entries that require custom intention text may still define `guide.niyyah` (with optional `{title}` token interpolation), which takes precedence over the default template.

After editing `data/mafatih_full.json`, run `python3 scripts/split_dataset.py` to regenerate `data/mafatih_index.json` and `data/details/chunk_*.json`.

### Runtime Sunset Grouping & Occasion Adapter

At runtime, `src/worship-schedule.js` (`classifyNocturnalPractice`, `partitionNocturnalItems`) and `app.js` separate nocturnal/eve-eligible deeds from daytime deeds inside the Hijri Calendar (`#dayOccList`) and surface matched annual and monthly occasions on the Prayer Times timeline (`buildWorshipStations`) without modifying static JSON schemas. Eve-matched nocturnal deeds anchor at local `pt.sunset` via `src/astro-engine.js`.

> **Known limitation:** 46 annual entries remain anchorless in the underlying static datasets (`data/mafatih_full.json`, `data/timing_windows.json`, `data/calendar_schedule.json`) and fall back to runtime title/window heuristics or the anytime shelf on the Prayer Times timeline.

> **Note on hosting & offline support:** The app renders local prayer times immediately on startup, then hydrates the catalog in the background directly from static `data/mafatih_index.json` and `data/details/chunk_*.json` files with IndexedDB persistence. A service worker (`sw.js`) caches the app shell and static assets for offline use, and all UI icons are embedded as an inline SVG `<symbol>` sprite with zero external icon-font requests.

### Key UI & Accessibility Features
- **Responsive RTL layout:** Two-pane desktop workspace (`>=1024px`), fluid tablet grid (`520px–1023px`), and mobile 2-column grid with a bottom-sheet category picker and narrow-screen (`<=400px`) RTL safeguards.
- **Unified progress & checklists:** Daily completion tracking and per-step checklists persisted under `mafatih_progress_v1` (60-day rolling retention, with automatic migration from legacy `mafatih_completions_v1`), synchronized across worship cards, calendar badges, daily summary bar, and detail modals.
- **Accessibility & High-Contrast Mode:** Semantic HTML landmarks, ARIA live announcements, focus-trapped dialogs with `inert` background handling, WCAG 2.2 AA contrast & focus indicators, `@media (forced-colors: active)`, and a header High-Contrast toggle (`data-contrast="high"`).

## Development & Testing

Run the Node.js unit test suite (Node.js v22+) and Playwright E2E tests:

```bash
npm test
python3 tests/test_focus_retention.py
```

Preview locally or deploy pure static assets with Cloudflare Wrangler:

```bash
npx wrangler dev
npx wrangler deploy
```
