import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfter?: string,
    readonly upstreamCode?: number,
    readonly upstreamStatus?: number,
    readonly upstreamMessage?: string,
  ) { super(message); }
}

export function publicError(error: unknown) {
  const known = error instanceof GatewayError ? error : new GatewayError(500, "internal_error", "Internal gateway error.");
  return {
    status: known.status, retryAfter: known.retryAfter,
    body: { error: {
      code: known.code, message: known.message,
      ...(known.upstreamCode === undefined ? {} : { upstreamCode: known.upstreamCode }),
      ...(known.upstreamStatus === undefined ? {} : { upstreamStatus: known.upstreamStatus }),
      ...(known.upstreamMessage === undefined ? {} : { upstreamMessage: known.upstreamMessage }),
    } },
  };
}

export const accountId = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/);
export const webUrl = z.string().max(4096).refine(value => {
  if (!/^https?:\/\//i.test(value) || /[\s\\#]/.test(value)) return false;
  const url = URL.parse(value);
  return !!url && !url.username && !url.password;
}, "Absolute HTTP(S) URL without credentials or fragment");

export const day = z.iso.date();
export const propertyId = z.string().min(1).max(4096);
export const idSegment = z.string().min(1).max(512).refine(id => id !== "." && id !== ".." && !/[/\\\x00-\x1f]/.test(id));
export const writeStatus = {
  notified: "notification_received",
  pending: "notification_received_pending_verification",
  recrawl: "recrawl_requested",
} as const;

export interface ReportInfo {
  source: string;
  dateRange: { startDate: string; endDate: string } | null;
  timeZone: string | null;
  upstreamStatus?: number;
  missingDataReason?: string | null;
  comparisonRange?: { startDate: string; endDate: string };
}

export interface Output {
  data: unknown;
  propertyId?: string;
  report?: ReportInfo;
  lifecycle?: Record<string, unknown>;
}

export interface Operation {
  schema: z.ZodObject;
  summary: string;
  method: "GET" | "POST" | "DELETE";
  permission: string;
  write?: true;
  destructive?: true;
  fresh?: true;
  publicRead?: true;
  accountEnabled?: boolean;
  verifiesConnection?: boolean;
  mcpData?: (data: unknown) => unknown;
  run: (input: unknown) => Promise<Output>;
}

export function operation<S extends z.ZodObject>(
  schema: S, options: Omit<Operation, "schema" | "run">,
  run: (input: z.output<S>) => Promise<Output> | Output,
): Operation {
  return {
    schema, ...options,
    async run(input) {
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        const fields = [...new Set(parsed.error.issues.map(issue => issue.path.join(".") || "input"))];
        throw new GatewayError(400, "invalid_input", "Invalid or missing input fields: " + fields.join(", "));
      }
      return run(parsed.data);
    },
  };
}

export interface Provider {
  id: string;
  source: string;
  access: string;
  state: "configured" | "unconfigured" | "account_access_required" | "invalid_configuration" | "disabled";
  operations: Record<string, Operation>;
  unavailable?: string;
}

export type Fetcher = typeof fetch;
export async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number, status = 502): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let output = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return output + decoder.decode();
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new GatewayError(status, "body_too_large", "Body size limit exceeded.");
      }
      output += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export function retryAfter(value: string | null): string | undefined {
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) ? String(Math.max(0, seconds)) : undefined;
}

const rejections: Record<number, string> = {
  400: "Provider rejected the request as invalid.",
  403: "Provider denied access to the requested resource.",
  404: "Provider has no record of the requested resource.",
  409: "Provider reported a conflict with the resource state.",
  422: "Provider could not process the request.",
};

export function httpFailure(status: number, provider: string, wait?: string, upstreamMessage?: string) {
  if (status === 429) return new GatewayError(429, provider + "_throttled", "Provider quota or rate limit reached.", wait, undefined, status);
  if (status === 401) return new GatewayError(502, provider + "_auth", "Provider rejected the configured credentials.", undefined, undefined, status);
  if (Object.hasOwn(rejections, status)) {
    return new GatewayError(status, provider + "_rejected", rejections[status]!, undefined, undefined, status, upstreamMessage);
  }
  return new GatewayError(502, provider + "_upstream", "Provider returned an upstream error.", wait, undefined, status);
}

