# مفاتيح الجنان (Amli)

A Progressive Web App for Shia daily prayer times, Hijri calendar occasions, and Mafatih al-Jinan deeds and supplications, deployed on Cloudflare Workers with Static Assets.

## Architecture

The canonical dataset lives in `data/mafatih_full.json` and is served by the Cloudflare Worker (`src/worker.js`) through two read-only JSON endpoints:

- **`GET /api/mafatih/index`**: Returns the 700-item minified slim index containing only the 8 fields required for startup rendering (`id`, `title`, `type`, `temporal`, `subtemporal`, `main`, `when_tag`, `about`).
- **`GET /api/mafatih/items/:id`**: Validates that `:id` is an integer present in the dataset (`2`–`701`) and returns only the modal detail fields (`id`, `arabic_text`, `guide`, `fadila`, `after_ziyarah`). Returns HTTP `400` for non-numeric IDs and HTTP `404` for unknown IDs.

Both endpoints set `Cache-Control` and strong `ETag` headers and support conditional `If-None-Match` (`304 Not Modified`) requests.

> **Note on hosting:** This application relies on the Cloudflare Worker API (`/api/mafatih/*`). Standalone static hosting without the Cloudflare Worker is out of scope unless a separate static fallback is added. (Inline `#mafatih-data` embeds remain supported.)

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
