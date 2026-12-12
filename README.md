# مفاتيح الجنان (Amli)

A Progressive Web App for Shia daily prayer times, Hijri calendar occasions, and Mafatih al-Jinan deeds and supplications, deployed on Cloudflare Workers with Static Assets.

## Architecture

The canonical dataset lives in `data/mafatih_full.json` and is served by the Cloudflare Worker (`src/worker.js`) through two read-only JSON endpoints:

- **`GET /api/mafatih/index`**: Returns the 700-item minified slim index containing only the 8 fields required for startup rendering (`id`, `title`, `type`, `temporal`, `subtemporal`, `main`, `when_tag`, `about`).
- **`GET /api/mafatih/items/:id`**: Validates that `:id` is an integer present in the dataset (`2`–`701`) and returns only the modal detail fields (`id`, `arabic_text`, `guide`, `fadila`, `after_ziyarah`). Returns HTTP `400` for non-numeric IDs and HTTP `404` for unknown IDs.

Both endpoints set `Cache-Control` and strong `ETag` headers and support conditional `If-None-Match` (`304 Not Modified`) requests.

### Web Push Prayer Reminders

The Cloudflare Worker (`src/worker.js`, `src/push-backend.js`, `src/prayer-schedule.js`, `src/webpush.js`) also powers closed-tab Web Push prayer reminders using pure Web Crypto (RFC 8292 VAPID ES256 + RFC 8291 `aes128gcm`), `adhan`, Cloudflare KV (`PUSH_SUBSCRIPTIONS`), and a 1-minute Cron Trigger (`* * * * *`):

- **`GET /api/push/vapid-public-key`**: Returns the public VAPID key (`VAPID_PUBLIC_KEY`) for `pushManager.subscribe()` (returns HTTP `503` if unconfigured; `VAPID_PRIVATE_KEY` is never exposed to clients).
- **`POST /api/push/subscribe`**: Stores minimal subscription data in KV (push endpoint, keys, coarse coordinates rounded to 2 decimal places, timezone, prayer toggles `showShuruq`/`showAsrFadila`/`showIshaOpt`, and calculation settings) with no user accounts or PII.
- **`POST /api/push/unsubscribe`** / **`DELETE /api/push/subscribe`**: Removes a subscription from KV.
- **`scheduled` cron handler**: Computes upcoming prayer times per subscriber with `adhan`, dispatches VAPID-signed encrypted Web Push payloads to `sw.js`, and automatically prunes expired endpoints returning HTTP `404` or `410`.

To enable Web Push in Cloudflare Workers, bind a KV namespace named `PUSH_SUBSCRIPTIONS` in `wrangler.jsonc`, set `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` vars, and store the private key as a secret via `npx wrangler secret put VAPID_PRIVATE_KEY`. If the push backend is unconfigured or unreachable, `index.html` degrades gracefully to foreground catch-up notifications.

### Dataset Schema Note (`guide.niyyah`)

To prevent intention prompts from drifting out of sync with devotional titles, standard-template `guide.niyyah` strings are omitted from `data/mafatih_full.json` (and derived `data/details/chunk_*.json` files). At render time, `index.html` dynamically generates the intention step from `title` and `type`:

- For `type === "تعقيبات"`: `البقاء في مصلاك متجهاً للقبلة بعد التسليم مباشرة بنية تعقيب الصلاة بـ «{title}».`
- For all other types: `استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «{title}» قربةً إلى الله تعالى.`
- Entries that require custom intention text may still define `guide.niyyah` (with optional `{title}` token interpolation), which takes precedence over the default template.

After editing `data/mafatih_full.json`, run `python3 scripts/split_dataset.py` to regenerate `data/mafatih_index.json` and `data/details/chunk_*.json`.

> **Note on hosting & offline support:** The app renders local prayer times immediately on startup, then hydrates the catalog in the background from `/api/mafatih/index` and `/api/mafatih/items/:id` (with automatic fallback to static `data/mafatih_index.json` and `data/details/chunk_*.json` chunks, or inline `#mafatih-data` embeds). A stale-while-revalidate service worker (`sw.js`) caches the app shell and static/API assets for offline use, and all UI icons are embedded as an inline SVG `<symbol>` sprite with zero external icon-font requests.

### Key UI & Accessibility Features
- **Responsive RTL layout:** Two-pane desktop workspace (`>=1024px`), fluid tablet grid (`520px–1023px`), and mobile 2-column grid with a bottom-sheet category picker and narrow-screen (`<=400px`) RTL safeguards.
- **Unified progress & checklists:** Daily completion tracking and per-step checklists persisted under `mafatih_progress_v1` (60-day rolling retention, with automatic migration from legacy `mafatih_completions_v1`), synchronized across worship cards, calendar badges, daily summary bar, and detail modals.
- **Accessibility & High-Contrast Mode:** Semantic HTML landmarks, ARIA live announcements, focus-trapped dialogs with `inert` background handling, WCAG 2.2 AA contrast & focus indicators, `@media (forced-colors: active)`, and a header High-Contrast toggle (`data-contrast="high"`).

## Development & Testing

Run the Cloudflare Worker unit tests (Node.js v22+) and Playwright focus-retention tests:

```bash
npm test
python3 tests/test_focus_retention.py
```

Run locally or deploy with Cloudflare Wrangler:

```bash
npx wrangler dev
npx wrangler deploy
```
