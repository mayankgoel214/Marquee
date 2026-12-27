import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Buckets, PRIVATE_BUCKETS } from "./buckets.js";
import { getStorageClient, storageEndpoint } from "./client.js";
import { localPublicBase, localPublicUrl, storageDriver } from "./local.js";

const KNOWN_BUCKETS = new Set<string>(Object.values(Buckets));

/**
 * The full URL of an object. Computed locally, no network request. It opens
 * for anyone only if the bucket is public; see PRIVATE_BUCKETS.
 */
export function getPublicUrl(bucket: string, path: string): string {
  if (storageDriver() === "local") {
    return localPublicUrl(bucket, path);
  }
  const key = path.split("/").map(encodeURIComponent).join("/");
  return `${storageEndpoint()}/${bucket}/${key}`;
}

/**
 * True when a URL points at our own storage. The worker uses this to decide
 * whether an output URL needs re-uploading (fal.ai temp URLs, data URLs) or
 * is already durably ours.
 */
export function isOwnStorageUrl(url: string): boolean {
  const base = storageDriver() === "local" ? localPublicBase() : storageEndpoint();
  return url.startsWith(`${base}/`);
}

/**
 * Split one of our Neon storage URLs into { bucket, path }.
 *
 * Returns null for anything else, including buckets we do not own: URLs come
 * from database columns, and a tampered one must not steer a delete.
 */
export function parseStorageUrl(url: string): { bucket: string; path: string } | null {
  if (storageDriver() === "local" || !isOwnStorageUrl(url)) return null;
  const rest = url.slice(storageEndpoint().length + 1).split(/[?#]/)[0]!;
  const slash = rest.indexOf("/");
  if (slash === -1) return null;
  const bucket = rest.slice(0, slash);
  if (!KNOWN_BUCKETS.has(bucket)) return null;
  try {
    const path = decodeURIComponent(rest.slice(slash + 1));
    return path ? { bucket, path } : null;
  } catch {
    return null;
  }
}

/**
 * A link that opens a private file until it expires. Public files and URLs
 * that are not ours come back unchanged.
 */
export async function signStorageUrl(url: string, expiresInSeconds: number): Promise<string> {
  const parsed = parseStorageUrl(url);
  if (!parsed || !PRIVATE_BUCKETS.has(parsed.bucket)) return url;
  return getSignedUrl(
    getStorageClient(),
    new GetObjectCommand({ Bucket: parsed.bucket, Key: parsed.path }),
    { expiresIn: expiresInSeconds },
  );
}
