-- Cloudflare D1 forward-only migration: covering index on push_schedules for subscribe freshness checks.
-- Replaces idx_push_schedules_bucket (bucket_id, fire_at_utc) with (bucket_id, fire_at_utc, station_id)
-- so daily station count, Hijri occasion EXISTS, and timed-deed EXISTS checks use index-only scans.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

CREATE INDEX IF NOT EXISTS idx_push_schedules_bucket_station
  ON push_schedules (bucket_id, fire_at_utc, station_id);

DROP INDEX IF EXISTS idx_push_schedules_bucket;
