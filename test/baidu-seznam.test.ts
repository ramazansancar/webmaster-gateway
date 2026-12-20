import assert from "node:assert/strict";
import { test } from "node:test";
import { runCli } from "../src/cli.js";
import { readConfig } from "../src/config.js";
import { GatewayError } from "../src/core.js";
import { createApp } from "../src/http.js";
import { createService } from "../src/runtime.js";

const root = "https://example.com/";
const urls = [root + "a", root + "b?next=%E5%85%A8"];
const baiduEnv = { BAIDU_SITE: root, BAIDU_TOKEN: "fixture-baidu", ALLOW_WRITES: "true" };
const seznamEnv = { SEZNAM_SITE_URL: root, SEZNAM_API_KEY: "fixture-seznam" };
const code = (name: string) => (error: unknown) => error instanceof GatewayError && error.code === name;
const noRequests = async () => { assert.fail("unexpected provider request"); };

test("Baidu standard push uses exact site, HTTPS, one UTF-8 URL per line and parses partial receipt", async () => {
  const service = createService(readConfig(baiduEnv), async (url, init) => {
    const endpoint = new URL(String(url));
    assert.equal(endpoint.origin, "https://data.zz.baidu.com");
    assert.equal(endpoint.pathname, "/urls");
    assert.equal(endpoint.searchParams.get("site"), root);
    assert.equal(endpoint.searchParams.get("token"), baiduEnv.BAIDU_TOKEN);
    assert.equal(endpoint.searchParams.has("type"), false);
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal(init?.body, urls.join("\n"));
    return Response.json({ success: 1, remain: 3, not_valid: [urls[1]], not_same_site: [] });
  });
  const before = await service.run("baidu", "default", "quota", {});
  assert.equal((before.data as { remaining: unknown }).remaining, null);
  assert.equal(service.catalog().find(entry => entry.provider === "baidu")?.connection, "not_checked");
  const result = await service.run("baidu", "default", "submit_urls", { urls });
  assert.equal(result.lifecycle?.status, "notification_received");
  assert.equal(result.lifecycle?.providerAcceptedCount, 1);
  assert.doesNotMatch(JSON.stringify(result), /fixture-baidu/);
  assert.equal(service.catalog().find(entry => entry.provider === "baidu")?.connection, "verified");
  const after = await service.run("baidu", "default", "quota", {});
  assert.equal((after.data as { remaining: unknown }).remaining, 3);
});

test("Baidu HTTP requires an explicit opt-in and uses the documented fixed endpoint", async () => {
  const env = { ...baiduEnv, BAIDU_PUSH_PROTOCOL: "http", BAIDU_SITE: "example.com" };
  const instance = createService(readConfig(env), noRequests);
  assert.equal(instance.catalog().find(entry => entry.provider === "baidu")?.state, "invalid_configuration");
  await assert.rejects(instance.run("baidu", "default", "submit_urls", { urls }), code("provider_unavailable"));
  const allowed = createService(readConfig({ ...env, BAIDU_ALLOW_HTTP: "true" }), async input => {
    const url = new URL(String(input));
    assert.equal(url.origin, "http://data.zz.baidu.com");
    assert.equal(url.searchParams.get("site"), "example.com");
    return Response.json({ success: 2, remain: 1 });
  });
  const output = await allowed.run("baidu", "default", "submit_urls", { urls });
  assert.equal(output.propertyId, "example.com");
});

test("Baidu rejects cross-property, duplicate, unsafe and oversized batches before any call", async () => {
  const service = createService(readConfig(baiduEnv), noRequests);
  for (const outside of ["https://www.example.com/a", "http://example.com/a", "https://other.example.com/a"]) {
    await assert.rejects(service.run("baidu", "default", "submit_urls", { urls: [outside] }), code("property_mismatch"));
  }
  await assert.rejects(service.run("baidu", "default", "submit_urls", { urls: [root, "https://example.com"] }), code("invalid_input"));
  await assert.rejects(service.run("baidu", "default", "submit_urls", { urls: ["https://example.com/a\nhttps://other.example.com/"] }), code("invalid_input"));
  const tooMany = Array.from({ length: 2001 }, (_, index) => root + index);
  await assert.rejects(service.run("baidu", "default", "submit_urls", { urls: tooMany }), code("invalid_input"));
  await assert.rejects(createService(readConfig({ ...baiduEnv, ALLOW_WRITES: "false" }), noRequests)
    .run("baidu", "default", "submit_urls", { urls }), code("writes_disabled"));
});

