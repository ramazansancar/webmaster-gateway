import { z } from "zod";
import { day, GatewayError, idSegment, jsonBody, operation, requireInProperty, upstreamJson, upstreamShape, webUrl, writeStatus } from "../../core.js";
import type { Fetcher, Provider, ReportInfo } from "../../core.js";
import type { Env } from "../../config.js";

const base = "https://api.webmaster.yandex.net/v4/user";
const read = { method: "GET", permission: "webmaster:hostinfo" } as const;
const write = { method: "POST", permission: "webmaster:verify + verified site", write: true } as const;
const hostId = idSegment.regex(/^https?:[^/:]+:\d{1,5}$/);
const site = { hostId };
const taskId = z.uuid();
const dates = { dateFrom: day.optional(), dateTo: day.optional() };
const queryFields = {
  ...dates,
  queryIndicator: z.enum(["TOTAL_SHOWS", "TOTAL_CLICKS", "AVG_SHOW_POSITION", "AVG_CLICK_POSITION"]).optional(),
  deviceTypeIndicator: z.enum(["ALL", "DESKTOP", "MOBILE_AND_TABLET", "MOBILE", "TABLET"]).optional(),
};
const queryParams = (item: { dateFrom?: string; dateTo?: string; queryIndicator?: string; deviceTypeIndicator?: string }) => {
  if (item.dateFrom && item.dateTo && item.dateFrom > item.dateTo) throw new GatewayError(400, "invalid_period", "The end date must follow the start date.");
  return { date_from: item.dateFrom, date_to: item.dateTo,
    query_indicator: item.queryIndicator, device_type_indicator: item.deviceTypeIndicator };
};
const recrawlQuota = z.object({ daily_quota: z.int().nonnegative(), quota_remainder: z.int().nonnegative() });

function report(source: string, input: { dateFrom?: string; dateTo?: string }, data: unknown): ReportInfo {
  const shape = z.object({ date_from: day.optional(), date_to: day.optional(), queries: z.array(z.unknown()).optional(),
    indicators: z.record(z.string(), z.array(z.object({ date: z.string() }).passthrough())).optional() }).safeParse(data);
  const reply = shape.success ? shape.data : undefined;
  const series = Object.values(reply?.indicators ?? {}).flat();
  const days = series.map(item => item.date.slice(0, 10)).filter(value => day.safeParse(value).success).sort();
  const startDate = reply?.date_from ?? days[0] ?? input.dateFrom;
  const endDate = reply?.date_to ?? days.at(-1) ?? input.dateTo;
  const noRows = (reply?.queries && !reply.queries.length) || (reply?.indicators && !series.length);
  const offsets = new Set(series.map(item => /(?:Z|[+-]\d{2}:?\d{2})$/.exec(item.date)?.[0] ?? null));
  return { source, dateRange: startDate && endDate ? { startDate, endDate } : null,
    timeZone: offsets.size === 1 ? [...offsets][0] ?? null : null,
    missingDataReason: noRows ? "no_rows_returned" : (input.dateFrom && startDate && startDate > input.dateFrom) ||
      (input.dateTo && endDate && endDate < input.dateTo) ? "provider_returned_shorter_period" : null };
}

