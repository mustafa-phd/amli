# مفاتيح الجنان (Amli)

A Progressive Web App for Shia daily prayer times, Hijri calendar occasions, and Mafatih al-Jinan deeds and supplications, deployed on Cloudflare Workers with Static Assets.

## Architecture

The canonical dataset lives in `data/mafatih_full.json` and is served by the Cloudflare Worker (`src/worker.js`) through two read-only JSON endpoints:

- **`GET /api/mafatih/index`**: Returns the 700-item minified slim index containing only the 8 fields required for startup rendering (`id`, `title`, `type`, `temporal`, `subtemporal`, `main`, `when_tag`, `about`).
- **`GET /api/mafatih/items/:id`**: Validates that `:id` is an integer present in the dataset (`2`–`701`) and returns only the modal detail fields (`id`, `arabic_text`, `guide`, `fadila`, `after_ziyarah`). Returns HTTP `400` for non-numeric IDs and HTTP `404` for unknown IDs.

Both endpoints set `Cache-Control` and strong `ETag` headers and support conditional `If-None-Match` (`304 Not Modified`) requests.

> **Note on hosting:** The app fetches `/api/mafatih/index` and `/api/mafatih/items/:id` from the Cloudflare Worker API first, and automatically falls back to the static slim index (`data/mafatih_index.json`) and detail chunks (`data/details/chunk_*.json`) when served from static hosting. Inline `#mafatih-data` embeds also remain supported.

## Development & Testing

Run the unit tests using Node.js (v22+):

```bash
npm test
```

Run locally or deploy with Cloudflare Wrangler:

```bash
npx wrangler dev
npx wrangler deploy
```
