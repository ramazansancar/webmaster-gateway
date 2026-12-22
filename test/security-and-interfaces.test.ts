import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { runCli } from "../src/cli.js";
import { readConfig } from "../src/config.js";
import { GatewayError } from "../src/core.js";
import { createApp } from "../src/http.js";
import { createMcpServer } from "../src/mcp.js";
import { createPublicFetch, publicAddress } from "../src/public-web.js";
import { createService, version } from "../src/runtime.js";
import { parseSitemap } from "../src/providers/seo/index.js";

const site = "https://example.com/";
const local = "http://127.0.0.1:8787";
const liveHost = "http://gateway.example.com";
const token = "separate-gateway-token-fixture-1234567890";
const ns = "http://www.sitemaps.org/schemas/sitemap/0.9";
const xml = '<urlset xmlns="' + ns + '"><url><loc>' + site + 'a?x=1&amp;y=2</loc></url></urlset>';
const json = { "Content-Type": "application/json" };
const run = promisify(execFile);
const code = (expected: string) => (error: unknown) => error instanceof GatewayError && error.code === expected;

test("HTTP lists providers and OpenAPI exposes operation-specific contracts", async () => {
  const service = createService(readConfig({}));
  const app = createApp(service);
  const list = await app.request(local + "/providers");
  assert.equal(list.status, 200);
  const catalog = await list.json() as { providers: { provider: string; state: string }[] };
  assert.deepEqual(catalog.providers.map(item => item.provider).sort(),
    ["baidu", "bing", "google", "google_indexing", "indexnow", "naver", "seo", "seznam", "yandex"]);
  assert.equal(catalog.providers.find(item => item.provider === "google_indexing")?.state, "disabled");
  assert.equal(list.headers.get("Cache-Control"), "no-store");
  const doc = await (await app.request(local + "/openapi.json")).json();
  assert.equal(doc.openapi, "3.1.0");
  assert.equal(doc.paths["/v1/google/{account}/analytics"].post.operationId, "google_analytics");
  assert.ok(doc.paths["/v1/google/{account}/analytics"].post.requestBody.content["application/json"].schema.properties.filterLists);
  assert.equal(doc.paths["/v1/bing/{account}/remove_sitemap"], undefined);
  assert.ok(doc.paths["/limits"].get);
});

test("HTTP, CLI and MCP share inputs and envelopes for a Bing site read", async () => {
  let calls = 0;
  const service = createService(readConfig({ BING_API_KEY: "fixture-bing" }), async (_url, _options) => {
    calls++;
    return Response.json({ d: [{ Url: site }] });
  });
  const http = await createApp(service).request(local + "/v1/bing/default/sites");
  const cli = JSON.parse(await runCli(["bing", "sites"], service));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const mcp = createMcpServer(service);
  const client = new Client({ name: "fixture", version: "0.1.0" });
  try {
    await mcp.connect(a);
    await client.connect(b);
    const tools = await client.listTools();
    assert.ok(tools.tools.find(item => item.name === "bing_sites")?.annotations?.readOnlyHint);
    assert.ok(!tools.tools.some(item => item.name === "bing_submit_url"));
    const result = await client.callTool({ name: "bing_sites" });
    const body = await http.json();
    assert.equal(http.status, 200);
    assert.equal(body.provider, "bing");
    assert.deepEqual({ ...body, cache: "HIT" }, cli);
    assert.deepEqual(result.structuredContent, cli);
    assert.equal(calls, 1);
    const malformed = await client.callTool({ name: "bing_sites", arguments: { apiKey: "fixture" } });
    assert.equal(malformed.isError, true);
    const write = await client.callTool({ name: "bing_submit_url", arguments: { siteUrl: site, url: site + "a" } });
    assert.equal(write.isError, true);
  } finally { await client.close(); await mcp.close(); }
});

test("compiled CLI and actual stdio process negotiate MCP with clean stdout", async () => {
  const startDir = await mkdtemp(join(tmpdir(), "webmaster-mcp-"));
  const appDir = process.cwd();
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(appDir, "dist/src/cli.js"), "mcp"], cwd: startDir });
  const client = new Client({ name: "stdio-fixture", version: "0.1.0" });
  try {
    const { stdout, stderr } = await run(process.execPath, [join(appDir, "dist/src/cli.js"), "providers"], { cwd: startDir });
    assert.equal(stderr, "");
    assert.ok(JSON.parse(stdout).providers.length > 5);
    await client.connect(transport);
    const result = await client.callTool({ name: "providers" });
    assert.ok(Object.hasOwn(result.structuredContent ?? {}, "providers"));
    const invalid = await client.callTool({ name: "providers", arguments: { bogus: true } });
    assert.equal(invalid.isError, true);
  } finally { await client.close(); await rm(startDir, { recursive: true, force: true }); }
});

