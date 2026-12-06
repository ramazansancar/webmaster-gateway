import { timingSafeEqual } from "node:crypto";
import { MAX_INDEXNOW_URL_BATCH } from "../../limits.js";
import { z } from "zod";
import { GatewayError, operation, retryAfter, transact, webUrl, writeStatus } from "../../core.js";
import type { Fetcher, Provider } from "../../core.js";
import type { Env } from "../../config.js";
import type { PublicFetch } from "../../public-web.js";

const keyPattern = /^[A-Za-z0-9-]{8,128}$/;
const hostname = z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);

export function indexnow(env: Env, fetcher: Fetcher, publicFetch: PublicFetch): Provider {
  const key = env.INDEXNOW_KEY;
  const host = env.INDEXNOW_HOST;
  const location = env.INDEXNOW_KEY_LOCATION;
  const custom = location && webUrl.safeParse(location).success ? new URL(location) : undefined;
  const valid = key && keyPattern.test(key) && hostname.safeParse(host).success &&
    (!location || (custom && custom.host === host && !custom.search));
  const permission = "same-host UTF-8 IndexNow key file";
  const check = async () => {
    if (!key || !host) throw new GatewayError(503, "provider_unavailable", "IndexNow key and host are required.");
    const response = await publicFetch(custom?.href ?? "https://" + host + "/" + key + ".txt", { maxBytes: 512, redirects: 0, sameOrigin: true });
    const actual = Buffer.from(response.bytes.toString("utf8").trim());
    const expected = Buffer.from(key);
    if (response.status !== 200 || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new GatewayError(422, "indexnow_key_invalid", "IndexNow key file could not be verified.");
    }
    return { verified: true, host };
  };
  return {
    id: "indexnow", source: "IndexNow shared protocol", access: permission,
    state: valid ? "configured" : key || host || location ? "invalid_configuration" : "unconfigured",
    operations: {
      verify_key: operation(z.strictObject({}), { method: "GET", permission, fresh: true, summary: "Verify configured IndexNow key file" },
        async () => ({ propertyId: host, data: await check() })),
      notify: operation(z.strictObject({ urls: z.array(webUrl).min(1).max(MAX_INDEXNOW_URL_BATCH) }),
        { method: "POST", permission, write: true, summary: "Notify the IndexNow sharing network about changed URLs" }, async ({ urls }) => {
          const directory = custom?.pathname.slice(0, custom.pathname.lastIndexOf("/") + 1) ?? "/";
          const normalized = urls.map(value => new URL(value));
          if (new Set(normalized.map(item => item.href)).size !== urls.length) throw new GatewayError(400, "invalid_input", "Duplicate URLs are not accepted.");
          if (normalized.some(url => url.host !== host || !url.pathname.startsWith(directory))) {
            throw new GatewayError(422, "indexnow_url_scope", "Every URL must match the host and key-file directory.");
          }
          await check();
          const { response } = await transact(fetcher, "https://api.indexnow.org/indexnow", {
            method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({ host, key, keyLocation: custom?.href, urlList: urls }),
          }, "indexnow");
          const status = response.status;
          if (status === 200 || status === 202) return {
            propertyId: host, data: { statusCode: status, urlCount: urls.length },
            lifecycle: { status: status === 200 ? writeStatus.notified : writeStatus.pending },
          };
          const messages: Record<number, [string, string]> = {
            400: ["indexnow_bad_request", "IndexNow rejected the request format."],
            403: ["indexnow_key_rejected", "IndexNow rejected the key file."],
            422: ["indexnow_url_scope", "IndexNow rejected the host, key or URL scope."],
            429: ["indexnow_throttled", "IndexNow throttled the request."],
          };
          const info = messages[status];
          if (info) throw new GatewayError(status, ...info, retryAfter(response.headers.get("Retry-After")));
          throw new GatewayError(502, "indexnow_upstream", "IndexNow returned an unexpected response.");
        }),
    },
  };
}
