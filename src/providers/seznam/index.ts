import { z } from "zod";
import { day, GatewayError, operation, requireInProperty, upstreamJsonResponse, upstreamShape, webUrl, writeStatus } from "../../core.js";
import type { Env } from "../../config.js";
import type { Fetcher, Provider, Quota } from "../../core.js";

const base = "https://reporter.seznam.cz/wm-api";
const readPermission = "Seznam verified property's API key";
const writePermission = "Seznam API key with property write rights";
const read = { method: "GET", permission: readPermission } as const;
const bucket = z.object({ count: z.int().nonnegative().optional(), urls: z.array(z.string()).max(1000).optional() }).passthrough();
const documents = z.record(z.string(), bucket);
const historyRow = z.object({ date: day, counts: z.record(z.string(), z.int().nonnegative().nullable()).optional() }).passthrough();
const historySchema = z.array(historyRow);
const databaseInfo = z.object({ release: z.string() });
const dayMs = 86400000;

export function seznam(env: Env, fetcher: Fetcher, quota: Quota): Provider {
  const key = env.SEZNAM_API_KEY;
  const site = env.SEZNAM_SITE_URL;
  const valid = key && /^[!-~]{1,512}$/.test(key) && webUrl.safeParse(site).success && !new URL(site!).search;
  const supplied = Boolean(key || site);
  const scope = "seznam:" + (site ?? "public");
  const daily = Number(env.SEZNAM_REINDEX_DAILY_LIMIT ?? 500);
  const validLimit = Number.isSafeInteger(daily) && daily >= 1 && daily <= 500;
  const prop = site ?? "";

  async function send(path: string, query: Record<string, string | undefined> = {}, write = false) {
    const target = new URL(base + path);
    if (path !== "/database-info") {
      if (!key) throw new GatewayError(503, "provider_unavailable", "Provide a Seznam property API key.");
      target.searchParams.set("key", key);
    }
    for (const [name, value] of Object.entries(query)) if (value !== undefined) target.searchParams.set(name, value);
    const rules = [
      { key: scope + ":second", limit: 5, periodMs: 1000 },
      { key: scope + ":minute", limit: 100, periodMs: 60000 },
    ];
    if (write) rules.push({ key: scope + ":reindex", limit: daily, periodMs: dayMs });
    return upstreamJsonResponse(fetcher, target, { method: write ? "POST" : "GET", headers: { Accept: "application/json" } },
      "seznam", write, () => quota.take(rules));
  }

  function report(source: string, upstreamStatus: number, data?: z.output<typeof historySchema> | null, from?: string, to?: string) {
    const actual = (data ?? []).map(row => row.date).sort();
    const startDate = actual[0] ?? from;
    const endDate = actual.at(-1) ?? to;
    return {
      source, upstreamStatus, timeZone: null, dateRange: startDate && endDate ? { startDate, endDate } : null,
      missingDataReason: data === undefined ? undefined : data === null ? "provider_data_not_available" : !data.length ? "no_rows_returned"
        : (from && startDate && from < startDate) || (to && endDate && to > endDate) ? "provider_returned_shorter_period" : null,
    };
  }

  return {
    id: "seznam", source: "Seznam Webmaster API", access: "Public database release, verified property key for site data",
    state: valid && validLimit ? "configured" : supplied || !validLimit ? "invalid_configuration" : "unconfigured",
    operations: {
      database_info: operation(z.strictObject({}), {
        method: "GET", permission: "Public Seznam database information", publicRead: true, verifiesConnection: false,
        summary: "Read the Seznam Webmaster database release",
      }, async () => {
        const { data, status } = await send("/database-info");
        return { data: upstreamShape(databaseInfo, data, "seznam"), report: report("/database-info", status) };
      }),
      site: operation(z.strictObject({}), { ...read, summary: "Read Seznam Webmaster site overview" }, async () => {
        const { data, status } = await send("/web");
        if (data === null) return { data, propertyId: prop, report: report("/web", status, null) };
        const siteData = upstreamShape(z.object({ documents: documents.optional(), history: historySchema.optional() }).passthrough(), data, "seznam");
        return { data: siteData, propertyId: prop, report: report("/web", status, siteData.history ?? []) };
      }),
      documents: operation(z.strictObject({}), { ...read, summary: "Read Seznam crawl, index, redirect and error counts with URL samples" }, async () => {
        const { data, status } = await send("/web/documents");
        return {
          data: data === null ? null : upstreamShape(documents, data, "seznam"), propertyId: prop,
          report: report("/web/documents", status, data === null ? null : undefined),
        };
      }),
      document: operation(z.strictObject({ url: webUrl }), { ...read, summary: "Read Seznam's recorded crawl and index state for one URL" }, async ({ url }) => {
        requireInProperty(prop, url);
        let response;
        try {
          response = await send("/web/document", { url });
        } catch (error) {
          // Seznam documents 404 on /web/document as "web page not found": the URL has no record in its database.
          if (!(error instanceof GatewayError) || error.upstreamStatus !== 404) throw error;
          return { data: null, propertyId: prop, report: { ...report("/web/document", 404), missingDataReason: "document_not_found" },
            lifecycle: { crawledAt: null, indexed: false } };
        }
        const { data: result, status } = response;
        if (result === null) return { data: null, propertyId: prop, report: report("/web/document", status, null) };
        const data = upstreamShape(z.object({
          url: webUrl.optional(), isIndexed: z.boolean().optional(), isError: z.boolean().optional(),
          downloadTimestamp: z.int().nonnegative().optional(), indexTimestamp: z.int().nonnegative().optional(),
        }).passthrough(), result, "seznam");
        const crawled = data.downloadTimestamp && data.downloadTimestamp < 1e10 ? new Date(data.downloadTimestamp * 1000).toISOString() : null;
        return { data, propertyId: prop, report: report("/web/document", status),
          lifecycle: { crawledAt: crawled, indexed: data.isIndexed ?? null } };
      }),
      index_history: operation(z.strictObject({ dateFrom: day.optional(), dateTo: day.optional() }),
        { ...read, summary: "Read Seznam daily crawler and index metrics" }, async ({ dateFrom, dateTo }) => {
          if (dateFrom && dateTo && dateFrom > dateTo) {
            throw new GatewayError(400, "invalid_period", "The end date must follow the start date.");
          }
          const { data, status } = await send("/web/documents-history", { date_from: dateFrom, date_to: dateTo });
          const history = data === null ? null : upstreamShape(historySchema, data, "seznam");
          return { data: history, propertyId: prop, report: report("/web/documents-history", status, history, dateFrom, dateTo) };
        }),
      recrawl: operation(z.strictObject({ url: webUrl }),
        { method: "POST", permission: writePermission, write: true, summary: "Request Seznam to recrawl one verified URL" }, async ({ url }) => {
          requireInProperty(prop, url);
          const { data } = await send("/web/document/reindex", { url }, true);
          return { data, propertyId: prop, lifecycle: { status: writeStatus.recrawl } };
        }),
    },
  };
}
