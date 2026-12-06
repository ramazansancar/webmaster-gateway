import { z } from "zod";
import { GatewayError, operation, requireInProperty, upstreamShape, writeStatus } from "../../core.js";
import type { Fetcher, Provider } from "../../core.js";
import type { Env } from "../../config.js";
import { BingClient } from "./client.js";
import { operations, inputSchema, usesDefaultSite, webUrl } from "./operations.js";

export type Credentials = { mode: "key"; apiKey: string } | { mode: "bearer"; accessToken: string } |
  { mode: "oauth"; clientId: string; clientSecret: string; refreshToken: string };

const performance = new Set([
  "timeseries", "queries", "pages", "query_traffic", "query_pages", "page_queries",
  "query_page_detail", "url_traffic", "url_children_traffic", "keyword", "related_keywords", "keyword_stats",
]);
const quotaSchema = z.object({ DailyQuota: z.int().nonnegative(), MonthlyQuota: z.int().nonnegative().optional() });
const quota = operations.find(op => op.name === "submission_quota")!;
const contentQuota = operations.find(op => op.name === "content_quota")!;
const wcfDate = /^\/Date\((-?\d+)(?:([+-])(\d{2})(\d{2}))?\)\/$/;
const zonedDateTime = z.iso.datetime({ offset: true });
const windowsFileTimeEpoch = Date.UTC(1601, 0, 1);

const privateMcpFields = new Set(["AuthenticationCode", "DnsVerificationCode", "DelegatedCode"]);
function omitVerificationCodes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(omitVerificationCodes);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !privateMcpFields.has(key))
    .map(([key, item]) => [key, omitVerificationCodes(item)]));
}

function bingDate(value: unknown) {
  if (typeof value !== "string") return undefined;
  const wcf = wcfDate.exec(value);
  if (wcf) {
    const localOffsetMinutes = (wcf[2] === "-" ? -1 : 1) * (Number(wcf[3] ?? 0) * 60 + Number(wcf[4] ?? 0));
    const time = Number(wcf[1]);
    const local = new Date(time + localOffsetMinutes * 60000);
    const instant = new Date(time);
    if (time <= 0 || Number.isNaN(local.getTime()) || Number.isNaN(instant.getTime())) return undefined;
    return { day: local.toISOString().slice(0, 10), instant: instant.toISOString(),
      zone: wcf[2] ? wcf[2] + wcf[3] + ":" + wcf[4] : null };
  }
  const measured = /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(measured)) return undefined;
  const zone = /(?:Z|[+-]\d{2}:\d{2})$/.exec(value)?.[0] ?? null;
  return { day: value.slice(0, 10), instant: zone ? new Date(measured).toISOString() : undefined, zone };
}

function readDate(data: unknown, field: string) {
  return data && typeof data === "object" && Object.hasOwn(data, field)
    ? bingDate((data as Record<string, unknown>)[field]) : undefined;
}

function isoTimestamp(value: unknown): unknown {
  if (typeof value !== "string" || (!value.startsWith("/Date(") && !/^\d{4}-\d{2}-\d{2}T/.test(value))) return value;
  const wcf = wcfDate.exec(value);
  const time = wcf ? Number(wcf[1]) : zonedDateTime.safeParse(value).success ? Date.parse(value) : NaN;
  const instant = new Date(time);
  // Bing can send the Windows FILETIME epoch for an unset sitemap timestamp.
  return time === windowsFileTimeEpoch || Number.isNaN(instant.getTime()) ? null : instant.toISOString();
}

function withIsoDates(data: unknown): unknown {
  const formatRow = (row: unknown) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return row;
    return Object.fromEntries(Object.entries(row).map(([key, value]) => {
      const isDate = key === "LastCrawled" || key === "Submitted" || /(?:date|time)(?:utc)?$/i.test(key);
      return [key, isDate ? isoTimestamp(value) : value];
    }));
  };
  return Array.isArray(data) ? data.map(formatRow) : formatRow(data);
}

