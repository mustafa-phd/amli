/**
 * Thin backward-compatibility barrel re-exporting all public symbols from
 * `./core.js` (lean hot-path runtime) and `./precompute.js` (schedule precomputation).
 *
 * Production Worker entry (`worker/index.js`) imports `./core.js` directly and
 * dynamically imports `./precompute.js` only when a bucket needs schedule rows.
 */
export {
  DAILY_REPLENISH_CRON,
  PRECOMPUTE_HORIZON_DAYS,
  PUSH_STATIONS,
  DAILY_PUSH_STATION_COUNT,
  MAX_WAIT_MS,
  MAX_STALE_SEC,
  SENDING_LEASE_SEC,
  STALE_BUCKET_RETENTION_SEC,
  MAX_SUBREQUESTS_PER_INVOCATION,
  MAX_DUE_ROWS_PER_RUN,
  D1_MULTI_INSERT_ROWS,
  REPLENISH_BUCKET_LIMIT,
  D1_REPLENISH_BATCH_STMTS,
  REPLENISH_MAX_BUCKET_DAYS_PER_RUN,
  REPLENISH_MAX_ROWS_PER_RUN,
  defaultFetch,
  createSubrequestBudget,
  parseServiceAccount,
  signBucketProof,
  verifyBucketProof,
  signGoogleServiceAccountJwt,
  getFcmAccessToken,
  resetFcmTokenCache,
  registerWebPushForFcmToken,
  isValidFcmTopic,
  mutateFcmTopicMembership,
  updateFcmTopicSubscriptions,
  buildFcmTopicMessageBody,
  quantizeCoord,
  normalizeBucketInput,
  computeBucketId,
  buildTopicName,
  resolveSubscribedTopics,
  formatLocalTimeArabic,
  normalizePreOffsetsList,
  parsePreOffsetsJson,
  computeIncrementalStartDayOffset,
  hasUpcomingHijriOccasionInHorizon,
  buildPushNotificationPayload,
  buildBucketScheduleStatements,
  isD1SchemaError,
  ensureD1Schema,
  withD1SchemaRecovery,
  executeD1Batches,
  persistBucketSchedules,
  claimDueSchedules,
  dispatchDueSchedules,
  replenishAndCleanupSchedules
} from "./core.js";

export {
  TIMED_DEEDS_CATALOG,
  TIMED_DEEDS_INDEX,
  selectCandidateTimedDeeds,
  serializeDeedSlotChunks,
  precomputeBucketSchedules
} from "./precompute.js";