test("Baidu fast submission requires explicit panel token, type and batch limit", async () => {
  const unconfigured = createService(readConfig(baiduEnv), noRequests);
  await assert.rejects(unconfigured.run("baidu", "default", "submit_fast_urls", { urls }), code("baidu_mode_unavailable"));
  const service = createService(readConfig({ ...baiduEnv, BAIDU_FAST_TOKEN: "fixture-fast", BAIDU_FAST_TYPE: "fixture-panel-mode",
    BAIDU_FAST_BATCH_LIMIT: "1", BAIDU_FAST_DAILY_QUOTA: "1" }), async url => {
    const endpoint = new URL(String(url));
    assert.equal(endpoint.searchParams.get("type"), "fixture-panel-mode");
    assert.equal(endpoint.searchParams.get("token"), "fixture-fast");
    return Response.json({ success: 1, remain: 5 });
  });
  await assert.rejects(service.run("baidu", "default", "submit_fast_urls", { urls }), code("baidu_batch_limit"));
  assert.equal((await service.run("baidu", "default", "submit_fast_urls", { urls: [urls[0]] })).lifecycle?.status, "notification_received");
  await assert.rejects(service.run("baidu", "default", "submit_fast_urls", { urls: [urls[1]] }), code("local_quota"));
});

test("Baidu preserves quota, never retries ambiguous writes, and sanitizes upstream errors", async () => {
  let calls = 0;
  const service = createService(readConfig(baiduEnv), async () => {
    calls++;
    if (calls === 1) return Response.json({ success: 1, remain: 1 });
    throw new Error("fixture-baidu secret");
  });
  await service.run("baidu", "default", "submit_urls", { urls: [urls[0]] });
  await assert.rejects(service.run("baidu", "default", "submit_urls", { urls }), code("baidu_quota"));
  await assert.rejects(service.run("baidu", "default", "submit_urls", { urls: [urls[1]] }), error => {
    assert.ok(error instanceof GatewayError);
    assert.equal(error.code, "baidu_unreachable");
    assert.doesNotMatch(error.message, /fixture-baidu/);
    return true;
  });
  await assert.rejects(service.run("baidu", "default", "submit_urls", { urls: [urls[0]] }), code("baidu_quota"));
  assert.equal(calls, 2);
});

test("Baidu maps the documented HTTP 400 daily quota response to gateway 429", async () => {
  const service = createService(readConfig(baiduEnv), async () =>
    Response.json({ error: 400, message: "over quota" }, { status: 400 }));
  const app = createApp(service);
  const reply = await app.request("http://127.0.0.1:8787/v1/baidu/default/submit_urls",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ urls }) });
  assert.equal(reply.status, 429);
  assert.equal((await reply.json()).error.code, "baidu_quota");
});

test("Baidu validates the provider receipt without assigning false lifecycle status", async () => {
  const service = createService(readConfig(baiduEnv), async () => Response.json({ success: 0, remain: 3, not_valid: urls }));
  const result = await service.run("baidu", "default", "submit_urls", { urls });
  assert.equal(result.lifecycle?.status, null);
  const invalid = createService(readConfig(baiduEnv), async () => Response.json({ success: 3, remain: 3 }));
  await assert.rejects(invalid.run("baidu", "default", "submit_urls", { urls }), code("baidu_invalid_response"));
});

test("Seznam database_info is a public read and preserves property credential boundaries", async () => {
  for (const env of [{}, { SEZNAM_API_KEY: "incomplete" }, seznamEnv]) {
    let calls = 0;
    const service = createService(readConfig(env), async (target, init) => {
      calls++;
      assert.equal(String(target), "https://reporter.seznam.cz/wm-api/database-info");
      assert.equal(init?.method, "GET");
      assert.equal(new Headers(init?.headers).has("Authorization"), false);
      return Response.json({ release: "example-release" });
    });
    const state = () => service.catalog().find(p => p.provider === "seznam")!;
    assert.deepEqual(state().operations.map(op => op.name).sort(),
      ["database_info", "document", "documents", "index_history", "recrawl", "site"]);
    assert.ok(state().operations.find(op => op.name === "database_info")?.enabled);
    if (env !== seznamEnv) {
      assert.deepEqual(state().operations.filter(op => op.enabled).map(op => op.name), ["database_info"]);
      for (const op of ["site", "documents", "index_history", "document", "recrawl"]) {
        await assert.rejects(service.run("seznam", "default", op, {}), code("provider_unavailable"));
      }
    }
    const app = createApp(service);
    const path = "/v1/seznam/default/database_info";
    assert.equal((await app.request(path + "?key=unexpected")).status, 400);
    const res = await app.request(path);
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.deepEqual(result.data, { release: "example-release" });
    assert.equal(result.report.upstreamStatus, 200);
    assert.equal(result.propertyId, undefined);
    assert.equal(state().connection, "not_checked");
    assert.equal(calls, 1);
  }
});