export function bing(env: Env, fetcher: Fetcher): Provider {
  const auth = [env.BING_API_KEY, env.BING_ACCESS_TOKEN, env.BING_CLIENT_ID || env.BING_CLIENT_SECRET || env.BING_REFRESH_TOKEN].filter(Boolean);
  const credentials: Credentials | undefined = auth.length !== 1 ? undefined
    : env.BING_API_KEY ? { mode: "key", apiKey: env.BING_API_KEY }
    : env.BING_ACCESS_TOKEN ? { mode: "bearer", accessToken: env.BING_ACCESS_TOKEN }
    : env.BING_CLIENT_ID && env.BING_CLIENT_SECRET && env.BING_REFRESH_TOKEN
      ? { mode: "oauth", clientId: env.BING_CLIENT_ID, clientSecret: env.BING_CLIENT_SECRET, refreshToken: env.BING_REFRESH_TOKEN }
      : undefined;
  const defaultSite = env.BING_SITE_URL;
  const valid = credentials && Object.entries(credentials).every(([, value]) => /^[!-~]+$/.test(value)) &&
    (!defaultSite || webUrl.safeParse(defaultSite).success);
  const client = valid && credentials ? new BingClient(credentials, fetcher) : undefined;
  const submissionQueue = new Map<string, Promise<unknown>>();

  const entries = operations.map(op => [op.name, operation(inputSchema(op, defaultSite), {
    summary: op.summary, method: op.httpMethod, permission: op.write ? "Webmaster.manage" : "Webmaster.read",
    write: op.write, destructive: op.destructive, fresh: op.fresh,
    mcpData: op.name === "sites" || op.name === "site_roles" ? omitVerificationCodes : undefined,
  }, async fields => {
    if (!client) throw new GatewayError(503, "provider_unavailable", "Bing credentials are unavailable.");
    const { dateFormat, ...input }: Record<string, unknown> = fields;
    if (op.name === "url_backlinks") {
      input.link ??= input.url;
      delete input.url;
    }
    if (defaultSite && usesDefaultSite(op)) input.siteUrl ??= defaultSite;
    const site = typeof input.siteUrl === "string" ? input.siteUrl : undefined;
    if (typeof input.startDate === "string" && typeof input.endDate === "string" && input.startDate > input.endDate) {
      throw new GatewayError(400, "invalid_period", "The end date must follow the start date.");
    }
    const content = op.name === "submit_content";
    const urls = op.name === "submit_urls" ? input.urlList as string[] : op.name === "submit_url" || content ? [String(input.url)] : [];
    let data: unknown;
    if (urls.length && site) {
      for (const url of urls) requireInProperty(site, url);
      if (new Set(urls).size !== urls.length) throw new GatewayError(400, "invalid_input", "Duplicate URLs are not accepted.");
      const current = (submissionQueue.get(site) ?? Promise.resolve()).catch(() => {}).then(async () => {
        const available = upstreamShape(quotaSchema, await client.call(content ? contentQuota : quota, { siteUrl: site }), "bing");
        if (urls.length > Math.min(available.DailyQuota, available.MonthlyQuota ?? Infinity)) {
          throw new GatewayError(429, "bing_quota", "Bing reports insufficient submission quota.");
        }
        return client.call(op, input);
      });
      submissionQueue.set(site, current);
      try { data = await current; } finally {
        if (submissionQueue.get(site) === current) submissionQueue.delete(site);
      }
    } else {
      if (op.write && site && typeof input.feedUrl === "string") requireInProperty(site, input.feedUrl);
      if (op.write && site && typeof input.url === "string") requireInProperty(site, input.url);
      if (op.write && site && input.blockedUrl) requireInProperty(site, (input.blockedUrl as { Url: string }).Url);
      if (op.write && site && input.settings) requireInProperty(site, (input.settings as { Url: string }).Url);
      data = await client.call(op, input);
    }

    if (op.name === "sites" && Array.isArray(data)) {
      data = data.map(item => {
        const property = z.object({ Url: webUrl }).passthrough().safeParse(item);
        return property.success ? { ...property.data, propertyId: property.data.Url } : item;
      });
    }
    const reported = Array.isArray(data) && performance.has(op.name)
      ? data.flatMap(item => { const date = readDate(item, "Date"); return date ? [date] : []; })
      : [];
    const days = reported.map(entry => entry.day).sort();
    const zones = new Set(reported.map(entry => entry.zone));
    const crawledAt = op.name === "url_info" ? readDate(data, "LastCrawledDate")?.instant : undefined;
    const dateRange = typeof input.startDate === "string" && typeof input.endDate === "string"
      ? { startDate: input.startDate, endDate: input.endDate }
      : days.length ? { startDate: days[0]!, endDate: days.at(-1)! } : null;
    return {
      data: dateFormat === "iso" ? withIsoDates(data) : data, propertyId: site,
      lifecycle: urls.length ? { status: writeStatus.notified } : op.name === "fetch_url" ? { status: writeStatus.recrawl }
        : crawledAt ? { status: "crawled", crawledAt } : undefined,
      report: performance.has(op.name) ? {
        source: op.bingMethod, dateRange, timeZone: zones.size === 1 ? [...zones][0] ?? null : null,
        missingDataReason: Array.isArray(data) && !data.length ? "no_rows_returned" : null,
      } : undefined,
    };
  })]);

  return { id: "bing", source: "Bing Webmaster REST JSON", access: "API key or OAuth and property access",
    state: client ? "configured" : auth.length ? "invalid_configuration" : "unconfigured", operations: Object.fromEntries(entries) };
}
