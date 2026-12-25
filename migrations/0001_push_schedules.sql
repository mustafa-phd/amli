-- Cloudflare D1 migration: Background Web Push Adhan schedules & active city/method buckets.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

CREATE TABLE IF NOT EXISTS push_buckets (
  bucket_id TEXT PRIMARY KEY,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  timezone TEXT NOT NULL,
  city_label TEXT NOT NULL DEFAULT '',
  calc_settings_json TEXT NOT NULL,
  pre_offsets_json TEXT NOT NULL DEFAULT '[]',
  subscriber_count INTEGER NOT NULL DEFAULT 1,
  schedule_through_utc TEXT,
  created_at_utc INTEGER NOT NULL,
  updated_at_utc INTEGER NOT NULL,
  last_active_utc INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS push_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  station_id TEXT NOT NULL,
  station_name TEXT NOT NULL,
  is_pre_alert INTEGER NOT NULL DEFAULT 0,
  pre_alert_minutes INTEGER NOT NULL DEFAULT 0,
  formatted_time TEXT NOT NULL,
  tag TEXT NOT NULL,
  fire_at_utc INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  claimed_at_utc INTEGER,
  sent_at_utc INTEGER,
  error_message TEXT,
  UNIQUE(topic, tag),
  FOREIGN KEY (bucket_id) REFERENCES push_buckets(bucket_id) ON DELETE CASCADE
);

-- Primary hot-path index for per-minute Cron lookup (zero-row read when no event is due).
CREATE INDEX IF NOT EXISTS idx_push_schedules_due
  ON push_schedules (status, fire_at_utc);

-- Supports efficient cleanup of expired/sent rows and range scans.
CREATE INDEX IF NOT EXISTS idx_push_schedules_fire_at
  ON push_schedules (fire_at_utc);

-- Supports per-bucket replenishment checks and cascading deletes.
CREATE INDEX IF NOT EXISTS idx_push_schedules_bucket
  ON push_schedules (bucket_id, fire_at_utc);
