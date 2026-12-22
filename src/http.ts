import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { GatewayError, publicError, readLimited } from "./core.js";
import type { Operation } from "./core.js";
import type { Service } from "./service.js";
import { version } from "./runtime.js";
import { describeOperations } from "./discovery.js";
import { inputByteLimit, limits } from "./limits.js";

const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);
const mime = { csv: "text/csv; charset=utf-8", md: "text/markdown; charset=utf-8" } as const;
// Bearer tokens are 1–512 visible ASCII characters (API_TOKEN is 32–512). Both sides are written into
// fixed 512-byte buffers so timingSafeEqual compares them in constant time without hashing the secret;
// the length is compared after the full comparison.
const TOKEN_BYTES = 512;
function padded(value: string) {
  const buffer = Buffer.alloc(TOKEN_BYTES);
  buffer.write(value, "latin1");
  return buffer;
}
function sameToken(expected: Buffer, expectedLength: number, supplied: string) {
  const equal = timingSafeEqual(expected, padded(supplied));
  return equal && supplied.length === expectedLength;
}

export function createApp(service: Service) {
  const config = service.config;
  const token = config.API_TOKEN;
  if (token && Object.entries(config.env).some(([key, value]) =>
      /(?:^|_)(?:BING_API_KEY|BING_ACCESS_TOKEN|BING_REFRESH_TOKEN|GOOGLE_ACCESS_TOKEN|GOOGLE_REFRESH_TOKEN|GOOGLE_INDEXING_ACCESS_TOKEN|YANDEX_ACCESS_TOKEN|NAVER_ACCESS_TOKEN|INDEXNOW_KEY|BAIDU_TOKEN|BAIDU_FAST_TOKEN|SEZNAM_API_KEY)$/.test(key) && value === token)) {
    throw new GatewayError(500, "invalid_service_token", "Configure a gateway token distinct from provider credentials.");
  }
  const local = loopback.has(config.HOST === "::1" ? "[::1]" : config.HOST);
  const composeLocal = config.env.COMPOSE_LOOPBACK_ONLY === "true" && config.HOST === "0.0.0.0";
  if (!local && !composeLocal && !token) throw new GatewayError(500, "service_token_required", "A network bind requires API_TOKEN.");
  if ((local || composeLocal) && !token && config.ALLOWED_HOSTS) {
    throw new GatewayError(500, "service_token_required", "Custom HTTP hosts require API_TOKEN.");
  }
  const allowed = new Set([...loopback, ...(config.ALLOWED_HOSTS ?? "").split(",").map(item => item.trim().toLowerCase()).filter(Boolean)]);
  const expected = token ? padded(token) : undefined;
  const app = new Hono();
  const defs = new Map(service.definitions().map(entry => [entry.provider.id + "/" + entry.account, entry.provider]));

  app.use(async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    const incoming = new URL(c.req.url);
    const rawHost = c.req.header("Host") ?? incoming.host;
    const host = !/[\s@/\\?#,]/.test(rawHost) ? URL.parse("http://" + rawHost) : null;
    if (!host || !allowed.has(host.hostname) || host.host !== incoming.host) throw new GatewayError(403, "untrusted_host", "Host header is not allowed.");
    const origin = c.req.header("Origin");
    if (origin && (origin !== incoming.origin)) throw new GatewayError(403, "untrusted_origin", "Cross-origin requests are not allowed.");
    if (expected && token && c.req.path !== "/health") {
      const supplied = /^Bearer ([!-~]{1,512})$/.exec(c.req.header("Authorization") ?? "")?.[1] ?? "";
      if (!sameToken(expected, token.length, supplied)) {
        c.header("WWW-Authenticate", "Bearer");
        throw new GatewayError(401, "unauthorized", "A valid gateway bearer token is required.");
      }
    }
    await next();
  });

  app.get("/health", c => c.json({ status: "ok" }));
  app.get("/limits", c => c.json(limits));
  app.get("/providers", c => c.json({ providers: service.catalog() }));
  app.get("/openapi.json", c => c.json(openApi(service)));
  app.all("/v1/:provider/:account/:operation", async c => {
    const { provider, account, operation } = c.req.param();
    const def = defs.get(provider + "/" + account);
    if (!def || !Object.hasOwn(def.operations, operation)) {
      return c.json(await service.run(provider, account, operation, {}));
    }
    const op = def.operations[operation]!;
    if (c.req.method !== op.method) {
      c.header("Allow", op.method);
      throw new GatewayError(405, "method_not_allowed", "HTTP method does not match the operation.");
    }
    let input: unknown;
    if (op.method === "GET") {
      const url = new URL(c.req.url);
      if (Buffer.byteLength(url.search.slice(1)) > inputByteLimit(provider, operation)) {
        throw new GatewayError(413, "body_too_large", "Query size limit exceeded.");
      }
      input = queryInput(op, url.searchParams);
    } else {
      if (!/^application\/json(?:\s*;|$)/i.test(c.req.header("Content-Type") ?? "")) {
        throw new GatewayError(415, "json_required", "Use application/json for request bodies.");
      }
      const maxInput = inputByteLimit(provider, operation);
      const contentLength = Number(c.req.header("Content-Length") ?? 0);
      if (contentLength > maxInput) throw new GatewayError(413, "body_too_large", "Request body size limit exceeded.");
      input = parseInput(await readLimited(c.req.raw.body, maxInput, 413));
    }
    const result = await service.run(provider, account, operation, input);
    c.header("X-Cache", result.cache);
    const json = input as { format?: unknown };
    if (typeof result.data === "string" && (json?.format === "csv" || json?.format === "md") &&
        c.req.header("Accept")?.includes(mime[json.format].split(";")[0]!)) {
      if (result.report?.dateRange) {
        c.header("X-Report-Start-Date", result.report.dateRange.startDate);
        c.header("X-Report-End-Date", result.report.dateRange.endDate);
      }
      if (result.report?.timeZone) c.header("X-Report-Time-Zone", result.report.timeZone);
      if (result.report?.missingDataReason) c.header("X-Report-Missing-Data", result.report.missingDataReason);
      c.header("X-Report-Provider", result.provider);
      if (result.report) c.header("X-Report-Source", result.report.source);
      c.header("Content-Disposition", 'attachment; filename="report.' + json.format + '"');
      return c.body(result.data, 200, { "Content-Type": mime[json.format] });
    }
    return c.json(result);
  });
  app.notFound(c => c.json({ error: { code: "not_found", message: "Route not found." } }, 404));
  app.onError((error, c) => {
    const publicFailure = publicError(error);
    if (publicFailure.retryAfter) c.header("Retry-After", publicFailure.retryAfter);
    return c.json(publicFailure.body, publicFailure.status as ContentfulStatusCode);
  });
  return app;
}

