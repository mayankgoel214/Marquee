import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getStorageClient } from "./client.js";
import { getPublicUrl } from "./url.js";
import { localUpload, storageDriver } from "./local.js";

/**
 * Upload a file buffer to storage.
 *
 * Uploading to an existing path overwrites it, so re-processing the same
 * order is safe. Network errors are retried by the client.
 *
 * @param bucket      Target bucket name
 * @param path        Storage path within the bucket (e.g. "orders/abc/input.jpg")
 * @param buffer      File contents as a Node Buffer
 * @param contentType MIME type (e.g. "image/jpeg", "audio/ogg; codecs=opus")
 * @returns           The file's URL. Files in a private bucket need
 *                    signStorageUrl() before anyone can open it.
 */
export async function uploadFile(
  bucket: string,
  path: string,
  buffer: Buffer,
  contentType: string
): Promise<string> {
  if (storageDriver() === "local") {
    return localUpload(bucket, path, buffer);
  }

  // Video files can be 5-20 MB — give them a longer timeout than images.
  const timeoutMs = contentType.startsWith("video/") ? 120_000 : 30_000;

  try {
    await getStorageClient().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: path,
        Body: buffer,
        ContentType: contentType,
      }),
      { abortSignal: AbortSignal.timeout(timeoutMs) },
    );
  } catch (err) {
    throw new Error(
      `Storage upload failed [bucket=${bucket} path=${path}]: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }

  return getPublicUrl(bucket, path);
}
