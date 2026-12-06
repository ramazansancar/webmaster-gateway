import { z } from "zod";
import { GatewayError, httpFailure, operation, requireInProperty, retryAfter, transact, upstreamShape, webUrl, writeStatus } from "../../core.js";
import type { Fetcher, Provider, Quota } from "../../core.js";
import type { Env } from "../../config.js";

const base = "https://apis.naver.com/searchadvisor/crawl-request/";
const partner = "Approved Search Advisor alliance access token and verified site";
const urls = z.array(webUrl).min(1).max(1000);
const type = z.enum(["update", "delete"]);
const limitBytes = 2_000_000;
const resultSchema = z.object({
  totalDeleteCount: z.int().nonnegative(), totalUpdateCount: z.int().nonnegative(),
  requestDeleteCount: z.int().nonnegative(), requestUpdateCount: z.int().nonnegative(),
});
const responseSchema = z.object({ errorCode: z.union([z.int(), z.string().regex(/^\d+$/)]).transform(Number), result: z.unknown() });

export function naver(env: Env, fetcher: Fetcher, quota: Quota): Provider {
  const token = env.NAVER_ACCESS_TOKEN;
  const property = env.NAVER_SITE_URL;
  const dailyLimit = env.NAVER_DAILY_QUOTA ? Number(env.NAVER_DAILY_QUOTA) : undefined;
  const valid = token && /^[!-~]+$/.test(token) && webUrl.safeParse(property).success &&
    (dailyLimit === undefined || (Number.isSafeInteger(dailyLimit) && dailyLimit > 0));
  const send = async (path: "verify" | "submit", items: string[], action: z.infer<typeof type>) => {
    if (!property || !token) throw new GatewayError(503, "provider_unavailable", "Naver partner configuration is unavailable.");
    if (new Set(items.map(value => new URL(value).href)).size !== items.length) throw new GatewayError(400, "invalid_input", "Duplicate URLs are not accepted.");
    for (const url of items) requireInProperty(property, url);
    const body = JSON.stringify({ urls: items.map(url => ({ url, type: action })) });
    if (Buffer.byteLength(body) > limitBytes) throw new GatewayError(413, "naver_body_limit", "Naver request body limit is 2 MB.");
    if (path === "submit" && dailyLimit !== undefined) quota.take([{ key: "naver:" + token, limit: dailyLimit, periodMs: 86400000, cost: items.length }]);

    const { response, data } = await transact(fetcher, base + path + ".json", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" }, body,
    }, "naver");
    const parsed = responseSchema.safeParse(data);
    if (response.status === 402 || (parsed.success && parsed.data.errorCode === 1005)) {
      throw new GatewayError(429, "naver_quota", "Naver's daily partner quota is exhausted.", retryAfter(response.headers.get("Retry-After")));
    }
    if (!response.ok) throw httpFailure(response.status, "naver");
    if (!parsed.success) throw new GatewayError(502, "naver_invalid_response", "Unexpected Naver response.");
    if (parsed.data.errorCode !== 0) throw new GatewayError(422, "naver_rejected", "Naver rejected the crawl request.", undefined, parsed.data.errorCode);
    if (path === "verify") return { propertyId: property, data: { syntaxVerified: true, result: parsed.data.result } };
    const result = upstreamShape(resultSchema, parsed.data.result, "naver");
    const acceptedCount = action === "update" ? result.totalUpdateCount : result.totalDeleteCount;
    return { propertyId: property, data: result,
      lifecycle: { status: acceptedCount > 0 ? writeStatus.notified : null, providerAcceptedCount: acceptedCount } };
  };
  const options = { method: "POST", permission: partner } as const;
  return { id: "naver", source: "Naver Search Advisor Crawl Request API", access: partner,
    state: valid ? "configured" : token || property ? "invalid_configuration" : "account_access_required",
    operations: {
      verify: operation(z.strictObject({ urls, type: type.default("update") }),
        { ...options, fresh: true, summary: "Validate Naver crawl payload syntax" }, input => send("verify", input.urls, input.type)),
      update: operation(z.strictObject({ urls }), { ...options, write: true, summary: "Submit Naver updates" },
        input => send("submit", input.urls, "update")),
      delete: operation(z.strictObject({ urls }), { ...options, method: "DELETE", write: true, destructive: true, summary: "Submit Naver deletions" },
        input => send("submit", input.urls, "delete")),
    } };
}
