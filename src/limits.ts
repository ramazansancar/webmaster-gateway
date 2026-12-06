export const MAX_BING_URL_BATCH = 500;
export const MAX_BING_CONTENT_BYTES = 10 * 1024 * 1024;
export const MAX_INDEXNOW_URL_BATCH = 10_000;
export const DEFAULT_JSON_BYTES = 4 * 1024 * 1024;
// Base64, JSON framing, URLs and optional markup for a 10 MiB decoded submission.
export const CONTENT_JSON_BYTES = 16 * 1024 * 1024;

export function inputByteLimit(provider: string, operation: string) {
  return provider === "bing" && operation === "submit_content" ? CONTENT_JSON_BYTES : DEFAULT_JSON_BYTES;
}

export const limits = {
  maxUrlsPerBatch: MAX_BING_URL_BATCH,
  siteQuota: "/v1/bing/{account}/submission_quota",
  maxContentBytes: MAX_BING_CONTENT_BYTES,
  contentQuota: "/v1/bing/{account}/content_quota",
  indexNowMaxUrlsPerBatch: MAX_INDEXNOW_URL_BATCH,
} as const;
