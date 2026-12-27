// Bucket name constants
export { Buckets } from "./buckets.js";
export type { Bucket } from "./buckets.js";

// Operations
export { uploadFile } from "./upload.js";
export { downloadFile } from "./download.js";
export { removeFiles, type RemoveFilesResult } from "./remove.js";
export { getPublicUrl, isOwnStorageUrl, parseStorageUrl, signStorageUrl } from "./url.js";

// Driver selection (STORAGE_DRIVER=local runs without Neon Object Storage)
export { storageDriver, localStorageDir, localFilePath } from "./local.js";

// TTL cleanup (DPDP compliance)
export { cleanupBucketByAge, type CleanupBucketResult } from "./cleanup.js";
