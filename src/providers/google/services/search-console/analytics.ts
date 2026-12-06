import { z } from "zod";
import { day, GatewayError, upstreamShape } from "../../../../core.js";

const dimensions = ["query", "page", "country", "device", "date", "hour", "searchAppearance", "brandedClassification"] as const;
const dimension = z.enum(dimensions);
const operator = z.enum(["equals", "notEquals", "contains", "notContains", "includingRegex", "excludingRegex"]);
const filter = z.strictObject({ dimension, operator: operator.default("equals"), expression: z.string().min(1).max(4096) });
const filterList = z.discriminatedUnion("dimension", [
  z.strictObject({ dimension: z.literal("country"), expressions: z.array(z.string().regex(/^[a-z]{3}$/i)).min(1).max(300) }),
  z.strictObject({ dimension: z.literal("device"), expressions: z.array(z.enum(["DESKTOP", "MOBILE", "TABLET"])).min(1).max(3) }),
]);
const group = z.strictObject({
  groupType: z.literal("and").default("and"), filters: z.array(filter).max(100).optional(),
  filterLists: z.array(filterList).max(2).optional(),
});
export const format = z.enum(["json", "csv", "md"]).default("json");
export const analyticsFields = {
  startDate: day.optional(), endDate: day.optional(), days: z.int().min(1).max(500).optional(),
  dimensions: z.array(dimension).max(8).default(["query"]),
  type: z.enum(["web", "image", "video", "news", "discover", "googleNews", "webMultimodal"]).default("web"),
  aggregationType: z.enum(["auto", "byPage", "byProperty", "byNewsShowcasePanel"]).default("auto"),
  dataState: z.enum(["final", "all", "hourly_all"]).default("final"),
  dimensionFilterGroups: z.array(group).max(20).optional(),
  filterGroups: z.array(group).max(20).optional(),
  filter: z.array(z.string().min(1).max(4200)).max(100).optional(),
  filterLists: z.array(filterList).max(2).optional(),
  rowLimit: z.int().min(1).max(25000).default(25000),
  startRow: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(1_000_000).optional(),
  format,
};
export const analyticsSchema = z.strictObject(analyticsFields);
export const comparisonFields = { compareStartDate: day.optional(), compareEndDate: day.optional() };
export const exportDimensions = z.array(dimension).min(1).max(8).default(["query", "page", "date", "country", "device"]);
type Analytics = z.output<typeof analyticsSchema>;
type Dimension = z.output<typeof dimension>;
type Period = { startDate: string; endDate: string };
const timeZone = "America/Los_Angeles";
const asDay = (value: Date) => value.toISOString().slice(0, 10);
const shift = (value: string, days: number) => asDay(new Date(Date.parse(value) + days * 86400000));
const todayInPacific = (now: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(now);
function invalid(message: string): never { throw new GatewayError(400, "invalid_analytics", message); }

export function range(input: Pick<Analytics, "days" | "startDate" | "endDate" | "dataState">, now = new Date()): Period {
  const today = todayInPacific(now);
  const endDate = input.endDate ?? shift(today, input.dataState === "final" ? -3 : 0);
  const startDate = input.startDate ?? shift(endDate, 1 - (input.days ?? (input.dataState === "hourly_all" ? 10 : 28)));
  const oldest = new Date(today);
  const calendarDay = oldest.getUTCDate();
  oldest.setUTCDate(1);
  oldest.setUTCMonth(oldest.getUTCMonth() - 16);
  const lastOfMonth = new Date(Date.UTC(oldest.getUTCFullYear(), oldest.getUTCMonth() + 1, 0)).getUTCDate();
  oldest.setUTCDate(Math.min(calendarDay, lastOfMonth));
  if (startDate > endDate || endDate > today || startDate < asDay(oldest)) invalid("Invalid Search Console date range.");
  if (input.dataState === "hourly_all" && startDate < shift(today, -9)) invalid("Hourly queries cover the last 10 days.");
  return { startDate, endDate };
}

function requestFilters(input: Analytics) {
  const shorthand = (input.filter ?? []).map(value => {
    const match = /^([^:]+):([^:]+):([\s\S]+)$/.exec(value);
    const parsed = filter.safeParse({ dimension: match?.[1]?.trim(), operator: match?.[2]?.trim(), expression: match?.[3] });
    if (!parsed.success) invalid("Filter shorthand must be dimension:operator:expression.");
    return parsed.data;
  });
  const groups = [...(input.dimensionFilterGroups ?? []), ...(input.filterGroups ?? [])];
  if (shorthand.length || input.filterLists?.length) {
    groups.push({ groupType: "and", filters: shorthand, filterLists: input.filterLists });
  }
  if (groups.some(item => !item.filters?.length && !item.filterLists?.length)) invalid("Each filter group requires filters or filterLists.");
  const filters = groups.flatMap(item => item.filters ?? []);
  const lists = groups.flatMap(item => item.filterLists ?? []);
  if (lists.some(item => filters.some(single => single.dimension === item.dimension))) invalid("A dimension cannot occur in both filters and filterLists.");
  if (filters.some(item => item.dimension === "brandedClassification" &&
      (item.operator !== "equals" || !["BRANDED", "NON_BRANDED"].includes(item.expression)))) invalid("Invalid branded classification filter.");
  return { groups, filters };
}

const rowSchema = z.object({
  keys: z.array(z.string()).default([]), clicks: z.number().nullable().optional(), impressions: z.number().nullable().optional(),
  ctr: z.number().nullable().optional(), position: z.number().nullable().optional(),
});
const response = z.object({
  rows: z.array(rowSchema).optional(), responseAggregationType: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
type Row = z.output<typeof rowSchema>;
const metrics = ["clicks", "impressions", "ctr", "position"] as const;
type Metrics = Record<(typeof metrics)[number], number | null>;

function totals(rows: Row[]): Metrics {
  const sum = (field: "clicks" | "impressions") => rows.length && rows.every(r => r[field] != null)
    ? rows.reduce((total, row) => total + row[field]!, 0) : null;
  const clicks = sum("clicks");
  const impressions = sum("impressions");
  return {
    clicks, impressions, ctr: clicks !== null && impressions ? clicks / impressions : null,
    position: impressions && rows.every(r => r.position != null)
      ? rows.reduce((total, row) => total + row.position! * row.impressions!, 0) / impressions : null,
  };
}

type Page = (body: Record<string, unknown>) => Promise<unknown>;
export async function analytics(input: Analytics, period: Period, site: string, page: Page) {
  const unique = new Set(input.dimensions);
  if (unique.size !== input.dimensions.length) invalid("Duplicate dimensions.");
  if (unique.has("searchAppearance") && unique.size > 1) invalid("Search appearance must be the only grouping dimension.");
  if (unique.has("hour") && input.dataState !== "hourly_all") invalid("The hour dimension requires hourly_all.");
  const { filters, groups } = requestFilters(input);
  const branded = unique.has("brandedClassification") || filters.some(item => item.dimension === "brandedClassification");
  if (branded && filters.some(item => item.dimension === "query")) invalid("Branded classification cannot be combined with a query filter.");
  if (branded && period.endDate < "2026-02-21") invalid("Branded classification starts on 2026-02-21.");
  if (branded && !site.startsWith("sc-domain:") && new URL(site).pathname !== "/") invalid("Branded classification requires a top-level property.");
  const pageGrouping = unique.has("page") || filters.some(item => item.dimension === "page");
  if (input.aggregationType === "byProperty" && (pageGrouping || ["discover", "googleNews"].includes(input.type))) invalid("Invalid byProperty aggregation.");
  if (input.aggregationType === "byNewsShowcasePanel" && (pageGrouping || !["discover", "googleNews"].includes(input.type) ||
      !filters.some(item => item.dimension === "searchAppearance" && item.operator === "equals" && item.expression === "NEWS_SHOWCASE"))) invalid("Invalid News Showcase aggregation.");

  const all: Row[] = [];
  let startRow = input.startRow;
  let truncated = false;
  let metadata: z.output<typeof response>["metadata"];
  let aggregation: string | undefined;
  for (let i = 0; i < 100; i++) {
    const rowLimit = Math.min(input.rowLimit, (input.limit ?? 1_000_000) - all.length);
    const payload = upstreamShape(response, await page({
      ...period, dimensions: input.dimensions, type: input.type, dataState: input.dataState, startRow, rowLimit,
      ...(input.aggregationType === "auto" ? {} : { aggregationType: input.aggregationType }),
      ...(groups.length ? { dimensionFilterGroups: groups } : {}),
    }), "google");
    const rows = payload.rows ?? [];
    if (rows.length > rowLimit || rows.some(row => row.keys.length !== input.dimensions.length)) {
      throw new GatewayError(502, "google_invalid_response", "Unexpected analytics page shape.");
    }
    if (aggregation && payload.responseAggregationType && aggregation !== payload.responseAggregationType) {
      throw new GatewayError(502, "google_invalid_response", "Analytics aggregation changed across pages.");
    }
    aggregation ??= payload.responseAggregationType;
    metadata ??= payload.metadata;
    all.push(...rows);
    startRow += rows.length;
    truncated = rows.length === rowLimit;
    if (!truncated || all.length >= (input.limit ?? 1_000_000)) break;
  }
  const missingDataReason = all.length === 0
    ? branded ? "no_rows_returned_property_eligibility_or_query_volume" : "no_rows_returned"
    : truncated ? "gateway_pagination_limit"
    : input.startRow > 0 ? "offset_skips_earlier_rows"
    : metadata ? "upstream_metadata_may_mark_incomplete_data"
    : branded && period.startDate < "2026-02-21" ? "branded_classification_starts_2026_02_21"
    : "upstream_may_omit_low_volume_rows";
  return {
    period, dimensions: input.dimensions, type: input.type, timeZone, aggregationType: aggregation ?? null,
    rows: all, totals: totals(all), truncated, nextStartRow: truncated ? startRow : null, metadata,
    missingDataReason,
  };
}

type Result = Awaited<ReturnType<typeof analytics>>;
function values(row?: Row): Metrics {
  return { clicks: row?.clicks ?? null, impressions: row?.impressions ?? null, ctr: row?.ctr ?? null, position: row?.position ?? null };
}

function difference(current: Metrics, previous: Metrics): Metrics {
  function delta(field: keyof Metrics) {
    const a = current[field], b = previous[field];
    return a === null || b === null ? null : field === "position" ? b - a : a - b;
  }
  return { clicks: delta("clicks"), impressions: delta("impressions"), ctr: delta("ctr"), position: delta("position") };
}

export async function compare(input: Analytics & z.output<z.ZodObject<typeof comparisonFields>>, current: Period, site: string, page: Page) {
  const endDate = shift(current.startDate, -1);
  const days = 1 + Math.round((Date.parse(current.endDate) - Date.parse(current.startDate)) / 86400000);
  const previous = range({ dataState: input.dataState, endDate: input.compareEndDate ?? endDate,
    startDate: input.compareStartDate, days });
  const [after, before] = await Promise.all([analytics(input, current, site, page), analytics(input, previous, site, page)]);
  if (after.aggregationType && before.aggregationType && after.aggregationType !== before.aggregationType) {
    invalid("Comparison periods must have compatible metric aggregation.");
  }
  const joined = new Map<string, { keys: string[]; current: Metrics | null; previous: Metrics | null }>();
  for (const row of after.rows) joined.set(JSON.stringify(row.keys), { keys: row.keys, current: values(row), previous: null });
  for (const row of before.rows) {
    const key = JSON.stringify(row.keys);
    const entry = joined.get(key);
    if (entry) entry.previous = values(row);
    else joined.set(key, { keys: row.keys, current: null, previous: values(row) });
  }
  const rows = [...joined.values()].map(row => ({
    ...row, delta: row.current && row.previous ? difference(row.current, row.previous) : null,
  })).sort((a, b) => (b.delta?.clicks ?? -Infinity) - (a.delta?.clicks ?? -Infinity) ||
    (b.current?.impressions ?? -Infinity) - (a.current?.impressions ?? -Infinity));
  const { rows: _currentRows, ...currentInfo } = after;
  const { rows: _previousRows, ...previousInfo } = before;
  return { current: currentInfo, previous: previousInfo, delta: difference(after.totals, before.totals),
    rows, dimensions: after.dimensions, timeZone, truncated: after.truncated || before.truncated };
}

type Cell = string | number | null | undefined;
function renderTable(header: string[], rows: Cell[][], output: "csv" | "md") {
  const encode = (value: Cell) => {
    const str = String(value ?? "");
    if (output === "csv") {
      const safe = typeof value === "string" && (/^[\t\r\n]/.test(str) || /^\s*[=+\-@]/.test(str)) ? "'" + str : str;
      return '"' + safe.replaceAll('"', '""') + '"';
    }
    return str.replace(/[\\|<>&]/g, char => ({ "\\": "\\\\", "|": "\\|", "<": "&lt;", ">": "&gt;", "&": "&amp;" })[char]!).replace(/[\r\n]+/g, " ");
  };
  const line = (cells: Cell[]) => output === "csv" ? cells.map(encode).join(",") : "| " + cells.map(encode).join(" | ") + " |";
  return [line(header), ...(output === "md" ? [line(header.map(() => "---"))] : []), ...rows.map(line)].join("\n") + "\n";
}

export function render(result: Result | Awaited<ReturnType<typeof compare>>, output: Analytics["format"]) {
  if (output === "json") return result;
  if ("current" in result) {
    const columns = ["current", "previous", "delta"] as const;
    return renderTable([...result.dimensions, ...columns.flatMap(col => metrics.map(metric => col + " " + metric))],
      result.rows.map(row => [...row.keys, ...columns.flatMap(col => metrics.map(metric => row[col]?.[metric]))]), output);
  }
  return renderTable([...result.dimensions, ...metrics], result.rows.map(row => [...row.keys, ...metrics.map(metric => row[metric])]), output);
}

export async function exportAnalytics(input: Analytics & { exportDimensions: Dimension[] }, current: Period, site: string, page: Page) {
  const sections = [];
  for (const dimension of new Set(input.exportDimensions)) {
    const result = await analytics({ ...input, dimensions: [dimension] }, current, site, page);
    sections.push({ dimension, data: render(result, input.format), missingDataReason: result.missingDataReason,
      aggregationType: result.aggregationType, truncated: result.truncated });
  }
  return { format: input.format, sections };
}
