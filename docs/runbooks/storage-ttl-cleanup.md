# Storage TTL Cleanup Runbook

Nightly cron that enforces a retention window on Neon storage buckets holding customer-supplied personal data. Required for DPDP Act §8(7) compliance — personal data must be deleted once the processing purpose has been fulfilled.

---

## What it does

A BullMQ repeating job (`STORAGE_CLEANUP` queue, registered in `apps/worker/src/index.ts`) runs once per day. Each invocation calls `cleanupBucketByAge` from `@autmn/storage` for every bucket in the configured list, deleting any object last written longer ago than the bucket's retention window.

| Bucket | Retention | Why it's swept |
|---|---|---|
| `raw-images` | 30 days | Unaltered customer-supplied product photos. |
| `voice-notes` | 30 days | Transcription-input voice recordings. |
| `refund-reasons` | 30 days | Voice-note refund explanations. |

Buckets **NOT** swept by this job:

- `processed-images`, `cutouts`, `videos` — derived outputs the customer paid for. Future "Make a change" or re-deliver flows may re-use them.
- `brand-assets` — curated business content (logos, brand books). Not derivable from anything else.

If a future flow needs a different retention window for one of these, add an entry to `STORAGE_TTL_BUCKETS` in `apps/worker/src/index.ts`.

---

## Schedule

- **Cron**: `30 21 * * *` (21:30 UTC = 03:00 IST). Low-traffic window in our primary market.
- **Concurrency**: 1. We never want two sweeps in flight against the same bucket.
- **Retries**: BullMQ `attempts: 1`. The next scheduled run is effectively the retry — re-running inside the same window risks half-processing what the prior run was still mid-sweep on.
- **Lock duration**: 30 minutes. A very large bucket could plausibly take this long if storage is slow; if the worker would exceed this, BullMQ kills the job.

---

## Observability

Every run emits structured pino-compatible JSON events:

| Event | When | Fields |
|---|---|---|
| `storage_cleanup_scheduled` | Worker startup, after `upsertJobScheduler` | `cron`, `buckets: [{ bucket, maxAgeDays }]` |
| `=== STORAGE TTL CLEANUP START ===` | Each job entry | `bucketCount`, `buckets` |
| `storage_cleanup_complete` | Per bucket | `bucket`, `scanned`, `deleted`, `errors`, `skippedNoTimestamp`, `durationMs` |
| `storage_cleanup_delete_failed` | Per bucket with rejected deletes | `bucket`, `count`, `firstPath`, `error` |
| `storage_cleanup_bucket_failed` | If a whole bucket's sweep throws | `bucket`, `error` |
| `=== STORAGE TTL CLEANUP DONE ===` | After all buckets | `totalScanned`, `totalDeleted`, `totalErrors`, `perBucket: [CleanupBucketResult]` |
| `storage_cleanup_schedule_failed` | Scheduler `upsertJobScheduler` threw at boot | `error` |

When `SENTRY_DSN` is set, `storage_cleanup_bucket_failed` events also surface in Sentry via `captureException` (see `apps/worker/src/index.ts:storage_cleanup_scheduler`).

---

## Running it manually (incident response)

You'd want to run an out-of-band sweep when:
- An auditor asks for proof of DPDP retention.
- A user requests their data be deleted ahead of the 30-day window.
- The scheduled run was missed (worker crash / extended outage).

### Option A: enqueue an immediate job from the API

```bash
# From any machine with REDIS_URL set:
node -e "
const { getStorageCleanupQueue } = require('@autmn/queue');
const q = getStorageCleanupQueue();
q.add('storage-ttl-manual', {
  buckets: [
    { bucket: 'raw-images',     maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
    { bucket: 'voice-notes',    maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
    { bucket: 'refund-reasons', maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
  ],
}).then(() => console.log('queued'));
"
```

### Option B: per-bucket from a tsx script

```ts
import { cleanupBucketByAge } from '@autmn/storage';

const result = await cleanupBucketByAge(
  'raw-images',
  30 * 24 * 60 * 60 * 1000,
);
console.log(result);
```

### Option C: emergency wipe for a single user (right-to-be-forgotten)

The TTL job is age-based, not user-based. Files are stored under the phone number, so delete that prefix in each bucket with any S3 client pointed at Neon:

```bash
for b in raw-images voice-notes refund-reasons; do
  aws s3 rm --recursive "s3://$b/919XXXXXXXXX/" --endpoint-url "$AWS_ENDPOINT_URL_S3"
done
```

---

## Validating a run worked

In the Bull Board (`/admin/queues`) or the worker logs, look for a `storage_cleanup_complete` event per bucket with:
- `errors` = 0 (per-batch deletes all succeeded)
- `skippedNoTimestamp` low or 0 (storage always reports a timestamp)
- `deleted` > 0 if the bucket had >30-day content

A clean run with `deleted` = 0 across all three buckets is normal once steady-state is reached (anything customer-supplied today gets deleted ~30 days later).

---

## Adding a new bucket to the sweep

Edit `apps/worker/src/index.ts`:

```ts
const STORAGE_TTL_BUCKETS = [
  { bucket: 'raw-images',     maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
  { bucket: 'voice-notes',    maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
  { bucket: 'refund-reasons', maxAgeMs: 30 * 24 * 60 * 60 * 1000 },
  // NEW:
  { bucket: 'your-bucket',    maxAgeMs: 14 * 24 * 60 * 60 * 1000 },
] as const;
```

Restart the worker — the schedule auto-updates via `upsertJobScheduler`.

---

## Smoke coverage

`packages/storage/src/cleanup.test.ts` covers an empty bucket, mixed ages in nested folders, files without a timestamp, rejected deletes and buckets over 1,000 files. It runs with `pnpm test`.

It does not cover the BullMQ schedule or live Neon calls. The first scheduled run after a deploy is the real integration test — watch the logs for `storage_cleanup_complete` events.
