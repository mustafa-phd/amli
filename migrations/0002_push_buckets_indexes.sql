-- Cloudflare D1 forward-only migration: secondary partial indexes on push_buckets.
-- Eliminates full-table scans during daily inactive bucket pruning and active bucket replenishment.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

CREATE INDEX IF NOT EXISTS idx_push_buckets_inactive
  ON push_buckets (last_active_utc)
  WHERE subscriber_count <= 0;

CREATE INDEX IF NOT EXISTS idx_push_buckets_active_due
  ON push_buckets (COALESCE(schedule_through_utc, ''))
  WHERE subscriber_count > 0;