/** Bounded, single-line provider text with anything shaped like a credential removed. */
export function safeUpstreamMessage(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value
    .replace(/[\x00-\x1f\x7f]+/g, " ")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\bya29\.[\w.-]+/g, "[redacted]")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, "[redacted]")
    .replace(/\b(key|token|access_token|client_secret|refresh_token)=[^&\s]+/gi, "$1=[redacted]")
    .replace(/\s+/g, " ").trim();
  return text ? text.slice(0, 500) : undefined;
}

export async function transact(fetcher: Fetcher, url: string | URL, init: RequestInit, provider: string) {
  const signal = AbortSignal.timeout(15_000);
  try {
    const response = await fetcher(url, { ...init, redirect: "error", signal });
    const raw = await readLimited(response.body, 16 * 1024 * 1024);
    let data: unknown;
    try { data = JSON.parse(raw); } catch { /* Some official operations return an empty body. */ }
    return { response, data, empty: raw.length === 0 };
  } catch (error) {
    if (error instanceof GatewayError) throw error;
    if (signal.aborted) throw new GatewayError(504, provider + "_timeout", "Provider request timed out.");
    throw new GatewayError(502, provider + "_unreachable", "Could not connect to provider.");
  }
}

/** Returns provider text that is safe to show for a rejected request, or undefined to keep the gateway message only. */
export type DescribeRejection = (status: number, data: unknown) => string | undefined;

export async function upstreamJson(
  fetcher: Fetcher, url: URL | string, init: RequestInit, provider: string, write = false, beforeAttempt?: () => void,
  describe?: DescribeRejection,
) {
  return (await upstreamJsonResponse(fetcher, url, init, provider, write, beforeAttempt, describe)).data;
}

export async function upstreamJsonResponse(
  fetcher: Fetcher, url: URL | string, init: RequestInit, provider: string, write = false, beforeAttempt?: () => void,
  describe?: DescribeRejection,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      beforeAttempt?.();
      const { response, data, empty } = await transact(fetcher, url, init, provider);
      if (!response.ok) {
        throw httpFailure(response.status, provider, retryAfter(response.headers.get("Retry-After")), describe?.(response.status, data));
      }
      if (empty && (write || response.status === 204)) return { data: null, status: response.status };
      if (data === undefined) throw new GatewayError(502, provider + "_invalid_response", "Provider returned invalid JSON.");
      return { data, status: response.status };
    } catch (error) {
      if (!(error instanceof GatewayError) || write || attempt >= 2 ||
          !["_throttled", "_upstream", "_unreachable", "_timeout"].some(suffix => error.code.endsWith(suffix))) throw error;
      const delay = error.retryAfter === undefined ? 250 * 2 ** attempt : Number(error.retryAfter) * 1000;
      if (delay > 5000) throw error;
      await sleep(delay);
    }
  }
}

export function upstreamShape<S extends z.ZodType>(schema: S, value: unknown, provider: string): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new GatewayError(502, provider + "_invalid_response", "Provider returned an unexpected response.");
  return parsed.data;
}

export function jsonBody(data: unknown): RequestInit {
  return { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}

export function requireInProperty(site: string, page: string) {
  const target = new URL(page);
  const domain = site.startsWith("sc-domain:") ? site.slice(10).toLowerCase() : undefined;
  if (domain) {
    if (target.hostname === domain || target.hostname.endsWith("." + domain)) return;
  } else {
    const property = URL.parse(site);
    if (property && target.origin === property.origin && (target.pathname === property.pathname ||
        target.pathname.startsWith(property.pathname.endsWith("/") ? property.pathname : property.pathname + "/"))) return;
  }
  throw new GatewayError(400, "property_mismatch", "URL does not belong to the selected property.");
}

export class Quota {
  private readonly buckets = new Map<string, { expires: number; count: number }>();

  take(rules: { key: string; limit: number; periodMs: number; cost?: number; expires?: number }[], now = Date.now()) {
    for (const [key, entry] of this.buckets) if (entry.expires <= now) this.buckets.delete(key);
    const next = rules.map(rule => {
      const current = this.buckets.get(rule.key);
      const expires = current?.expires ?? rule.expires ?? now + rule.periodMs;
      const count = (current?.count ?? 0) + (rule.cost ?? 1);
      if (count > rule.limit) throw new GatewayError(429, "local_quota", "Configured provider quota limit reached.", String(Math.ceil((expires - now) / 1000)));
      return { key: rule.key, expires, count };
    });
    for (const { key, expires, count } of next) this.buckets.set(key, { expires, count });
  }
}

export function stableKey(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
}