function parseInput(value: string) {
  try { return JSON.parse(value) as unknown; }
  catch { throw new GatewayError(400, "invalid_json", "Input must be valid JSON."); }
}

function queryInput(op: Operation, search: URLSearchParams) {
  const full = search.getAll("input");
  if (full.length === 1 && search.size === 1) return parseInput(full[0]!);
  if (full.length) throw new GatewayError(400, "invalid_input", "Use only one input query parameter.");
  const fields: Record<string, unknown> = Object.create(null);
  const schema = z.toJSONSchema(op.schema).properties ?? {};
  for (const [key, val] of search) {
    if (Object.hasOwn(fields, key)) throw new GatewayError(400, "duplicate_parameter", "Repeated query parameters are not accepted.");
    const field = schema[key];
    const kind = typeof field === "object" ? field.type : undefined;
    fields[key] = (kind === "number" || kind === "integer") && /^-?\d+$/.test(val) ? Number(val)
      : kind === "boolean" && (val === "true" || val === "false") ? val === "true" : val;
  }
  return fields;
}

export function openApi(service: Service) {
  const paths: Record<string, Record<string, unknown>> = {
    "/health": { get: { operationId: "health", security: [], responses: { "200": { description: "Server is ready to accept requests" } } } },
    "/limits": { get: { operationId: "limits", summary: "Submission limits and per-account quota routes", responses: {
      "200": { description: "Batch counts, decoded content bytes and quota paths", content: { "application/json": { schema: {
        type: "object", required: Object.keys(limits), properties: Object.fromEntries(Object.entries(limits).map(([name, value]) =>
          [name, { type: typeof value === "number" ? "integer" : "string", const: value }])) } } } },
    } } },
    "/providers": { get: { operationId: "providers", responses: { "200": { description: "Provider capabilities and account connection state" } } } },
    "/openapi.json": { get: { operationId: "openapi", responses: { "200": { description: "Generated OpenAPI document" } } } },
  };
  for (const { provider, name, op, account, body: schema, properties } of describeOperations(service)) {
    const method = op.method.toLowerCase();
    const parameters: unknown[] = [{ name: "account", in: "path", required: true, schema: account }];
    if (method === "get") {
      parameters.push({ name: "input", in: "query", description: "JSON object. Use this parameter by itself.",
        content: { "application/json": { schema } } });
      for (const [key, value] of Object.entries(properties ?? {})) {
        parameters.push({ name: key, in: "query", required: false, schema: value });
      }
    }
    paths["/v1/" + provider + "/{account}/" + name] = {
      [method]: {
        operationId: provider + "_" + name, tags: [provider], summary: op.summary, parameters,
        "x-permission": op.permission, "x-write": Boolean(op.write), "x-destructive": Boolean(op.destructive),
        ...(method === "get" ? {} : { requestBody: { required: true, content: { "application/json": { schema } } } }),
        responses: {
          "200": { description: "Provider response with gateway metadata",
            content: { "application/json": { schema: { $ref: "#/components/schemas/OperationResult" } },
              ...(provider === "google" && ["analytics", "compare", "queries", "pages", "countries", "devices", "timeseries", "url_analytics"].includes(name) ?
                { "text/csv": { schema: { type: "string" } }, "text/markdown": { schema: { type: "string" } } } : {}) } },
          default: { description: "Gateway or provider error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        },
      },
    };
  }
  return {
    openapi: "3.1.0", info: { title: "Webmaster Gateway", version }, paths,
    ...(service.config.API_TOKEN ? { security: [{ gatewayBearer: [] }] } : {}),
    components: {
      securitySchemes: { gatewayBearer: { type: "http", scheme: "bearer" } },
      schemas: {
        OperationResult: { type: "object", required: ["provider", "account", "source", "operation", "cache", "data"],
          properties: { data: {}, provider: { type: "string" }, account: { type: "string" }, source: { type: "string" },
            propertyId: { type: "string" }, operation: { type: "string" }, cache: { type: "string", enum: ["HIT", "MISS", "BYPASS"] },
            report: { type: "object" }, lifecycle: { type: "object" } } },
        Error: { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"],
          properties: { code: { type: "string" }, message: { type: "string" }, upstreamCode: { type: "integer" }, upstreamStatus: { type: "integer" }, upstreamMessage: { type: "string" } } } } },
      },
    },
  };
}