test("Seznam database_info rejects malformed releases and handles provider downtime", async () => {
  let outage = false;
  const service = createService(readConfig(seznamEnv), async () => outage
    ? new Response(null, { status: 503, headers: { "Retry-After": "60" } })
    : Response.json({ release: 123 }));
  await assert.rejects(service.run("seznam", "default", "database_info", {}), code("seznam_invalid_response"));
  outage = true;
  await assert.rejects(service.run("seznam", "default", "database_info", {}), code("seznam_upstream"));
  assert.equal(service.catalog().find(p => p.provider === "seznam")?.connection, "not_checked");
});

test("Seznam uses the live Swagger path and query key with provider-specific timestamps", async () => {
  const seen: string[] = [];
  const service = createService(readConfig(seznamEnv), async (input, init) => {
    const url = new URL(String(input));
    seen.push(url.pathname);
    assert.equal(url.origin, "https://reporter.seznam.cz");
    assert.equal(url.searchParams.get("key"), "fixture-seznam");
    assert.equal(init?.redirect, "error");
    switch (url.pathname) {
      case "/wm-api/web": return Response.json({ documents: { index: { count: 2, urls: [urls[0]] } }, history: [] });
      case "/wm-api/web/documents": return Response.json({ doc_count: { count: 100, urls: [] }, error: { count: 2, urls } });
      case "/wm-api/web/document":
        assert.equal(url.searchParams.get("url"), urls[1]);
        return Response.json({ url: urls[1], isIndexed: false, downloadTimestamp: 1775001600 });
      default: assert.fail("unknown Seznam endpoint");
    }
  });
  const site = await service.run("seznam", "default", "site", {});
  assert.equal(site.propertyId, root);
  assert.equal(site.report?.upstreamStatus, 200);
  const docs = await service.run("seznam", "default", "documents", {});
  assert.deepEqual((docs.data as { doc_count: unknown }).doc_count, { count: 100, urls: [] });
  assert.equal(docs.report?.upstreamStatus, 200);
  const doc = await service.run("seznam", "default", "document", { url: urls[1] });
  assert.equal(doc.lifecycle?.indexed, false);
  assert.equal(doc.report?.upstreamStatus, 200);
  assert.equal(doc.lifecycle?.crawledAt, new Date(1775001600 * 1000).toISOString());
  assert.doesNotMatch(JSON.stringify(doc), /fixture-seznam/);
  assert.deepEqual(seen, ["/wm-api/web", "/wm-api/web/documents", "/wm-api/web/document"]);
});

test("Seznam 204 preserves unavailable data and validates history date range", async () => {
  const service = createService(readConfig(seznamEnv), async (raw, init) => {
    const url = new URL(String(raw));
    assert.equal(init?.method, "GET");
    assert.equal(url.pathname, "/wm-api/web/documents-history");
    assert.equal(url.searchParams.get("date_from"), "2026-11-01");
    assert.equal(url.searchParams.get("date_to"), "2026-11-30");
    return new Response(null, { status: 204 });
  });
  const reply = await service.run("seznam", "default", "index_history", { dateFrom: "2026-11-01", dateTo: "2026-11-30" });
  assert.equal(reply.data, null);
  assert.equal(reply.report?.upstreamStatus, 204);
  assert.equal(reply.report?.missingDataReason, "provider_data_not_available");
  await assert.rejects(service.run("seznam", "default", "index_history", { dateFrom: "2026-11-30", dateTo: "2026-11-01" }), code("invalid_period"));
  await assert.rejects(service.run("seznam", "default", "document", { url: "https://outside.example.com/" }), code("property_mismatch"));
});

test("Seznam CLI keeps the provider status for missing data and an empty result", async () => {
  let noContent = true;
  const service = createService(readConfig({ ...seznamEnv, CACHE_TTL_SECONDS: "0" }), async () =>
    noContent ? new Response(null, { status: 204 }) : Response.json([]));
  for (const operation of ["site", "documents", "document", "index_history"]) {
    const input = operation === "document" ? { url: urls[0] } : {};
    const output = JSON.parse(await runCli(["seznam", operation, "--input", JSON.stringify(input), "--raw"], service));
    assert.equal(output.data, null);
    assert.equal(output.report.upstreamStatus, 204);
    assert.equal(output.report.missingDataReason, "provider_data_not_available");
  }
  noContent = false;
  const empty = await service.run("seznam", "default", "index_history", {});
  assert.deepEqual(empty.data, []);
  assert.equal(empty.report?.upstreamStatus, 200);
  assert.equal(empty.report?.missingDataReason, "no_rows_returned");
});