export function yandex(env: Env, fetcher: Fetcher): Provider {
  const token = env.YANDEX_ACCESS_TOKEN;
  const valid = token && /^[!-~]+$/.test(token);
  const configuredUser = env.YANDEX_USER_ID;
  const validUser = !configuredUser || /^[1-9]\d{0,18}$/.test(configuredUser);
  const pendingRecrawl = new Map<string, Promise<unknown>>();
  async function send(path: string, queries: Record<string, string | number | undefined> = {}, method = "GET", payload?: unknown) {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(queries)) if (value !== undefined) url.searchParams.set(key, String(value));
    const params = payload === undefined ? {} : jsonBody(payload);
    return upstreamJson(fetcher, url, { ...params, method, headers: {
      ...params.headers, Accept: "application/json", Authorization: "OAuth " + token,
    } }, "yandex", method !== "GET");
  }

  let user = configuredUser;
  let pendingUser: Promise<string> | undefined;
  const userId = () => {
    if (user) return Promise.resolve(user);
    pendingUser ??= (async () => {
      const data = upstreamShape(z.object({ user_id: z.union([z.int().positive(), z.string().regex(/^[1-9]\d{0,18}$/)]) }),
        await send(""), "yandex");
      user = String(data.user_id);
      return user;
    })().finally(() => { pendingUser = undefined; });
    return pendingUser;
  };
  const userPath = async () => "/" + await userId() + "/hosts";
  const path = async (id: string) => await userPath() + "/" + encodeURIComponent(id);
  const readHost = (suffix: string, summary: string, fresh?: true) =>
    operation(z.strictObject(site), { ...read, summary, fresh }, async ({ hostId }) => ({ propertyId: hostId, data: await send(await path(hostId) + suffix) }));
  const dateRead = async (id: string, suffix: string, input: { dateFrom?: string; dateTo?: string }, extra = {}) => {
    const data = await send(await path(id) + suffix, { ...queryParams(input), ...extra });
    return { propertyId: id, data, report: report(suffix, input, data) };
  };
  const inHost = async (id: string, url: string) => {
    const info = upstreamShape(z.object({ ascii_host_url: webUrl }), await send(await path(id)), "yandex");
    requireInProperty(info.ascii_host_url, url);
  };
  const operations = {
    sites: operation(z.strictObject({}), { ...read, summary: "List Yandex Webmaster properties" }, async () => {
      const data = upstreamShape(z.object({ hosts: z.array(z.object({ host_id: idSegment }).passthrough()) }), await send(await userPath()), "yandex");
      return { data: data.hosts.map(host => ({ ...host, propertyId: host.host_id })) };
    }),
    site: readHost("", "Get Yandex property"),
    summary: readHost("/summary", "Get Yandex site health and index counts"),
    diagnostics: readHost("/diagnostics", "Read Yandex diagnostic issues"),
    queries: operation(z.strictObject({ ...site, ...queryFields, orderBy: z.enum(["TOTAL_SHOWS", "TOTAL_CLICKS"]).default("TOTAL_SHOWS"),
      offset: z.int().min(0).max(2999).default(0), limit: z.int().min(1).max(500).default(500),
    }), { ...read, summary: "Read popular Yandex search queries" }, input => {
      if (input.offset + input.limit > 3000) throw new GatewayError(400, "invalid_input", "Popular-query range is limited to the top 3000.");
      return dateRead(input.hostId, "/search-queries/popular", input, { order_by: input.orderBy, offset: input.offset, limit: input.limit });
    }),
    query_history: operation(z.strictObject({ ...site, ...queryFields, queryId: idSegment.optional() }),
      { ...read, summary: "Read Yandex query metric history" }, input =>
        dateRead(input.hostId, "/search-queries/" + (input.queryId ? encodeURIComponent(input.queryId) : "all") + "/history", input)),
    index_history: operation(z.strictObject({ ...site, ...dates }), { ...read, summary: "Read history of Yandex crawler indexing HTTP outcomes" },
      input => dateRead(input.hostId, "/indexing/history", input)),
    sitemaps: operation(z.strictObject({ ...site, from: idSegment.optional(), parentId: idSegment.optional(), limit: z.int().min(1).max(100).optional() }),
      { ...read, summary: "List sitemaps discovered by Yandex" }, async input => ({
        propertyId: input.hostId, data: await send(await path(input.hostId) + "/sitemaps", { from: input.from, parent_id: input.parentId, limit: input.limit }),
      })),
    submitted_sitemaps: readHost("/user-added-sitemaps", "List user-submitted sitemaps"),
    sitemap: operation(z.strictObject({ ...site, sitemapId: idSegment, userAdded: z.boolean().default(false) }),
      { ...read, summary: "Read a sitemap entry" }, async input => ({
        propertyId: input.hostId, data: await send(await path(input.hostId) + (input.userAdded ? "/user-added-sitemaps/" : "/sitemaps/") + encodeURIComponent(input.sitemapId)),
      })),
    submit_sitemap: operation(z.strictObject({ ...site, url: webUrl }), { ...write, summary: "Register a Yandex sitemap" }, async input => {
      await inHost(input.hostId, input.url);
      return { propertyId: input.hostId, data: await send(await path(input.hostId) + "/user-added-sitemaps", {}, "POST", { url: input.url }) };
    }),
    remove_sitemap: operation(z.strictObject({ ...site, sitemapId: idSegment }),
      { ...write, method: "DELETE", destructive: true, summary: "Remove a user-registered Yandex sitemap" }, async input => ({
        propertyId: input.hostId, data: await send(await path(input.hostId) + "/user-added-sitemaps/" + encodeURIComponent(input.sitemapId), {}, "DELETE"),
      })),
    recrawl_quota: readHost("/recrawl/quota", "Read the remaining daily Yandex recrawl quota", true),
    recrawl_tasks: operation(z.strictObject({ ...site, offset: z.int().min(0).optional(), limit: z.int().min(1).max(100).optional() }),
      { ...read, summary: "List Yandex recrawl tasks", fresh: true }, async input => ({
        propertyId: input.hostId, data: await send(await path(input.hostId) + "/recrawl/queue", { offset: input.offset, limit: input.limit }),
      })),
    recrawl_status: operation(z.strictObject({ ...site, taskId }), { ...read, fresh: true, summary: "Read Yandex recrawl task status" },
      async input => {
        const data = await send(await path(input.hostId) + "/recrawl/queue/" + input.taskId);
        const { state } = upstreamShape(z.object({ state: z.string() }), data, "yandex");
        return { propertyId: input.hostId, data, lifecycle: { status: state === "DONE" ? "crawled"
          : state === "IN_PROGRESS" ? writeStatus.recrawl : state === "FAILED" ? "crawl_failed" : null } };
      }),
    recrawl: operation(z.strictObject({ ...site, url: webUrl }), { ...write, summary: "Request Yandex to recrawl a URL" }, async input => {
      const work = (pendingRecrawl.get(input.hostId) ?? Promise.resolve()).catch(() => {}).then(async () => {
        await inHost(input.hostId, input.url);
        const root = await path(input.hostId);
        const available = upstreamShape(recrawlQuota, await send(root + "/recrawl/quota"), "yandex");
        if (!available.quota_remainder) throw new GatewayError(429, "yandex_quota", "Yandex reports no recrawl quota remaining.");
        return upstreamShape(z.object({ task_id: taskId, quota_remainder: z.int().nonnegative() }),
          await send(root + "/recrawl/queue", {}, "POST", { url: input.url }), "yandex");
      });
      pendingRecrawl.set(input.hostId, work);
      try {
        return { propertyId: input.hostId, data: await work, lifecycle: { status: writeStatus.recrawl } };
      } finally {
        if (pendingRecrawl.get(input.hostId) === work) pendingRecrawl.delete(input.hostId);
      }
    }),
  };
  return { id: "yandex", source: "Yandex Webmaster API v4", access: "Yandex OAuth application and verified site rights",
    state: valid && validUser ? "configured" : token || !validUser ? "invalid_configuration" : "unconfigured", operations };
}
