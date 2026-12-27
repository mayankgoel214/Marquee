/**
 * Storage TTL cleanup — DPDP compliance.
 *
 * Lists every object in a bucket, finds those older than the supplied
 * retention window, and batch-deletes them. Returns counts for observability.
 *
 * Why this exists:
 *   - DPDP Act §8(7) requires deletion of personal data once the
 *     processing purpose has been fulfilled.
 *   - Customer-supplied photos, voice notes, and refund-reason
 *     recordings are personal data. Holding them indefinitely is a
 *     compliance liability.
 *   - Neon stores bucket lifecycle rules but does not run them, so the
 *     sweep has to live here.
 *   - Derived outputs (processed-images, cutouts) are excluded by
 *     default — they're business artefacts the user paid for, and
 *     deleting them would remove evidence of the order itself.
 *
 * Failure mode:
 *   - List failures throw — the caller (BullMQ worker) sees the error.
 *   - Delete failures are counted in `errors` but do not abort the rest
 *     of the cleanup. A partial run is better than no run.
 */

import { ListObjectsV2Command, type S3Client } from '@aws-sdk/client-s3';
import { getStorageClient } from './client.js';
import { removeFiles } from './remove.js';

export interface CleanupBucketResult {
  bucket: string;
  /** Total files examined. */
  scanned: number;
  /** Files successfully deleted. */
  deleted: number;
  /** Files we intended to delete but storage rejected. */
  errors: number;
  /** Files with no timestamp. Skipped: no proof of age, no deletion. */
  skippedNoTimestamp: number;
  /** Wall-clock duration for the entire bucket sweep. */
  durationMs: number;
}

/**
 * Delete every object in `bucket` last written more than `maxAgeMs` ago.
 *
 * @param bucket    The bucket name (e.g. 'raw-images').
 * @param maxAgeMs  Retention window in milliseconds.
 * @param client    Injected client for tests; production callers omit it.
 */
export async function cleanupBucketByAge(
  bucket: string,
  maxAgeMs: number,
  client: Pick<S3Client, 'send'> = getStorageClient(),
): Promise<CleanupBucketResult> {
  const startMs = Date.now();
  const cutoff = startMs - maxAgeMs;

  const toDelete: string[] = [];
  let scanned = 0;
  let skippedNoTimestamp = 0;
  let token: string | undefined;

  do {
    const page = await client
      .send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }))
      .catch((err: unknown) => {
        throw new Error(
          `cleanupBucketByAge list failed (bucket=${bucket}): ${err instanceof Error ? err.message : String(err)}`,
          { cause: err },
        );
      });

    for (const item of page.Contents ?? []) {
      if (!item.Key) continue;
      scanned++;
      if (!item.LastModified) skippedNoTimestamp++;
      else if (item.LastModified.getTime() < cutoff) toDelete.push(item.Key);
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);

  const { deleted, errors } = await removeFiles(bucket, toDelete, client);
  if (errors.length > 0) {
    console.warn(
      JSON.stringify({
        event: 'storage_cleanup_delete_failed',
        bucket,
        count: errors.length,
        firstPath: errors[0]!.path,
        error: errors[0]!.message,
      }),
    );
  }

  const result: CleanupBucketResult = {
    bucket,
    scanned,
    deleted,
    errors: errors.length,
    skippedNoTimestamp,
    durationMs: Date.now() - startMs,
  };

  console.info(JSON.stringify({ event: 'storage_cleanup_complete', ...result }));

  return result;
}
