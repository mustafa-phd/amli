-- Cloudflare D1 forward-only migration: covering index on push_buckets for daily pruning.
-- Replaces unused partial index idx_push_buckets_inactive with (last_active_utc, subscriber_count)
-- so the factored daily prune query uses an index-only range scan without full-table scans.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

CREATE INDEX IF NOT EXISTS idx_push_buckets_last_active
  ON push_buckets (last_active_utc, subscriber_count);

DROP INDEX IF EXISTS idx_push_buckets_inactive;