test("independent account prefixes preserve distinct responses and cache keys", async () => {
  const directory = await mkdtemp(join(tmpdir(), "webmaster-accounts-"));
  try {
    const file = join(directory, "accounts.json");
    await writeFile(file, JSON.stringify([{ provider: "bing", id: "second", prefix: "SECOND" }]));
    const service = createService(readConfig({ ACCOUNTS_FILE: file, BING_API_KEY: "fixture-main", SECOND_BING_API_KEY: "fixture-second" }),
      async target => {
        const key = new URL(String(target)).searchParams.get("apikey");
        return Response.json({ d: [{ Url: key === "fixture-main" ? site : "https://example.org/" }] });
      });
    const app = createApp(service);
    const one = await (await app.request(local + "/v1/bing/default/sites")).json();
    const two = JSON.parse(await runCli(["bing", "sites", "--account", "second"], service));
    assert.equal(one.account, "default");
    assert.equal(two.account, "second");
    assert.notDeepEqual(one.data, two.data);
    assert.equal(service.catalog().find(row => row.provider === "bing" && row.account === "second")?.connection, "verified");
    await writeFile(file, JSON.stringify([{ provider: "bing", id: "default", prefix: "SECOND" }]));
    assert.throws(() => readConfig({ ACCOUNTS_FILE: file }), code("invalid_configuration"));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("HTTP rejects network binds without a distinct gateway token, including provider token reuse", () => {
  for (const host of ["0.0.0.0", "::", "192.0.2.10"]) {
    assert.throws(() => createApp(createService(readConfig({ HOST: host }))), code("service_token_required"));
  }
  assert.throws(() => createApp(createService(readConfig({ HOST: "0.0.0.0", API_TOKEN: token, BING_API_KEY: token }))), code("invalid_service_token"));
  assert.throws(() => createApp(createService(readConfig({ ALLOWED_HOSTS: "gateway.example.com" }))), code("service_token_required"));
});

test("HTTP default Host and Origin guards block DNS rebinding and hostile origins", async () => {
  const app = createApp(createService(readConfig({})));
  for (const [target, headers] of [
    ["http://outside.example.com/providers", {}],
    [local + "/providers", { Host: "outside.example.com" }],
    [local + "/providers", { Origin: "null" }],
    [local + "/providers", { Origin: "https://outside.example.com" }],
    [local + "/providers", { Origin: local + ".example.com" }],
  ] as [string, Record<string, string>][]) {
    assert.equal((await app.request(target, { headers })).status, 403);
  }
  assert.equal((await app.request(local + "/providers", { headers: { Origin: local } })).status, 200);
});

test("HTTP requires bearer auth for network requests and never exposes secrets in catalog", async () => {
  const app = createApp(createService(readConfig({ HOST: "0.0.0.0", API_TOKEN: token, ALLOWED_HOSTS: "gateway.example.com", BING_API_KEY: "provider-fixture-secret" })));
  assert.equal((await app.request(liveHost + "/health")).status, 200);
  const unauth = await app.request(liveHost + "/providers", { headers: { Authorization: "Bearer provider-fixture-secret" } });
  assert.equal(unauth.status, 401);
  assert.equal(unauth.headers.get("WWW-Authenticate"), "Bearer");
  // Prefixes, extensions and a different token of the same length are all rejected.
  for (const wrong of [token.slice(0, -1), token + "x", token.slice(0, -1) + "#", "x".repeat(512)]) {
    assert.equal((await app.request(liveHost + "/providers", { headers: { Authorization: "Bearer " + wrong } })).status, 401, wrong);
  }
  const auth = await app.request(liveHost + "/providers", { headers: { Authorization: "Bearer " + token } });
  assert.equal(auth.status, 200);
  assert.doesNotMatch(await auth.text(), /provider-fixture-secret|separate-gateway-token/);
});

test("HTTP enforces method, JSON type, field validation, duplicates and body size", async () => {
  const app = createApp(createService(readConfig({ BING_API_KEY: "fixture", GOOGLE_ACCESS_TOKEN: "fixture" }),
    async () => Response.json({ d: [] })));
  const route = local + "/v1/google/default/analytics";
  const bing = local + "/v1/bing/default/backlink_counts?siteUrl=https%3A%2F%2Fexample.com%2F";
  assert.equal((await app.request(route)).status, 405);
  assert.equal((await app.request(route, { method: "POST", body: "{}" })).status, 415);
  assert.equal((await app.request(route, { method: "POST", headers: json, body: "{" })).status, 400);
  assert.equal((await app.request(route, { method: "POST", headers: json, body: '{"__proto__":{"polluted":true}}' })).status, 400);
  assert.equal(Object.hasOwn({}, "polluted"), false);
  assert.equal((await app.request(route, {
    method: "POST", headers: { ...json, "Content-Length": "4500000" }, body: "{}",
  })).status, 413);
  assert.equal((await app.request(bing + "&page=2&page=3")).status, 400);
  assert.equal((await app.request(bing + "&page=bad")).status, 400);
  assert.equal((await app.request(bing + "&page=2")).status, 200);
});

test("streamed HTTP body limits do not rely on Content-Length", async () => {
  const app = createApp(createService(readConfig({ GOOGLE_ACCESS_TOKEN: "fixture" })));
  const bytes = new Uint8Array(4 * 1024 * 1024 + 1);
  const response = await app.request(local + "/v1/google/default/analytics", { method: "POST", headers: json, body: bytes });
  assert.equal(response.status, 413);
});

test("upstream diagnostics are sanitized without affecting other providers", async () => {
  const service = createService(readConfig({ BING_API_KEY: "fixture", GOOGLE_ACCESS_TOKEN: "fixture" }), async url => {
    const { hostname } = new URL(String(url));
    if (hostname === "bing.com" || hostname.endsWith(".bing.com")) return Response.json({ ErrorCode: 3, Message: "upstream-secret-fixture" }, { status: 400 });
    return Response.json({ siteEntry: [] });
  });
  const app = createApp(service);
  const failure = await app.request(local + "/v1/bing/default/sites");
  assert.equal(failure.status, 502);
  assert.doesNotMatch(await failure.text(), /upstream-secret-fixture/);
  assert.equal((await app.request(local + "/v1/google/default/sites")).status, 200);
  assert.equal(service.catalog().find(row => row.provider === "bing")?.connection, "upstream_error");
  assert.equal(service.catalog().find(row => row.provider === "google")?.connection, "verified");
});

test("failed writes invalidate cached and concurrent reads without caching stale results", async () => {
  let calls = 0;
  let release!: (value: Response) => void;
  const pending = new Promise<Response>(resolve => { release = resolve; });
  const service = createService(readConfig({ BING_API_KEY: "fixture", BING_SITE_URL: site, ALLOW_WRITES: "true" }),
    async target => {
      if (String(target).includes("SubmitFeed")) throw new Error("connection dropped");
      if (++calls === 1) return pending;
      return Response.json({ d: ["fresh"] });
    });
  const first = service.run("bing", "default", "sitemaps", {});
  await assert.rejects(service.run("bing", "default", "submit_sitemap", { feedUrl: site + "a.xml" }), code("bing_unreachable"));
  release(Response.json({ d: ["stale"] }));
  assert.deepEqual((await first).data, ["stale"]);
  assert.deepEqual((await service.run("bing", "default", "sitemaps", {})).data, ["fresh"]);
  assert.equal(calls, 2);
});

test("IP policy rejects private, loopback, reserved, mapped and transition addresses", () => {
  for (const address of ["0.0.0.0", "127.0.0.1", "10.1.1.1", "100.64.0.1", "169.254.169.254", "192.168.2.1",
    "224.0.0.1", "::", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "64:ff9b::7f00:1", "2002:7f00:1::1", "3fff::1"]) {
    assert.equal(publicAddress(address), false, address);
  }
  assert.equal(publicAddress("8.8.8.8"), true);
  assert.equal(publicAddress("2606:4700:4700::1111"), true);
});

test("public fetch pins validated DNS, rejecting mixed addresses and private redirects", async () => {
  let calls = 0;
  const publicFetch = createPublicFetch(async hostname => hostname === "example.com"
    ? [{ address: "8.8.8.8", family: 4 }]
    : [{ address: "8.8.8.8", family: 4 }, { address: "127.0.0.1", family: 4 }],
  async (url, resolved) => {
    calls++;
    assert.equal(resolved.address, "8.8.8.8");
    assert.equal(url.hostname, "example.com");
    return { url: url.href, status: 302, headers: new Headers({ Location: "http://0x7f000001/" }), bytes: Buffer.alloc(0) };
  });
  await assert.rejects(publicFetch("http://example.com/"), code("unsafe_target"));
  await assert.rejects(publicFetch("http://mixed.example.com/"), code("unsafe_target"));
  await assert.rejects(publicFetch("http://2130706433/"), code("unsafe_target"));
  await assert.rejects(publicFetch("https://example.com:1234/"), code("unsafe_target"));
  await assert.rejects(publicFetch("http://username@example.com/"), code("unsafe_target"));
  await assert.rejects(publicFetch("https://[::ffff:127.0.0.1]/"), code("unsafe_target"));
  assert.equal(calls, 1);
});

test("SEO URL checks report followed HTTP redirects in order", async () => {
  const checked: string[] = [];
  const replies = [
    { status: 308, location: "https://www.example.com/" },
    { status: 302, location: "/home#top" },
    { status: 200, location: "" },
  ];
  const publicFetch = createPublicFetch(async hostname => {
    checked.push(hostname);
    return [{ address: "8.8.8.8", family: 4 }];
  }, async url => {
    const reply = replies.shift();
    assert.ok(reply);
    return { url: url.href, status: reply.status,
      headers: new Headers(reply.location ? { Location: reply.location } : {}), bytes: Buffer.alloc(0) };
  });
  const service = createService(readConfig({}), fetch, publicFetch);
  const result = await service.run("seo", "default", "url_check", { url: site });
  assert.deepEqual(checked, ["example.com", "www.example.com", "www.example.com"]);
  assert.deepEqual(result.data, {
    requestedUrl: site, finalUrl: "https://www.example.com/home", status: 200,
    redirects: [
      { from: site, status: 308, to: "https://www.example.com/" },
      { from: "https://www.example.com/", status: 302, to: "https://www.example.com/home" },
    ],
    canonical: [], hreflang: [], robotsMeta: [], xRobotsTag: null, noindexDirectiveFound: false,
  });
});

test("sitemaps accept gzip, preserve decoded entities and reject DTD, malformed XML and missing locations", () => {
  assert.deepEqual(parseSitemap(gzipSync(xml)).locations, [site + "a?x=1&y=2"]);
  for (const input of [
    '<!DOCTYPE urlset [<!ENTITY injected "private">]>' + xml, "<urlset>", '<urlset xmlns="' + ns + '"><url/></urlset>',
    '<urlset xmlns="' + ns + '"><url><loc>file:///etc/passwd</loc></url></urlset>',
    '<urlset xmlns="' + ns + '"><url><loc>' + site + '</loc><loc>' + site + '</loc></url></urlset>',
    '<urlset xmlns="urn:unrelated"><url><loc>' + site + '</loc></url></urlset>',
  ]) assert.throws(() => parseSitemap(Buffer.from(input)), code("invalid_sitemap"));
});

test("technical SEO reads HTTP, canonical, noindex, hreflang and robots, ignoring document assets", async () => {
  const robotsText = ["Disallow: /outside", "User-agent: *", "# comment", "User-agent: OtherBot",
    "Disallow: /secret", "Sitemap: " + site + "sitemap.xml", "Allow: /secret/public", "",
    "User-agent: Bingbot", "Disallow:", "User-agent: EmptyBot"].join("\r\n");
  const service = createService(readConfig({}), async () => { assert.fail("unexpected provider call"); }, async url => ({
    url, status: 200, headers: new Headers({ "Content-Type": "text/html", "X-Robots-Tag": "googlebot: noindex",
      Link: "</api>; rel=canonical, </fr>; rel=alternate; hreflang=fr" }),
    bytes: Buffer.from(url.endsWith("robots.txt") ? robotsText
      : '<head><base href="/v1/"><link rel="canonical" href="page"><link rel="alternate" hreflang="tr" href="/tr">' +
        '<meta name="robots" content="nofollow,noindex"><script src="http://localhost/private"></script></head>'),
  }));
  const audit = await service.run("seo", "default", "url_check", { url: site });
  const data = audit.data as { canonical: string[]; hreflang: unknown[]; noindexDirectiveFound: boolean; status: number };
  assert.deepEqual(data.canonical, [site + "v1/page", site + "api"]);
  assert.equal(data.hreflang.length, 2);
  assert.equal(data.noindexDirectiveFound, true);
  assert.equal(data.status, 200);
  const robots = await service.run("seo", "default", "robots", { url: site });
  const parsed = robots.data as { sitemaps: string[]; rules: unknown[]; groups: unknown[] };
  assert.deepEqual(parsed.sitemaps, [site + "sitemap.xml"]);
  assert.equal(parsed.rules.length, 9);
  assert.deepEqual(parsed.groups, [
    { userAgents: ["*", "OtherBot"], rules: [{ field: "disallow", value: "/secret" }, { field: "allow", value: "/secret/public" }] },
    { userAgents: ["Bingbot"], rules: [{ field: "disallow", value: "" }] },
    { userAgents: ["EmptyBot"], rules: [] },
  ]);
});

test("technical SEO walks same-origin sitemap indexes, deduplicates and reports partial errors", async () => {
  const visited: string[] = [];
  const service = createService(readConfig({}), fetch, async url => {
    visited.push(url);
    const index = '<sitemapindex xmlns="' + ns + '">' +
      ["good.xml", "bad.xml", "index.xml"].map(file => "<sitemap><loc>" + site + file + "</loc></sitemap>").join("") +
      "<sitemap><loc>http://127.0.0.1/private.xml</loc></sitemap></sitemapindex>";
    return { url, status: url.endsWith("bad.xml") ? 404 : 200, headers: new Headers(),
      bytes: Buffer.from(url.endsWith("index.xml") ? index : xml) };
  });
  const out = await service.run("seo", "default", "sitemap", { url: site + "index.xml" });
  const data = out.data as { urls: string[]; errors: { code: string }[] };
  assert.deepEqual(data.urls, [site + "a?x=1&y=2"]);
  assert.deepEqual(data.errors.map(error => error.code), ["cross_origin_sitemap", "sitemap_http_error"]);
  assert.deepEqual(visited, [site + "index.xml", site + "good.xml", site + "bad.xml"]);
});

test("compiled CLI resolves relative credential settings against ENV_FILE", async () => {
  const configDir = await mkdtemp(join(tmpdir(), "webmaster-env-"));
  const otherDir = await mkdtemp(join(tmpdir(), "webmaster-cwd-"));
  try {
    const envFile = join(configDir, ".env");
    await writeFile(envFile, "ACCOUNTS_FILE=accounts.json\n");
    await writeFile(join(configDir, "accounts.json"), '\uFEFF[{"provider":"bing","id":"fixture","prefix":"FIXTURE"}]\n');
    const { stdout, stderr } = await run(process.execPath, [join(process.cwd(), "dist/src/cli.js"), "providers"], {
      cwd: otherDir, env: { ...process.env, ENV_FILE: envFile },
    });
    assert.equal(stderr, "");
    assert.ok(JSON.parse(stdout).providers.some((row: { account: string }) => row.account === "fixture"));
  } finally {
    await rm(configDir, { recursive: true, force: true });
    await rm(otherDir, { recursive: true, force: true });
  }
});

test("compiled CLI runs when started through a linked bin path", async t => {
  const linkDir = await mkdtemp(join(tmpdir(), "webmaster-bin-"));
  try {
    const link = join(linkDir, "webmaster-gateway");
    try { await symlink(join(process.cwd(), "dist/src/cli.js"), link); }
    catch { t.skip("symbolic links are not available to this user"); return; }
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "ENV_FILE"));
    const { stdout, stderr } = await run(process.execPath, [link, "providers"], { cwd: linkDir, env });
    assert.equal(stderr, "");
    assert.ok(Array.isArray(JSON.parse(stdout).providers));
    await assert.rejects(run(process.execPath, [link, "serve", "--port", "1"], { cwd: linkDir, env }),
      (error: { code?: number; stderr?: string }) => error.code === 1 && /invalid_arguments/.test(error.stderr ?? ""));
  } finally {
    await rm(linkDir, { recursive: true, force: true });
  }
});

test("reported gateway version matches package.json", async () => {
  const { version: published } = JSON.parse(await readFile(join(process.cwd(), "package.json"), "utf8")) as { version: string };
  assert.equal(version, published);
});
