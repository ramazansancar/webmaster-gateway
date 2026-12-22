import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { runCli } from "../src/cli.js";
import { readConfig } from "../src/config.js";
import { GatewayError } from "../src/core.js";
import { createApp, openApi } from "../src/http.js";
import { CONTENT_JSON_BYTES, DEFAULT_JSON_BYTES, limits } from "../src/limits.js";
import { createMcpServer } from "../src/mcp.js";
import { createService } from "../src/runtime.js";
import type { Service } from "../src/service.js";

const site = "https://example.com/";
const url = site + "news";
const role = { Email: "reader@example.com", Role: 1, Site: site };
const settings = { TwoLetterIsoCountryCode: "tr", Type: 1, Url: url };
const blockedUrl = { EntityType: 1, RequestType: 0, Url: url };
const crawlSettings = { CrawlRate: Array.from({ length: 24 }, () => 4) };
const deep = { market: "tr-TR", searchUrl: url, deepLinkUrl: site + "link" };
const access = { BING_API_KEY: "fixture-bing", BING_SITE_URL: site };
const writable = { ...access, ALLOW_WRITES: "true", ALLOW_DELETES: "true" };
const prefix = "/v1/bing/default/";
const code = (key: string) => (e: unknown) => e instanceof GatewayError && e.code === key;
const json = (body: unknown, method = "POST") => ({
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const readFixtures: Record<string, unknown> = {
  site_roles: [role],
  crawl_settings: crawlSettings,
  fetched_urls: [],
  fetched_url_details: { Url: url, Date: "/Date(1735689600000)/", Headers: "Content-Type: text/plain", Document: "page", Status: 0 },
  url_children_traffic: [],
  sitemap_details: [],
  connected_pages: [],
  content_quota: { DailyQuota: 7, MonthlyQuota: 42 },
  blocked_urls: [blockedUrl],
  page_preview_blocks: [],
  deep_link_blocks: [],
  query_parameters: [],
  country_settings: [settings],
};
const cases: [string, string, "GET" | "POST" | "DELETE", Record<string, unknown>][] = [
  ["site_roles", "GetSiteRoles", "GET", { includeAllSubdomains: true }],
  ["add_site", "AddSite", "POST", { siteUrl: site }],
  ["remove_site", "RemoveSite", "DELETE", { siteUrl: site }],
  ["verify_site", "VerifySite", "POST", { siteUrl: site }],
  ["add_site_role", "AddSiteRoles", "POST", { siteUrl: site, delegatedUrl: url, userEmail: role.Email,
    authenticationCode: "fixture-delegation", isAdministrator: false, isReadOnly: true }],
  ["remove_site_role", "RemoveSiteRole", "DELETE", { siteUrl: site, siteRole: role }],
  ["crawl_settings", "GetCrawlSettings", "GET", {}],
  ["save_crawl_settings", "SaveCrawlSettings", "POST", { crawlSettings }],
  ["fetched_urls", "GetFetchedUrls", "GET", {}],
  ["fetched_url_details", "GetFetchedUrlDetails", "GET", { url }],
  ["fetch_url", "FetchUrl", "POST", { url }],
  ["url_children_traffic", "GetChildrenUrlTrafficInfo", "GET", { url, page: 1 }],
  ["sitemap_details", "GetFeedDetails", "GET", { feedUrl: site + "map.xml" }],
  ["connected_pages", "GetConnectedPages", "GET", {}],
  ["add_connected_page", "AddConnectedPage", "POST", { masterUrl: url }],
  ["content_quota", "GetContentSubmissionQuota", "GET", {}],
  ["submit_content", "SubmitContent", "POST", { url, httpMessage: "aGk=", structuredData: "", dynamicServing: 0 }],
  ["blocked_urls", "GetBlockedUrls", "GET", {}],
  ["block_url", "AddBlockedUrl", "POST", { blockedUrl }],
  ["unblock_url", "RemoveBlockedUrl", "DELETE", { blockedUrl }],
  ["page_preview_blocks", "GetActivePagePreviewBlocks", "GET", {}],
  ["block_page_preview", "AddPagePreviewBlock", "POST", { url, reason: 0 }],
  ["unblock_page_preview", "RemovePagePreviewBlock", "DELETE", { url }],
  ["deep_link_blocks", "GetDeepLinkBlocks", "GET", {}],
  ["block_deep_link", "AddDeepLinkBlock", "POST", deep],
  ["unblock_deep_link", "RemoveDeepLinkBlock", "DELETE", deep],
  ["query_parameters", "GetQueryParameters", "GET", {}],
  ["add_query_parameter", "AddQueryParameter", "POST", { queryParameter: "tracking" }],
  ["remove_query_parameter", "RemoveQueryParameter", "DELETE", { queryParameter: "tracking" }],
  ["toggle_query_parameter", "EnableDisableQueryParameter", "POST", { queryParameter: "tracking", isEnabled: false }],
  ["country_settings", "GetCountryRegionSettings", "GET", {}],
  ["add_country_setting", "AddCountryRegionSettings", "POST", { settings }],
  ["remove_country_setting", "RemoveCountryRegionSettings", "DELETE", { settings }],
];

for (const [name, upstream, verb, input] of cases) {
  test("Bing " + name + " forwards its validated request to " + upstream, async () => {
    const calls: string[] = [];
    const service = createService(readConfig(writable), async (request, init) => {
      const target = new URL(String(request));
      const method = target.pathname.split("/").at(-1)!;
      calls.push(method);
      if (name === "submit_content" && method === "GetContentSubmissionQuota") {
        assert.equal(target.searchParams.get("siteUrl"), site);
        return Response.json({ d: { DailyQuota: 1, MonthlyQuota: 10 } });
      }
      assert.equal(method, upstream);
      assert.equal(init?.method, verb === "GET" ? "GET" : "POST");
      const fields = { siteUrl: site, ...input };
      if (verb === "GET") {
        target.searchParams.delete("apikey");
        assert.deepEqual(Object.fromEntries(target.searchParams), Object.fromEntries(
          Object.entries(fields).map(([k, v]) => [k, String(v)])));
        return Response.json({ d: readFixtures[name] });
      }
      assert.deepEqual(JSON.parse(String(init.body)), fields);
      return new Response(null, { status: 200 });
    });
    const app = createApp(service);
    const route = prefix + name;
    const res = verb === "GET"
      ? await app.request(route + "?" + new URLSearchParams(Object.entries(input).map(([k, v]) => [k, String(v)])))
      : await app.request(route, json(input, verb));
    assert.equal(res.status, 200);
    assert.deepEqual(calls, name === "submit_content" ? ["GetContentSubmissionQuota", upstream] : [upstream]);
    const output = await res.json();
    assert.equal(output.propertyId, site);
    assert.deepEqual(output.data, verb === "GET" ? readFixtures[name] : null);
    if (["content_quota", "fetched_urls", "fetched_url_details"].includes(name)) assert.equal(output.cache, "BYPASS");
    if (name === "fetch_url") assert.deepEqual(output.lifecycle, { status: "recrawl_requested" });
    if (name === "submit_content") assert.deepEqual(output.lifecycle, { status: "notification_received" });
  });
}

async function withMcp(service: Service, run: (client: Client) => Promise<void>) {
  const client = new Client({ name: "fixture", version: "1" });
  const server = createMcpServer(service);
  const [a, b] = InMemoryTransport.createLinkedPair();
  try { await server.connect(a); await client.connect(b); await run(client); }
  finally { await client.close(); await server.close(); }
}

test("Bing backlink reads accept url and link across REST, CLI and MCP", async () => {
  let calls = 0;
  const service = createService(readConfig({ ...access, CACHE_TTL_SECONDS: "0" }), async request => {
    calls++;
    const target = new URL(String(request));
    assert.match(target.pathname, /GetUrlLinks$/);
    assert.equal(target.searchParams.get("siteUrl"), site);
    assert.equal(target.searchParams.get("link"), url);
    assert.equal(target.searchParams.has("url"), false);
    return Response.json({ d: [] });
  });
  const query = new URLSearchParams({ url, page: "0" });
  assert.equal((await createApp(service).request(prefix + "url_backlinks?" + query)).status, 200);
  const cli = await runCli(["bing", "url_backlinks", "--input", JSON.stringify({ link: url, page: 0 })], service);
  assert.deepEqual(JSON.parse(cli).data, []);
  await withMcp(service, async client => {
    const result = await client.callTool({ name: "bing_url_backlinks", arguments: { url, page: 0 } });
    assert.ok(!result.isError);
  });
  for (const invalid of [{}, { link: url, url: site }]) {
    await assert.rejects(service.run("bing", "default", "url_backlinks", { ...invalid, page: 0 }), code("invalid_input"));
  }
  assert.equal(calls, 3);
});

test("Bing read date formatting is opt-in and leaves the upstream request and report dates intact", async () => {
  const wcf = "/Date(1735689600000-0800)/";
  const raw = [{
    Date: wcf, Query: wcf, LastCrawlDate: "/Date(0)/", DiscoveryDate: "/Date(-1000)/",
    UpdatedDate: "2025-01-01T03:00:00+03:00", StartDate: "2024-12-31",
    InvalidDate: "/Date(invalid)/", LocalDate: "2025-01-01T00:00:00",
  }];
  const service = createService(readConfig(access), async request => {
    assert.equal(new URL(String(request)).searchParams.has("dateFormat"), false);
    return Response.json({ d: raw });
  });
  const response = await createApp(service).request(prefix + "queries?dateFormat=iso");
  assert.equal(response.status, 200);
  const pretty = await response.json();
  assert.deepEqual(pretty.data, [{
    ...raw[0], Date: "2025-01-01T00:00:00.000Z", LastCrawlDate: "1970-01-01T00:00:00.000Z",
    DiscoveryDate: "1969-12-31T23:59:59.000Z", UpdatedDate: "2025-01-01T00:00:00.000Z",
    InvalidDate: null, LocalDate: null,
  }]);
  assert.deepEqual(pretty.report.dateRange, { startDate: "2024-12-31", endDate: "2024-12-31" });
  assert.equal(pretty.report.timeZone, "-08:00");
  assert.deepEqual((await service.run("bing", "default", "queries", {})).data, raw);
});

test("Bing sitemap details format both Microsoft feed dates on request", async () => {
  const feedUrl = site + "sitemap.xml";
  const record = { Url: feedUrl, LastCrawled: "/Date(1735689600000-0800)/", Submitted: "/Date(1735776000000)/" };
  const child = { Url: site + "sitemaps/de.xml", LastCrawled: "/Date(1735689600000)/", Submitted: "/Date(-11644473600000)/" };
  const service = createService(readConfig(access), async request => {
    const target = new URL(String(request));
    assert.match(target.pathname, /GetFeedDetails$/);
    assert.equal(target.searchParams.get("feedUrl"), feedUrl);
    assert.equal(target.searchParams.has("dateFormat"), false);
    return Response.json({ d: [record, child] });
  });
  const formatted = await service.run("bing", "default", "sitemap_details", { feedUrl, dateFormat: "iso" });
  assert.deepEqual(formatted.data, [
    { ...record, LastCrawled: "2025-01-01T00:00:00.000Z", Submitted: "2025-01-02T00:00:00.000Z" },
    { ...child, LastCrawled: "2025-01-01T00:00:00.000Z", Submitted: null },
  ]);
  assert.deepEqual((await service.run("bing", "default", "sitemap_details", { feedUrl })).data, [record, child]);
});

test("site ownership and delegation codes are private to HTTP/CLI across shared cache hits", async () => {
  const record = { Url: site, ...role, AuthenticationCode: "fixture-owner", DnsVerificationCode: "fixture-dns",
    DelegatedCode: "fixture-delegate" };
  let calls = 0;
  const service = createService(readConfig(access), async () => { calls++; return Response.json({ d: [record] }); });
  await withMcp(service, async client => {
    for (const name of ["sites", "site_roles"]) {
      const output = await client.callTool({ name: "bing_" + name });
      assert.equal(output.isError, undefined);
      for (const channel of [output.content, output.structuredContent]) {
        assert.doesNotMatch(JSON.stringify(channel), /AuthenticationCode|DnsVerificationCode|DelegatedCode|fixture-owner|fixture-dns|fixture-delegate/);
        assert.ok(JSON.stringify(channel).includes(role.Email));
      }
      const cli = JSON.parse(await runCli(["bing", name], service));
      const http = await (await createApp(service).request(prefix + name)).json();
      assert.equal(cli.data[0].AuthenticationCode, record.AuthenticationCode);
      assert.equal(http.data[0].DelegatedCode, record.DelegatedCode);
      assert.equal(cli.cache, "HIT");
      assert.deepEqual(http, cli);
      assert.ok(!(await client.callTool({ name: "bing_" + name })).isError);
    }
  });
  assert.equal(calls, 2);
});

test("directory filters are typed and nested in Bing's read-only POST", async () => {
  let calls = 0;
  const service = createService(readConfig(access), async (request, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(new URL(String(request)).pathname.split("/").at(-1), "GetChildrenUrlInfo");
    assert.equal(init?.method, "POST");
    assert.deepEqual(body, { siteUrl: site, url, page: 0, filterProperties: {
      CrawlDateFilter: calls ? 1 : 0, DiscoveredDateFilter: calls ? 2 : 0,
      DocFlagsFilters: calls ? 3 : 0, HttpCodeFilters: calls ? 4 : 0,
    } });
    calls++;
    return Response.json({ d: [] });
  });
  const app = createApp(service);
  const path = prefix + "url_children?url=" + encodeURIComponent(url);
  assert.equal((await app.request(path)).status, 200);
  assert.equal((await app.request(path + "&CrawlDateFilter=1&DiscoveredDateFilter=2&DocFlagsFilters=3&HttpCodeFilters=4")).status, 200);
  assert.equal((await app.request(path + "&HttpCodeFilters=-1")).status, 400);
  assert.equal((await app.request(path + "&HttpCodeFilters=a")).status, 400);
  assert.equal(calls, 2);
});

test("site administration always requires the caller to select the property", async () => {
  const service = createService(readConfig(writable), async () => assert.fail("invalid request reached Bing"));
  for (const [name, , , fields] of cases.filter(([name]) => ["add_site", "remove_site", "verify_site", "add_site_role", "remove_site_role"].includes(name))) {
    const { siteUrl: _site, ...other } = fields;
    await assert.rejects(service.run("bing", "default", name, other), code("invalid_input"));
  }
  for (const [name, bad] of [
    ["save_crawl_settings", { crawlSettings: { CrawlRate: [256] } }],
    ["block_url", { blockedUrl: { ...blockedUrl, Spell: "unexpected" } }],
    ["add_country_setting", { settings: { ...settings, TwoLetterIsoCountryCode: "USA" } }],
    ["remove_site_role", { siteUrl: site, siteRole: { ...role, Email: "invalid" } }],
    ["submit_content", { url, httpMessage: "***" }],
    ["submit_content", { url, httpMessage: "YQ==", dynamicServing: 6 }],
  ] as const) await assert.rejects(service.run("bing", "default", name, bad), code("invalid_input"));
  for (const [name, other] of [
    ["fetch_url", { url: "https://else.example/" }],
    ["submit_content", { url: "https://else.example/", httpMessage: "YQ==" }],
    ["block_url", { blockedUrl: { ...blockedUrl, Url: "https://else.example/" } }],
  ] as const) await assert.rejects(service.run("bing", "default", name, other), code("property_mismatch"));
});

test("discovery aggregates eligible accounts and honors write and destructive switches", async () => {
  for (const [writes, deletes, count] of [[false, false, 33], [true, true, 57]] as const) {
    const config = readConfig({ ALLOW_WRITES: String(writes), ALLOW_DELETES: String(deletes),
      TEAM_BING_API_KEY: "fixture", TEAM_BING_SITE_URL: site });
    config.accounts.push({ provider: "bing", id: "team", prefix: "TEAM" });
    const service = createService(config, async () => assert.fail("unexpected provider call"));
    const app = createApp(service);
    const doc = (await (await app.request("/openapi.json")).json()).paths;
    assert.equal(Object.keys(doc).filter(p => p.startsWith("/v1/bing/")).length, count);
    assert.deepEqual(await (await app.request("/limits")).json(), limits);
    assert.ok(doc["/limits"]);
    assert.equal(service.catalog().find(p => p.provider === "bing" && p.account === "default")!.operations.length, 57);
    await withMcp(service, async client => {
      const tools = (await client.listTools()).tools.filter(t => t.name.startsWith("bing_"));
      assert.equal(tools.length, count);
      const roles = tools.find(t => t.name === "bing_site_roles")!;
      assert.ok(roles.inputSchema.properties?.siteUrl);
      assert.ok(roles.inputSchema.properties?.includeAllSubdomains);
      // The configured site must not leak into tool schemas (an absence check, not URL validation).
      assert.equal(JSON.stringify(tools).split(site).length, 1);
      if (writes) {
        const tool = tools.find(t => t.name === "bing_remove_site")!;
        assert.ok(tool.annotations?.destructiveHint);
        assert.deepEqual(tool.inputSchema.properties?.account, { type: "string", enum: ["team"] });
        assert.ok(tool.inputSchema.required?.includes("account"));
        assert.deepEqual(doc["/v1/bing/{account}/remove_site"].delete.parameters[0].schema.enum, ["team"]);
      }
    });
    if (!writes) {
      const failure = await app.request("/v1/bing/team/remove_site", json({ siteUrl: site }, "DELETE"));
      assert.equal(failure.status, 403);
    }
  }
  const service = createService(readConfig({ ...access, ALLOW_WRITES: "true" }), async () => assert.fail("forbidden write"));
  assert.ok(!openApi(service).paths["/v1/bing/{account}/block_url"]);
  assert.ok(openApi(service).paths["/v1/bing/{account}/add_site"]);
  await assert.rejects(service.run("bing", "default", "block_url", { blockedUrl }), code("writes_disabled"));
});

test("content quota is fresh, separate from URL quota, and an ambiguous send is never retried", async () => {
  const calls: string[] = [];
  let monthly = 0;
  const service = createService(readConfig(writable), async request => {
    const method = new URL(String(request)).pathname.split("/").at(-1)!;
    calls.push(method);
    if (method === "GetContentSubmissionQuota") return Response.json({ d: { DailyQuota: 50, MonthlyQuota: monthly } });
    throw new Error("disconnected");
  });
  const input = { url, httpMessage: "YQ==" };
  await assert.rejects(service.run("bing", "default", "submit_content", input), code("bing_quota"));
  monthly = 1;
  await assert.rejects(service.run("bing", "default", "submit_content", input), code("bing_unreachable"));
  assert.deepEqual(calls, ["GetContentSubmissionQuota", "GetContentSubmissionQuota", "SubmitContent"]);
});

test("content accepts the exact combined 10 MiB decoded boundary over HTTP, CLI file and MCP", async () => {
  let sent = 0;
  const service = createService(readConfig(writable), async request => {
    if (String(request).includes("GetContentSubmissionQuota")) return Response.json({ d: { DailyQuota: 1 } });
    sent++;
    return new Response(null, { status: 200 });
  });
  const input = { url, httpMessage: Buffer.alloc(limits.maxContentBytes - 1, 65).toString("base64"), structuredData: "YQ==" };
  const fileDir = await mkdtemp(join(tmpdir(), "bing-content-"));
  try {
    const app = createApp(service);
    assert.equal((await app.request(prefix + "submit_content", json(input))).status, 200);
    const file = join(fileDir, "content.json");
    await writeFile(file, JSON.stringify(input));
    assert.equal(JSON.parse(await runCli(["bing", "submit_content", "--file", file], service)).operation, "submit_content");
    await withMcp(service, async client => {
      assert.ok(!(await client.callTool({ name: "bing_submit_content", arguments: input })).isError);
    });
    const over = { ...input, structuredData: "YWI=" };
    assert.equal((await app.request(prefix + "submit_content", json(over))).status, 400);
    assert.equal((await app.request(prefix + "submit_url", json(input))).status, 413);
    await assert.rejects(runCli(["bing", "submit_url", "--file", file], service), code("body_too_large"));
    assert.equal((await app.request(prefix + "submit_content", {
      ...json({}), headers: { "Content-Type": "application/json", "Content-Length": String(CONTENT_JSON_BYTES + 1) },
    })).status, 413);
    assert.equal(sent, 3);
  } finally { await rm(fileDir, { recursive: true, force: true }); }
});

test("mixed CLI batches reserve extra bytes only for Bing content", async () => {
  const service = createService(readConfig(writable), async request => String(request).includes("GetContentSubmissionQuota") ? Response.json({ d: { DailyQuota: 1 } }) : Response.json({ d: [] }));
  const ordinary = { provider: "bing", operation: "sites" };
  const content = { provider: "bing", operation: "submit_content", input: { url, httpMessage: Buffer.alloc(DEFAULT_JSON_BYTES).toString("base64") } };
  const output = JSON.parse(await runCli(["batch", "--input", JSON.stringify([ordinary, content])], service));
  assert.deepEqual(output.results.map((row: { ok: boolean }) => row.ok), [true, true]);
  const bad = { ...ordinary, input: { excess: "a".repeat(DEFAULT_JSON_BYTES) } };
  await assert.rejects(runCli(["batch", "--input", JSON.stringify([bad, content])], service), code("body_too_large"));
});

test("compiled CLI reads JSON from stdin for single and parallel requests", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gateway-stdin-"));
  const main = join(process.cwd(), "dist/src/cli.js");
  const run = (args: string[], data: string) => new Promise<{ stdout: string; stderr: string; status: number | null }>((ok, fail) => {
    const proc = spawn(process.execPath, [main, ...args], { cwd: dir, env: { ENV_FILE: join(dir, "settings.env") } });
    let stdout = "", stderr = "";
    proc.stdout.on("data", c => { stdout += c; });
    proc.stderr.on("data", c => { stderr += c; });
    proc.on("error", fail);
    proc.on("close", status => ok({ stdout, stderr, status }));
    proc.stdin.end(data);
  });
  try {
    await writeFile(join(dir, "settings.env"), "BAIDU_SITE=" + site + "\nBAIDU_TOKEN=fixture-token\n");
    const valid = await run(["baidu", "quota", "--file", "-"], "\uFEFF{}");
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(JSON.parse(valid.stdout).operation, "quota");
    const batch = await run(["batch", "--file", "-"], JSON.stringify([{ provider: "baidu", operation: "quota" }]));
    assert.equal(batch.status, 0, batch.stderr);
    assert.equal(JSON.parse(batch.stdout).results[0].ok, true);
    const invalid = await run(["bing", "sites", "--file", "-"], "{");
    assert.equal(invalid.status, 1);
    assert.equal(JSON.parse(invalid.stderr).error.code, "invalid_json");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