test("Seznam document 404 means no record and other rejections keep their provider status", async () => {
  let status = 404;
  const service = createService(readConfig({ ...seznamEnv, CACHE_TTL_SECONDS: "0" }), async raw => {
    assert.equal(new URL(String(raw)).pathname, status === 404 ? "/wm-api/web/document" : "/wm-api/web/documents");
    return Response.json({ message: "fixture-seznam-detail" }, { status });
  });
  const missing = await service.run("seznam", "default", "document", { url: urls[0] });
  assert.equal(missing.data, null);
  assert.equal(missing.report?.upstreamStatus, 404);
  assert.equal(missing.report?.missingDataReason, "document_not_found");
  assert.deepEqual(missing.lifecycle, { crawledAt: null, indexed: false });
  assert.equal(service.catalog().find(entry => entry.provider === "seznam")?.connection, "verified");

  const app = createApp(service);
  status = 403;
  const denied = await app.request("http://127.0.0.1:8787/v1/seznam/default/documents");
  assert.equal(denied.status, 403);
  const body = await denied.text();
  assert.doesNotMatch(body, /fixture-seznam/);
  assert.deepEqual(JSON.parse(body).error, {
    code: "seznam_rejected", message: "Provider denied access to the requested resource.", upstreamStatus: 403,
  });
  assert.equal(service.catalog().find(entry => entry.provider === "seznam")?.connection, "upstream_error");

  const fresh = createService(readConfig({ ...seznamEnv, CACHE_TTL_SECONDS: "0" }), async () =>
    Response.json({ message: "fixture-seznam-detail" }, { status: 401 }));
  await assert.rejects(fresh.run("seznam", "default", "documents", {}), (error: unknown) =>
    error instanceof GatewayError && error.code === "seznam_auth" && error.status === 502 && error.upstreamStatus === 401);
  assert.equal(fresh.catalog().find(entry => entry.provider === "seznam")?.connection, "upstream_error");
});

test("Seznam returns daily counts with provider date range and no implicit zeroes", async () => {
  const service = createService(readConfig(seznamEnv), async () =>
    Response.json([{ date: "2026-11-02", counts: { indexed: 12 } }]));
  const result = await service.run("seznam", "default", "index_history", { dateFrom: "2026-11-01", dateTo: "2026-11-05" });
  assert.deepEqual(result.data, [{ date: "2026-11-02", counts: { indexed: 12 } }]);
  assert.deepEqual(result.report?.dateRange, { startDate: "2026-11-02", endDate: "2026-11-02" });
  assert.equal(result.report?.missingDataReason, "provider_returned_shorter_period");
});

test("Seznam recrawl respects write access, current limits and ambiguous outcome behavior", async () => {
  const disabled = createService(readConfig(seznamEnv), noRequests);
  await assert.rejects(disabled.run("seznam", "default", "recrawl", { url: urls[0] }), code("writes_disabled"));
  let writes = 0;
  const service = createService(readConfig({ ...seznamEnv, ALLOW_WRITES: "true", SEZNAM_REINDEX_DAILY_LIMIT: "2" }), async (target, init) => {
    const url = new URL(String(target));
    assert.equal(url.pathname, "/wm-api/web/document/reindex");
    assert.equal(init?.method, "POST");
    if (++writes === 1) return new Response(null, { status: 200 });
    throw new Error("expired connection");
  });
  assert.equal((await service.run("seznam", "default", "recrawl", { url: urls[0] })).lifecycle?.status, "recrawl_requested");
  await assert.rejects(service.run("seznam", "default", "recrawl", { url: urls[1] }), code("seznam_unreachable"));
  await assert.rejects(service.run("seznam", "default", "recrawl", { url: urls[0] }), code("local_quota"));
  assert.equal(writes, 2);
});

test("Seznam enforces 5 requests per second and keeps the provider key out of faults", async () => {
  let calls = 0;
  const service = createService(readConfig({ ...seznamEnv, CACHE_TTL_SECONDS: "0" }), async () => {
    calls++;
    return Response.json({ detail: "fixture-seznam" }, { status: 401 });
  });
  for (const item of await Promise.allSettled(Array.from({ length: 5 }, () => service.run("seznam", "default", "documents", {})))) {
    assert.equal(item.status, "rejected");
    if (item.status === "rejected") {
      assert.equal(item.reason.code, "seznam_auth");
      assert.doesNotMatch(item.reason.message, /fixture-seznam/);
    }
  }
  await assert.rejects(service.run("seznam", "default", "documents", {}), code("local_quota"));
  assert.equal(calls, 5);
});
