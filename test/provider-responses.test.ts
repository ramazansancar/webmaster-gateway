// Simulated provider responses: for every provider, fast-check generates replies of any shape
// (valid-looking JSON, other JSON, broken text, empty bodies) with a range of HTTP statuses, and
// the gateway must turn each one into data or a typed GatewayError. A plain TypeError, a crash or
// a configured credential in the output is a failure. A failure prints the smallest reply sequence.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as fc from "fast-check";
import { readConfig } from "../src/config.js";
import { GatewayError } from "../src/core.js";
import { createService } from "../src/runtime.js";
import type { Env } from "../src/config.js";
import type { Fetcher } from "../src/core.js";
import type { PublicFetch } from "../src/public-web.js";

const secret = "TOKENSECRET4f1c";
const site = "https://example.com/";
const page = site + "a";
const env: Env = {
  CACHE_TTL_SECONDS: "0", ALLOW_WRITES: "true",
  GOOGLE_ACCESS_TOKEN: "google-" + secret,
  ENABLE_GOOGLE_INDEXING: "true", GOOGLE_INDEXING_ACCESS_TOKEN: "indexing-" + secret,
  BING_API_KEY: "bing-" + secret,
  YANDEX_ACCESS_TOKEN: "yandex-" + secret,
  INDEXNOW_HOST: "example.com", INDEXNOW_KEY: "indexnowkey" + secret.toLowerCase(),
  NAVER_ACCESS_TOKEN: "naver-" + secret, NAVER_SITE_URL: site,
  SEZNAM_SITE_URL: site, SEZNAM_API_KEY: "seznam-" + secret,
  BAIDU_SITE: site, BAIDU_TOKEN: "baidu-" + secret,
};

type Reply = { status: number; body: string; json: boolean };

// Values that appear in real provider payloads, so generated objects often look half right.
const field = fc.constantFrom(
  "d", "rows", "keys", "clicks", "impressions", "ctr", "position", "siteEntry", "siteUrl", "permissionLevel",
  "error", "message", "code", "status", "user_id", "hosts", "host_id", "quota_remainder", "task_id", "state",
  "isIndexed", "url", "release", "success", "remain", "not_same_site", "not_valid", "inspectionResult",
  "indexStatusResult", "coverageState", "lastCrawlTime", "latestUpdate", "Query", "Date", "Impressions",
  "ErrorCode", "Message", "documents", "data", "items", "count", "result",
);
const leaf = fc.oneof(
  fc.string({ maxLength: 30 }), fc.integer(), fc.double({ noNaN: false }), fc.boolean(), fc.constant(null),
  fc.constantFrom("2026-12-01", "/Date(1767225600000)/", "/Date(-11644473600000)/", "INDEXED", "DONE", "https://example.com/a"),
);
const shaped: fc.Arbitrary<unknown> = fc.letrec(tie => ({
  node: fc.oneof({ depthSize: "small" }, leaf, fc.array(tie("node"), { maxLength: 4 }),
    fc.dictionary(field, tie("node"), { maxKeys: 6 })),
})).node;
const body = fc.oneof(
  shaped.map(value => JSON.stringify(value)),
  fc.jsonValue({ maxDepth: 3 }).map(value => JSON.stringify(value)),
  fc.string({ maxLength: 120 }),
  fc.constantFrom("", "{", "[1,", "null", "<html>error</html>", "{\"d\":null}", "{\"error\":{\"message\":\"Bearer abc\"}}"),
);
const status = fc.constantFrom(200, 200, 200, 200, 201, 202, 204, 400, 401, 402, 403, 404, 409, 413, 422, 429, 500, 502, 503);
const reply: fc.Arbitrary<Reply> = fc.record({ status, body, json: fc.boolean() });
const replies = fc.array(reply, { minLength: 1, maxLength: 4 });

