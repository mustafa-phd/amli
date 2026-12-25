# Background Adhan Web Push Setup Guide (Cloudflare Workers + FCM + D1)

This guide explains the one-time setup required to enable background Adhan Web Push notifications (which fire even when the browser or PWA tab is closed) with second-level precision while staying within Cloudflare's Free Tier and preserving **0 Worker invocations** for all static pages and assets.

## Architecture Summary

- **Zero-Worker-invocation static assets**: `wrangler.jsonc` sets `assets.run_worker_first: ["/api/push/*"]`, so all HTML, CSS, JS, JSON, font, icon, and audio requests are served directly by Cloudflare Static Assets.
- **Precomputed D1 schedules**: Active `(city, timezone, calculation method)` buckets are precomputed 21 days ahead in UTC (exact second precision) using the app's Meeus/NOAA engine (`assets/js/astro-engine.js`).
- **Per-minute Cron with second-level precision (`* * * * *`)**: Performs a single indexed D1 query (`idx_push_schedules_due`) with zero astronomical calculations, atomically claims due rows (`pending -> sending`), groups by exact target second, sleeps via `setTimeout` (0ms CPU time), and sends ONE high-priority FCM HTTP v1 topic message per prayer/city bucket.
- **Daily replenishment & cleanup Cron (`15 2 * * *`)**: Replenishes buckets with < 14 days remaining and prunes sent/expired rows older than 3 days.
- **Strict CSP compliance**: Browser clients talk only to same-origin `/api/push/*` endpoints using standard `PushManager`. No external Firebase CDN scripts are loaded (`script-src 'self'` remains intact).
- **Graceful degradation**: When secrets or D1 are not configured (e.g. local dev, preview deployments, Playwright tests), `/api/push/config` returns `{ "configured": false, "vapidPublicKey": null }` and the app seamlessly falls back to local/Service Worker notifications with zero runtime errors.

---

## One-Time Setup Steps

### 1. Create the Cloudflare D1 Database

```bash
npx wrangler d1 create amli-push-db
```

Copy the returned `database_id` and replace `"REPLACE_WITH_D1_DATABASE_ID"` in `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "amli-push-db",
    "database_id": "<YOUR_D1_DATABASE_ID>",
    "migrations_dir": "migrations"
  }
]
```

### 2. Apply the D1 SQL Migration

```bash
npx wrangler d1 migrations apply amli-push-db --remote
```

(For local testing with Wrangler dev, also run with `--local`.)

### 3. Configure Firebase Cloud Messaging (FCM)

1. In the [Firebase Console](https://console.firebase.google.com/), create or select a project.
2. Enable **Firebase Cloud Messaging API (V1)** and **Firebase Installations API** in Google Cloud Console for that project.
3. **Web App Config**:
   - Go to **Project Settings -> General -> Your apps -> Add Web App**.
   - Note the `apiKey` (`FIREBASE_WEB_API_KEY`) and `appId` (`FIREBASE_APP_ID`).
4. **Web Push VAPID Key**:
   - Go to **Project Settings -> Cloud Messaging -> Web Push certificates -> Generate key pair**.
   - Copy the **Key pair** value (`VAPID_PUBLIC_KEY`).
5. **Service Account JSON**:
   - Go to **Project Settings -> Service accounts -> Generate new private key**.
   - Download the JSON file (contains `project_id`, `client_email`, `private_key`).

### 4. Set Cloudflare Worker Secrets

Set the 4 required secrets on your Worker:

```bash
# Paste the full Service Account JSON (single line or from file)
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON < path/to/service-account.json

# Web Push VAPID public key from Firebase Console -> Cloud Messaging
npx wrangler secret put VAPID_PUBLIC_KEY

# Firebase Web App API key & App ID (used server-side by the Worker to exchange
# standard Web Push subscriptions for FCM registration tokens)
npx wrangler secret put FIREBASE_WEB_API_KEY
npx wrangler secret put FIREBASE_APP_ID
```

### 5. Deploy

```bash
npx wrangler deploy
```

Verify configuration by visiting `https://<your-domain>/api/push/config`:
```json
{ "configured": true, "vapidPublicKey": "..." }
```

---

## Edge Cases & Free Tier Guardrails

- **Cloudflare Workers Free Tier limits**:
  - Cron runs `1,440` (per-minute) + `1` (daily replenishment) = `1,441` invocations/day (vs 100,000/day Free Tier allowance).
  - `setTimeout` waiting for exact target seconds consumes **0ms CPU time** (well within the 10ms Free Tier CPU limit), and is capped at `MAX_WAIT_MS = 58_000` ms so runs always finish within the minute boundary.
  - OAuth2 access tokens are cached in Worker memory across warm invocations (refreshed 60s before expiry), avoiding repeated RS256 signing.
- **Late Cron starts**: The per-minute query looks back `CATCHUP_GRACE_SEC = 15` seconds so a slightly delayed Cron trigger still dispatches immediately instead of dropping an Adhan. Severely stale rows (`> 180s` old) are marked expired without sending a late Adhan.
- **Duplicate delivery prevention**:
  - Server-side: `claimDueSchedules` uses atomic `UPDATE push_schedules SET status = 'sending' WHERE id = ? AND status = 'pending' RETURNING id`.
  - Client-side: `sw.js` shares `ALERT_FIRED_KEY` (`YYYY-MM-DD-<stationId>`) between foreground timers, periodic sync, and incoming Web Push events, suppressing duplicates and honoring excused-day mutes (`EXCUSED_MUTE_STATION_IDS`).
- **iOS Safari**: Background Web Push requires iOS 16.4+ with the PWA added to the Home Screen (the app already displays Arabic A2HS instructions in Settings).
