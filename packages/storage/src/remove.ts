import { DeleteObjectsCommand, type S3Client } from '@aws-sdk/client-s3';
import { getStorageClient } from './client.js';

/** Most keys S3 accepts in one delete request. */
const DELETE_BATCH_SIZE = 1000;

export interface RemoveFilesResult {
  deleted: number;
  /** One entry per file that could not be deleted. */
  errors: Array<{ path: string; message: string }>;
}

/** Delete files from a bucket. Failures are returned, not thrown. */
export async function removeFiles(
  bucket: string,
  paths: string[],
  client: Pick<S3Client, 'send'> = getStorageClient(),
): Promise<RemoveFilesResult> {
  const result: RemoveFilesResult = { deleted: 0, errors: [] };

  for (let i = 0; i < paths.length; i += DELETE_BATCH_SIZE) {
    const batch = paths.slice(i, i + DELETE_BATCH_SIZE);
    try {
      const { Errors = [] } = await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      result.deleted += batch.length - Errors.length;
      for (const e of Errors) {
        result.errors.push({ path: e.Key ?? '', message: e.Message ?? e.Code ?? 'unknown' });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push(...batch.map((path) => ({ path, message })));
    }
  }

  return result;
}
