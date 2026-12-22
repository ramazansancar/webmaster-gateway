import { z } from "zod";
import { GatewayError, jsonBody, operation, requireInProperty, safeUpstreamMessage, upstreamJson, upstreamShape, webUrl } from "../../../../core.js";
import type { Fetcher, Provider, Quota } from "../../../../core.js";
import type { Env } from "../../../../config.js";
import { analytics, analyticsFields, compare, comparisonFields, exportAnalytics, exportDimensions, fixedGroupingFields, range, render, requireGrouping } from "./analytics.js";
import { credentials, property, propertyField } from "../../credentials.js";

const SC = "https://www.googleapis.com/webmasters/v3/sites";
const INSPECTION = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const readScope = "https://www.googleapis.com/auth/webmasters.readonly";
const writeScope = "https://www.googleapis.com/auth/webmasters";
const minute = 60_000;
const day = 86_400_000;
// Google's 400 body names the invalid field and value (google.rpc.BadRequest). Other statuses keep the gateway message only.
const describeRejection = (status: number, data: unknown) => status === 400 && data && typeof data === "object" && "error" in data &&
  data.error && typeof data.error === "object" && "message" in data.error ? safeUpstreamMessage(data.error.message) : undefined;
export function google(env: Env, fetcher: Fetcher, quota: Quota): Provider {
  const canWrite = env.GOOGLE_WRITE_SCOPE === "true";
  const { auth, state } = credentials(env, fetcher, canWrite ? writeScope : readScope);
  const siteUrl = propertyField(env.GOOGLE_SITE_URL);
  const send = async (url: string | URL, init: RequestInit = {}, kind = "other", site = "", write = false) => {
    if (!auth) throw new GatewayError(503, "provider_unavailable", "Google credentials are unavailable.");
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + await auth.token());
    const project = auth.project ?? auth.identity;
    const prefix = "google:" + kind + ":";
    const rules = kind === "analytics" ? [
      { key: prefix + "property:" + site, limit: 1200, periodMs: minute },
      { key: prefix + "user:" + auth.identity, limit: 1200, periodMs: minute },
      { key: prefix + "project:" + project, limit: 40000, periodMs: minute },
      { key: prefix + "project_day:" + project, limit: 30_000_000, periodMs: day },
    ] : kind === "inspection" ? [
      { key: prefix + "property:" + site, limit: 600, periodMs: minute },
      { key: prefix + "property_day:" + site, limit: 2000, periodMs: day },
      { key: prefix + "project:" + project, limit: 15000, periodMs: minute },
      { key: prefix + "project_day:" + project, limit: 10_000_000, periodMs: day },
    ] : [
      { key: prefix + "user_second:" + auth.identity, limit: 20, periodMs: 1000 },
      { key: prefix + "user_minute:" + auth.identity, limit: 200, periodMs: minute },
      { key: prefix + "project_day:" + project, limit: 100_000_000, periodMs: day },
    ];
    return upstreamJson(fetcher, url, { ...init, headers }, "google", write, () => quota.take(rules), describeRejection);
  };
  const sitePath = (site: string) => SC + "/" + encodeURIComponent(site);
  const fetchPage = (site: string) => (body: Record<string, unknown>) => send(sitePath(site) + "/searchAnalytics/query", { method: "POST", ...jsonBody(body) }, "analytics", site);
  const read = { method: "GET", permission: readScope } as const;
  const query = { method: "POST", permission: readScope } as const;
  const write = { method: "POST", permission: writeScope, write: true, accountEnabled: canWrite } as const;
  const runAnalytics = async (input: z.output<z.ZodObject<typeof analyticsFields>> & { siteUrl: string }) => {
    const period = range(input);
    const result = await analytics(input, period, input.siteUrl, fetchPage(input.siteUrl));
    return { propertyId: input.siteUrl, data: render(result, input.format), report: {
      source: "searchAnalytics.query", dateRange: period, timeZone: result.timeZone, missingDataReason: result.missingDataReason,
    } };
  };
  const dimensions = [["queries", "query"], ["pages", "page"], ["countries", "country"], ["devices", "device"], ["timeseries", "date"]] as const;
  const views = Object.fromEntries(dimensions.map(([name, dimension]) => [name,
    operation(z.strictObject({ siteUrl, ...fixedGroupingFields }), { ...query, summary: "Query Search Analytics grouped by " + dimension },
      input => {
        requireGrouping(name, input.dimensions, [dimension]);
        return runAnalytics({ ...input, dimensions: [dimension] });
      })]));
  const sitemapLocation = z.strictObject({ siteUrl, sitemapUrl: webUrl });
  const sitemapReport = { source: "sitemaps", dateRange: null, timeZone: null,
    missingDataReason: "google_sitemap_indexed_field_deprecated" };

  const operations = {
    sites: operation(z.strictObject({}), { ...read, summary: "List Search Console properties" }, async () => {
      const response = upstreamShape(z.object({ siteEntry: z.array(z.object({ siteUrl: property, permissionLevel: z.string() })).optional() }),
        await send(SC), "google");
      return { data: (response.siteEntry ?? []).map(item => ({ propertyId: item.siteUrl, ...item })) };
    }),
    site: operation(z.strictObject({ siteUrl }), { ...read, summary: "Get a Search Console property" }, async input =>
      ({ propertyId: input.siteUrl, data: await send(sitePath(input.siteUrl)) })),
    ...views,
    analytics: operation(z.strictObject({ siteUrl, ...analyticsFields }), { ...query, summary: "Query paginated Search Analytics" }, runAnalytics),
    url_analytics: operation(z.strictObject({ siteUrl, url: webUrl, ...analyticsFields }), { ...query, summary: "Query Search Analytics for an exact page URL" }, input => {
      requireInProperty(input.siteUrl, input.url);
      return runAnalytics({ ...input, filter: [...(input.filter ?? []), "page:equals:" + input.url] });
    }),
    summary: operation(z.strictObject({ siteUrl, ...fixedGroupingFields }), { ...query, summary: "Read property totals, time series and top Search Analytics rows" }, async input => {
      requireGrouping("summary", input.dimensions, null);
      const period = range(input);
      const page = fetchPage(input.siteUrl);
      const daily = await analytics({ ...input, dimensions: ["date"], startRow: 0, limit: undefined }, period, input.siteUrl, page);
      const breakdowns: Record<string, unknown> = {};
      for (const [name, dimension] of dimensions) {
        if (dimension === "date" || (dimension === "query" && input.scope === "generativeAi")) continue;
        const result = await analytics({ ...input, dimensions: [dimension], limit: input.limit ?? 10 }, period, input.siteUrl, page);
        breakdowns[name] = { data: render(result, input.format), totals: result.totals, reason: result.missingDataReason };
      }
      return { propertyId: input.siteUrl,
        data: { totals: daily.totals, timeseries: render(daily, input.format), ...breakdowns },
        report: { source: "searchAnalytics.query", dateRange: period, timeZone: daily.timeZone, missingDataReason: daily.missingDataReason } };
    }),
    compare: operation(z.strictObject({ siteUrl, ...analyticsFields, ...comparisonFields }), { ...query, summary: "Compare Search Analytics periods" }, async input => {
      const period = range(input);
      const result = await compare(input, period, input.siteUrl, fetchPage(input.siteUrl));
      return { propertyId: input.siteUrl, data: render(result, input.format), report: {
        source: "searchAnalytics.query", dateRange: period, timeZone: result.timeZone,
        missingDataReason: result.truncated ? "gateway_pagination_limit" : "compare_uses_rows_available_in_each_period",
        comparisonRange: result.previous.period,
      } };
    }),
    export: operation(z.strictObject({ siteUrl, ...fixedGroupingFields, exportDimensions }), { ...query, summary: "Export multi-section Search Analytics report" }, async input => {
      requireGrouping("export", input.dimensions, null);
      const period = range(input);
      return { propertyId: input.siteUrl, data: await exportAnalytics({ ...input, dimensions: [] }, period, input.siteUrl, fetchPage(input.siteUrl)),
        report: { source: "searchAnalytics.query", dateRange: period, timeZone: "America/Los_Angeles", missingDataReason: "see_report_sections" } };
    }),
    sitemaps: operation(z.strictObject({ siteUrl, sitemapIndex: webUrl.optional() }), { ...read, summary: "List property sitemaps" }, async input => {
      const url = new URL(sitePath(input.siteUrl) + "/sitemaps");
      if (input.sitemapIndex) {
        requireInProperty(input.siteUrl, input.sitemapIndex);
        url.searchParams.set("sitemapIndex", input.sitemapIndex);
      }
      return { propertyId: input.siteUrl, data: await send(url), report: sitemapReport };
    }),
    sitemap: operation(sitemapLocation, { ...read, summary: "Get a sitemap entry" }, async input => {
      requireInProperty(input.siteUrl, input.sitemapUrl);
      return { propertyId: input.siteUrl, data: await send(sitePath(input.siteUrl) + "/sitemaps/" + encodeURIComponent(input.sitemapUrl)),
        report: sitemapReport };
    }),
    submit_sitemap: operation(sitemapLocation, { ...write, summary: "Register a sitemap with Search Console" }, async input => {
      if (!canWrite) throw new GatewayError(403, "scope_required", "Enable GOOGLE_WRITE_SCOPE with credentials authorized for sitemap writes.");
      requireInProperty(input.siteUrl, input.sitemapUrl);
      return { propertyId: input.siteUrl, data: await send(sitePath(input.siteUrl) + "/sitemaps/" + encodeURIComponent(input.sitemapUrl), { method: "PUT" }, "other", "", true) };
    }),
    remove_sitemap: operation(sitemapLocation, { ...write, method: "DELETE", destructive: true, summary: "Remove a sitemap registration" }, async input => {
      if (!canWrite) throw new GatewayError(403, "scope_required", "Enable GOOGLE_WRITE_SCOPE with credentials authorized for sitemap writes.");
      requireInProperty(input.siteUrl, input.sitemapUrl);
      return { propertyId: input.siteUrl, data: await send(sitePath(input.siteUrl) + "/sitemaps/" + encodeURIComponent(input.sitemapUrl), { method: "DELETE" }, "other", "", true) };
    }),
    inspect: operation(z.strictObject({ siteUrl, inspectionUrl: webUrl, languageCode: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/).optional() }),
      { ...query, fresh: true, summary: "Get Google's recorded URL Inspection result" }, async input => {
        requireInProperty(input.siteUrl, input.inspectionUrl);
        const data = await send(INSPECTION, { method: "POST", ...jsonBody({ ...input, languageCode: input.languageCode ?? "en-US" }) }, "inspection", input.siteUrl);
        const info = upstreamShape(z.object({ inspectionResult: z.object({ indexStatusResult: z.object({
          coverageState: z.string().optional(), verdict: z.string().optional(), lastCrawlTime: z.string().optional(),
        }).optional() }) }), data, "google").inspectionResult.indexStatusResult;
        const listed = /^(?:submitted and indexed|indexed, not submitted in sitemap|indexed)$/i.test(info?.coverageState?.trim() ?? "");
        const excluded = /^(?:crawled|discovered)\s*[-–]\s*currently not indexed$|^submitted, not indexed$/i.test(info?.coverageState?.trim() ?? "");
        const crawled = info?.lastCrawlTime && Number.isFinite(Date.parse(info.lastCrawlTime)) ? info.lastCrawlTime : null;
        return { propertyId: input.siteUrl, data, lifecycle: { crawledAt: crawled, indexed: listed ? true : excluded ? false : null } };
      }),
  };
  return { id: "google", source: "Google Search Console API", access: "Google OAuth or service account with property access", state: env.GOOGLE_SITE_URL && !property.safeParse(env.GOOGLE_SITE_URL).success ? "invalid_configuration" : state, operations };
}
