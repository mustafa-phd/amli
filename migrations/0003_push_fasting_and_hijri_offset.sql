-- Cloudflare D1 forward-only migration: add fasting_type to push_schedules and hijri_offset to push_buckets.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

ALTER TABLE push_schedules ADD COLUMN fasting_type TEXT NOT NULL DEFAULT '';
ALTER TABLE push_buckets ADD COLUMN hijri_offset INTEGER NOT NULL DEFAULT 0;
