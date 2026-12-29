# Background Adhan Web Push Setup Guide (Cloudflare Workers + FCM + D1)

This guide explains the one-time setup required to enable background Adhan Web Push notifications (which fire even when the browser or PWA tab is closed) with second-level precision while staying within Cloudflare's Free Tier and preserving **0 Worker invocations** for all static pages and assets.

## Architecture Summary

- **Zero-Worker-invocation static assets**: `wrangler.jsonc` sets `assets.run_worker_first: ["/api/push/*"]`, so all HTML, CSS, JS, JSON, font, icon, and audio requests are served directly by Cloudflare Static Assets.
- **Precomputed D1 schedules**: Active `(city, timezone, calculation method)` buckets are precomputed 21 days ahead in UTC (exact second precision) using the app's Meeus/NOAA engine (`assets/js/astro-engine.js`).
- **Per-minute Cron with second-level precision (`* * * * *`)**: Performs a single indexed D1 query (`idx_push_schedules_due`) with zero astronomical calculations, atomically claims due rows (`pending -> sending`), groups by exact target second, sleeps via `setTimeout` (0ms CPU time), and sends ONE high-priority FCM HTTP v1 topic message per prayer/city bucket.
- **4-hour replenishment & daily cleanup Cron (`15 2,6,10,14,18,22 * * *`)**: Replenishes buckets with < 14 days remaining across six 4-hour windows (coalesced multi-bucket D1 batches) and prunes sent/expired rows older than 3 days during the `02:15 UTC` window.
- **Strict CSP compliance**: Browser clients talk only to same-origin `/api/push/*` endpoints using standard `PushManager`. No external Firebase CDN scripts are loaded (`script-src 'self'` remains intact).
- **Graceful degradation**: When secrets or D1 are not configured (e.g. local dev, preview deployments, Playwright tests), `/api/push/config` returns `{ "configured": false, "vapidPublicKey": null }` and the app seamlessly falls back to local/Service Worker notifications with zero runtime errors.

---

## One-Time Setup Steps

The D1 database binding (`DB` -> `amli-push-db`) is declared in `wrangler.jsonc` (`d1_databases`), so Cloudflare Workers Builds (`wrangler deploy`) automatically preserves the `DB` binding on every deployment instead of wiping Dashboard-only bindings. The 4 sensitive credentials (`FIREBASE_SERVICE_ACCOUNT_JSON`, `VAPID_PUBLIC_KEY`, `FIREBASE_WEB_API_KEY`, `FIREBASE_APP_ID`) remain configured as Cloudflare Dashboard Secrets (or via Wrangler CLI).

---

### Option A: Cloudflare Dashboard (No CLI, Recommended)

#### 1. Deploy the Worker via Cloudflare Workers Builds

Ensure your latest `main` branch has deployed via Cloudflare Workers Builds so `worker/index.js` is live (not static-assets-only). Because `wrangler.jsonc` already declares `d1_databases` with `"binding": "DB"` (`amli-push-db`), Workers Builds automatically binds `DB` on every deploy. Once `worker/index.js` is deployed, Cloudflare Dashboard unlocks **Variables and Secrets** on the Worker.

#### 2. Verify the D1 Database & Run the SQL Migration

1. In the **Cloudflare Dashboard**, go to **Storage & Databases -> D1 SQL Database** and open `amli-push-db` (or create it and update `database_id` in `wrangler.jsonc` if deploying to a separate Cloudflare account).
2. Switch to the **Console** tab.
3. Copy the full contents of [`migrations/0001_push_schedules.sql`](../migrations/0001_push_schedules.sql), paste it into the D1 **Console**, and click **Execute** to create the `push_buckets` and `push_schedules` tables and indexes.

#### 3. Configure Firebase Cloud Messaging (FCM)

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

#### 4. Add the 4 Worker Secrets in Cloudflare Dashboard

Once `worker/index.js` is deployed, go to **Workers & Pages -> `amli` -> Settings -> Variables and Secrets -> Add** and add each of the following with type **Secret** (unlike `DB`, these 4 sensitive secrets are not stored in `wrangler.jsonc` and remain Dashboard Secrets):

| Secret Name | Value |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Full contents of the downloaded Firebase Service Account JSON file |
| `VAPID_PUBLIC_KEY` | Web Push VAPID public key from Firebase Console -> Cloud Messaging |
| `FIREBASE_WEB_API_KEY` | `apiKey` from Firebase Web App config |
| `FIREBASE_APP_ID` | `appId` from Firebase Web App config |

Click **Deploy** to apply the new secrets.

#### 5. Verify Configuration

Visit `https://<your-domain>/api/push/config` and confirm it returns:
```json
{ "configured": true, "vapidPublicKey": "..." }
```

---

### Option B: Wrangler CLI Setup (Optional)

If you prefer managing Cloudflare resources locally with Wrangler CLI:

#### 1. Verify or Create the D1 Database in `wrangler.jsonc`

`wrangler.jsonc` already configures the `DB` binding for `amli-push-db`. If you are deploying to a new Cloudflare account, create a D1 database and update `database_id` in `wrangler.jsonc` (avoid committing placeholders, as Workers Builds will fail on an invalid `database_id`):

```bash
npx wrangler d1 create amli-push-db
```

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

#### 2. Apply the D1 SQL Migration

```bash
npx wrangler d1 migrations apply amli-push-db --remote
```

(For local testing with Wrangler dev, also run with `--local`.)

#### 3. Set Cloudflare Worker Secrets

Complete **Step 3 (Configure Firebase Cloud Messaging)** above, then set the 4 required secrets on your Worker:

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

#### 4. Deploy & Verify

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
- **Late Cron starts**: The per-minute query looks back `MAX_STALE_SEC = 180` seconds so a delayed Cron trigger still dispatches immediately instead of dropping an Adhan. Severely stale rows (`> MAX_STALE_SEC`, i.e., `> 180s` old) are marked expired without sending a late Adhan.
- **Duplicate delivery prevention**:
  - Server-side: `claimDueSchedules` uses atomic `UPDATE push_schedules SET status = 'sending' WHERE id = ? AND status = 'pending' RETURNING id`.
  - Client-side: `sw.js` shares `ALERT_FIRED_KEY` (`YYYY-MM-DD-<stationId>`) between foreground timers, periodic sync, and incoming Web Push events, suppressing duplicates and honoring excused-day mutes (`EXCUSED_MUTE_STATION_IDS`).
- **iOS Safari**: Background Web Push requires iOS 16.4+ with the PWA added to the Home Screen (the app already displays Arabic A2HS instructions in Settings).
