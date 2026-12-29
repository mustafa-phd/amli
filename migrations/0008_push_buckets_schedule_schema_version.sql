-- Cloudflare D1 forward-only migration: add schedule_schema_version to push_buckets
-- so subscribe freshness checks use a single primary-key lookup instead of correlated push_schedules subqueries.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

ALTER TABLE push_buckets ADD COLUMN schedule_schema_version INTEGER NOT NULL DEFAULT 0;