/** Serves the generated replies in order and repeats the last one. Retry-After 0 keeps read retries instant. */
function fetcherFor(sequence: Reply[]): Fetcher {
  let index = 0;
  return async () => {
    const { status: code, body: text, json } = sequence[Math.min(index++, sequence.length - 1)]!;
    return new Response(code === 204 ? null : text, {
      status: code, headers: { "Content-Type": json ? "application/json" : "text/plain", "Retry-After": "0" },
    });
  };
}

/** Public website replies for the SEO checks, IndexNow key file and Indexing eligibility reads. */
function publicFetchFor(sequence: Reply[]): PublicFetch {
  let index = 0;
  return async url => {
    const { status: code, body: text, json } = sequence[Math.min(index++, sequence.length - 1)]!;
    const type = json ? "application/xml" : "text/html; charset=utf-8";
    return { url, status: code, headers: new Headers({ "Content-Type": type }), bytes: Buffer.from(text) };
  };
}

async function settles(provider: string, operation: string, input: unknown, sequence: Reply[]) {
  const service = createService(readConfig(env), fetcherFor(sequence), publicFetchFor(sequence));
  try {
    const result = await service.run(provider, "default", operation, input);
    assert.ok("data" in result, provider + "." + operation + " returned no data field");
    assert.ok(!JSON.stringify(result).includes(secret), provider + "." + operation + " leaked a credential");
  } catch (error) {
    if (!(error instanceof GatewayError)) {
      const name = error instanceof Error ? error.constructor.name + ": " + error.message : String(error);
      assert.fail(provider + "." + operation + " threw " + name);
    }
    assert.match(error.code, /^[a-z][a-z0-9_]*$/);
    assert.ok(error.status >= 400 && error.status < 600, "status " + error.status);
    assert.ok(!JSON.stringify({ message: error.message, upstream: error.upstreamMessage }).includes(secret), "error leaked a credential");
  }
}

const cases: Record<string, [string, unknown][]> = {
  google: [
    ["sites", {}],
    ["site", { siteUrl: "sc-domain:example.com" }],
    ["analytics", { siteUrl: "sc-domain:example.com", days: 7, dimensions: ["query", "date"], format: "md" }],
    ["compare", { siteUrl: site, days: 7, dimensions: ["page"] }],
    ["sitemaps", { siteUrl: site }],
    ["inspect", { siteUrl: site, inspectionUrl: page }],
  ],
  google_indexing: [
    ["metadata", { siteUrl: site, url: page }],
    ["notify", { siteUrl: site, url: page, eligibility: "JobPosting" }],
  ],
  bing: [
    ["sites", {}],
    ["queries", { siteUrl: site }],
    ["url_info", { siteUrl: site, url: page, dateFormat: "iso" }],
    ["sitemaps", { siteUrl: site, dateFormat: "iso" }],
    ["submission_quota", { siteUrl: site }],
    ["submit_url", { siteUrl: site, url: page }],
  ],
  yandex: [
    ["sites", {}],
    ["summary", { hostId: "https:example.com:443" }],
    ["recrawl_quota", { hostId: "https:example.com:443" }],
    ["recrawl", { hostId: "https:example.com:443", url: page }],
  ],
  indexnow: [
    ["verify_key", {}],
    ["notify", { urls: [page] }],
  ],
  naver: [
    ["verify", { urls: [page], type: "update" }],
    ["update", { urls: [page] }],
  ],
  seznam: [
    ["database_info", {}],
    ["site", {}],
    ["document", { url: page }],
    ["index_history", {}],
    ["recrawl", { url: page }],
  ],
  baidu: [
    ["submit_urls", { urls: [page] }],
    ["quota", {}],
  ],
  seo: [
    ["url_check", { url: page }],
    ["robots", { url: site }],
    ["sitemap", { url: site + "sitemap.xml" }],
  ],
};

for (const [provider, operations] of Object.entries(cases)) {
  test(provider + ": any simulated provider response becomes data or a typed error", async () => {
    for (const [operation, input] of operations) {
      await fc.assert(fc.asyncProperty(replies, sequence => settles(provider, operation, input, sequence)), { numRuns: 100 });
    }
  });
}
