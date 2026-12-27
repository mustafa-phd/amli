-- Cloudflare D1 forward-only migration: one-time cleanup of pre-PR#763 legacy non-Clock
-- deeds_slot_% schedule rows so the daily Cron prune query can use idx_push_schedules_fire_at
-- exclusively without a full table scan.
-- Apply once per environment:
--   npx wrangler d1 migrations apply amli-push-db --remote

DELETE FROM push_schedules
WHERE station_id LIKE 'deeds_slot_%'
  AND NOT (
    json_valid(station_name)
    AND json_type(station_name) = 'array'
    AND EXISTS (
      SELECT 1
      FROM json_each(station_name)
      WHERE json_type(value) = 'object'
        AND CAST(json_extract(value, '$.id') AS INTEGER) IN (304, 449, 450, 451, 452, 453, 454, 455, 456, 457, 458, 459, 460, 503)
        AND json_extract(value, '$.id') + 0 = CAST(json_extract(value, '$.id') AS INTEGER)
    )
  );
