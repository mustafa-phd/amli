-- Cloudflare D1 forward-only migration: idempotent per-subscriber bucket membership.
-- Stores keyed HMAC-SHA256 hashes of device tokens (never raw fcmToken values) so
-- replayed unsubscribe or bucket-switch proofs cannot drain shared city buckets.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

CREATE TABLE IF NOT EXISTS push_bucket_subscribers (
  bucket_id TEXT NOT NULL,
  subscriber_hash TEXT NOT NULL,
  updated_at_utc INTEGER NOT NULL,
  PRIMARY KEY (bucket_id, subscriber_hash),
  FOREIGN KEY (bucket_id) REFERENCES push_buckets(bucket_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_push_bucket_subscribers_updated_at
  ON push_bucket_subscribers (updated_at_utc);
