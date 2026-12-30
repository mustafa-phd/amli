-- Cloudflare D1 forward-only migration: partial index on push_buckets for daily empty-bucket pruning.
-- Eliminates full push_buckets table scans during set-based buildPruneEmptyBucketsStatements cleanup.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

CREATE INDEX IF NOT EXISTS idx_push_buckets_empty_scheduled
  ON push_buckets (bucket_id)
  WHERE subscriber_count <= 0 AND schedule_through_utc IS NOT NULL;
