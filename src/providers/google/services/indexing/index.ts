import { readFileSync } from "node:fs";
import { z } from "zod";
import { GatewayError, operation, requireInProperty, upstreamJson, upstreamShape, webUrl, writeStatus } from "../../../../core.js";
import type { Fetcher, Provider, Quota } from "../../../../core.js";
import type { Env } from "../../../../config.js";
import type { PublicFetch } from "../../../../public-web.js";
import { credentials, propertyField } from "../../credentials.js";
import { hasGeneralNoindex, indexingEligibility } from "../../../seo/index.js";

const INDEXING = "https://indexing.googleapis.com/v3/urlNotifications";
const indexScope = "https://www.googleapis.com/auth/indexing";
const minute = 60_000;
const day = 86_400_000;

function pacificMidnight(now = Date.now()) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles", dateStyle: "short" }).format(now);
  let earliest = now;
  let latest = now + 26 * 3600000;
  const f = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles", dateStyle: "short" });
  while (latest - earliest > 1000) {
    const mid = Math.floor((earliest + latest) / 2);
    if (f.format(mid) === date) earliest = mid; else latest = mid;
  }
  return latest;
}

export function googleIndexing(env: Env, fetcher: Fetcher, publicFetch: PublicFetch, quota: Quota): Provider {
  const enabled = env.ENABLE_GOOGLE_INDEXING === "true";
  const { auth, state } = credentials(enabled ? env : {}, fetcher, indexScope, true);
  const dailyLimit = Number(env.GOOGLE_INDEXING_DAILY_LIMIT ?? 200);
  const validLimit = Number.isSafeInteger(dailyLimit) && dailyLimit > 0;
  const siteUrl = propertyField(env.GOOGLE_SITE_URL);
  const eligibility = z.enum(["JobPosting", "BroadcastEvent"]);
  const base = { siteUrl, url: webUrl };
  async function send(url: URL | string, body?: object) {
    if (!auth) throw new GatewayError(503, "provider_unavailable", "Google Indexing credentials are unavailable.");
    const headers = { Authorization: "Bearer " + await auth.token(), "Content-Type": "application/json" };
    const project = "indexing:" + (auth.project ?? auth.identity);
    const rules = [{ key: project + ":minute", limit: 380, periodMs: minute },
      body ? { key: project + ":publish", limit: dailyLimit, periodMs: day, expires: pacificMidnight() }
        : { key: project + ":metadata", limit: 180, periodMs: minute }];
    return upstreamJson(fetcher, url, { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body) },
      "google_indexing", Boolean(body), () => quota.take(rules));
  }
  const write = { method: "POST", write: true, permission: indexScope + " and verified site ownership" } as const;
  const publish = async (url: string, type: "URL_UPDATED" | "URL_DELETED") => {
    const data = await send(INDEXING + ":publish", { url, type });
    upstreamShape(z.object({ urlNotificationMetadata: z.object({ url: webUrl.optional() }) }), data, "google_indexing");
    return data;
  };
  const operations = {
    metadata: operation(z.strictObject(base), { method: "GET", fresh: true, permission: indexScope, summary: "Read Google Indexing API notification history" },
      async ({ siteUrl: site, url }) => {
        requireInProperty(site, url);
        const endpoint = new URL(INDEXING + "/metadata");
        endpoint.searchParams.set("url", url);
        return { propertyId: site, data: await send(endpoint) };
      }),
    notify: operation(z.strictObject({ ...base, eligibility }), { ...write, summary: "Notify Google about an eligible updated page" }, async input => {
      requireInProperty(input.siteUrl, input.url);
      const page = await publicFetch(input.url, { redirects: 0 });
      if (page.status !== 200 || !page.headers.get("content-type")?.toLowerCase().includes("text/html") ||
          !indexingEligibility(page.bytes.toString("utf8")).includes(input.eligibility)) {
        throw new GatewayError(422, "ineligible_indexing_page", "Page does not expose the requested supported Google Indexing JSON-LD.");
      }
      return { propertyId: input.siteUrl, data: await publish(input.url, "URL_UPDATED"), lifecycle: { status: writeStatus.notified } };
    }),
    remove: operation(z.strictObject({ ...base, eligibility }), {
      ...write, method: "DELETE", destructive: true, summary: "Notify Google about deletion of a previously eligible page",
    }, async input => {
      requireInProperty(input.siteUrl, input.url);
      const file = env.GOOGLE_INDEXING_ELIGIBLE_FILE;
      let manifest: Record<string, z.output<typeof eligibility>>;
      try {
        manifest = z.record(webUrl, eligibility).parse(JSON.parse(readFileSync(file ?? "", "utf8").replace(/^\uFEFF/, "")));
      } catch { throw new GatewayError(403, "eligibility_manifest_required", "Configure the manifest of previously eligible URLs."); }
      if (!Object.hasOwn(manifest, input.url) || manifest[input.url] !== input.eligibility) {
        throw new GatewayError(422, "ineligible_indexing_page", "URL has no matching recorded eligibility.");
      }
      const page = await publicFetch(input.url, { redirects: 0 });
      const indexBlocked = page.headers.get("content-type")?.toLowerCase().includes("text/html") && hasGeneralNoindex(page.bytes.toString("utf8"));
      if (![404, 410].includes(page.status) && !(page.status === 200 && indexBlocked)) {
        throw new GatewayError(422, "indexed_page_still_available", "Deletion requires 404, 410 or a noindex directive on the URL.");
      }
      return { propertyId: input.siteUrl, data: await publish(input.url, "URL_DELETED"), lifecycle: { status: writeStatus.notified } };
    }),
  };
  return { id: "google_indexing", source: "Google Indexing API",
    access: "Explicit opt-in, site owner, approved quota and eligible structured data",
    state: !enabled ? "disabled" : !validLimit ? "invalid_configuration" : state, operations };
}
