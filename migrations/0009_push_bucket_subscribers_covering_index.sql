-- Cloudflare D1 forward-only migration: covering indexes on push_bucket_subscribers.
-- Eliminates table B-tree lookups during daily stale-subscriber aggregation and EXISTS zero-floor checks.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

DROP INDEX IF EXISTS idx_push_bucket_subscribers_updated_at;

CREATE INDEX IF NOT EXISTS idx_push_bucket_subscribers_updated_at
  ON push_bucket_subscribers (updated_at_utc, bucket_id);

CREATE INDEX IF NOT EXISTS idx_push_bucket_subscribers_bucket_updated_at
  ON push_bucket_subscribers (bucket_id, updated_at_utc);
