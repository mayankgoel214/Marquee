export const Buckets = {
  RAW_IMAGES: "raw-images",
  PROCESSED_IMAGES: "processed-images",
  VOICE_NOTES: "voice-notes",
  CUTOUTS: "cutouts",
  VIDEOS: "videos",
  BRAND_ASSETS: "brand-assets",
  REFUND_REASONS: "refund-reasons",
} as const;

export type Bucket = (typeof Buckets)[keyof typeof Buckets];

/**
 * Buckets that need a signed link to read. Must match the access level each
 * bucket was created with: Neon does not allow changing it afterwards.
 */
export const PRIVATE_BUCKETS: ReadonlySet<string> = new Set<Bucket>([
  Buckets.VOICE_NOTES,
  Buckets.BRAND_ASSETS,
  Buckets.REFUND_REASONS,
]);
