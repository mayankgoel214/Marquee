import { S3Client } from "@aws-sdk/client-s3";

/**
 * Neon Object Storage speaks the S3 API. The variable names are the ones the
 * Neon CLI writes (`neon env pull`), so its output can be used as is.
 */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} environment variable is not set`);
  return value;
}

/** The branch's storage endpoint, without a trailing slash. */
export function storageEndpoint(): string {
  return requireEnv("AWS_ENDPOINT_URL_S3").replace(/\/+$/, "");
}

let _client: S3Client | null = null;

export function getStorageClient(): S3Client {
  if (!_client) {
    _client = new S3Client({
      endpoint: storageEndpoint(),
      region: requireEnv("AWS_REGION"),
      credentials: {
        accessKeyId: requireEnv("AWS_ACCESS_KEY_ID"),
        secretAccessKey: requireEnv("AWS_SECRET_ACCESS_KEY"),
      },
      // Neon only supports path-style addressing.
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      // Dropped sockets and 503 SlowDown are retried by the SDK with backoff.
      maxAttempts: 3,
    });
  }
  return _client;
}
