import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getStorageClient } from "./client.js";
import { localDownload, storageDriver } from "./local.js";

const DOWNLOAD_TIMEOUT_MS = 30_000;

/**
 * Download a file from storage and return its contents as a Buffer.
 *
 * @param bucket  Source bucket name
 * @param path    Storage path within the bucket
 * @returns       File contents as a Node Buffer
 */
export async function downloadFile(bucket: string, path: string): Promise<Buffer> {
  if (storageDriver() === "local") {
    return localDownload(bucket, path);
  }

  try {
    const { Body } = await getStorageClient().send(
      new GetObjectCommand({ Bucket: bucket, Key: path }),
      { abortSignal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) },
    );
    if (!Body) throw new Error("no data returned");
    return Buffer.from(await Body.transformToByteArray());
  } catch (err) {
    throw new Error(
      `Storage download failed [bucket=${bucket} path=${path}]: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
}
