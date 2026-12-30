-- Cloudflare D1 forward-only migration: partial index on push_buckets for schema-version replenishment.
-- Eliminates full active-bucket scans when checking schedule_schema_version during 4-hour replenishment.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

CREATE INDEX IF NOT EXISTS idx_push_buckets_active_schema
  ON push_buckets (schedule_schema_version, COALESCE(schedule_through_utc, ''))
  WHERE subscriber_count > 0;
