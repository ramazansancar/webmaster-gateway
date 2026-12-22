import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, mock, test } from "node:test";
import { readConfig } from "../src/config.js";
import { GatewayError, Quota } from "../src/core.js";
import { createService } from "../src/runtime.js";
import { BingClient } from "../src/providers/bing/client.js";
import { operations } from "../src/providers/bing/operations.js";
import { indexingEligibility } from "../src/providers/seo/index.js";
import type { Env } from "../src/config.js";
import type { Fetcher } from "../src/core.js";
import type { PublicFetch } from "../src/public-web.js";

before(() => mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-06T10:00:00Z") }));
after(() => mock.timers.reset());

const site = "https://example.com/";
const job = site + "jobs/1";
const hostId = "https:example.com:443";
const taskId = "c7fe80c0-36e3-11e6-8b2d-df96aa592c0a";
const googleEnv = { GOOGLE_ACCESS_TOKEN: "fixture-google", GOOGLE_SITE_URL: site, CACHE_TTL_SECONDS: "0" };
const googleOAuthEnv = {
  GOOGLE_CLIENT_ID: "fixture-client", GOOGLE_CLIENT_SECRET: "fixture-secret",
  GOOGLE_REFRESH_TOKEN: "fixture-refresh", CACHE_TTL_SECONDS: "0",
};
const googleTokenEndpoint = "https://oauth2.googleapis.com/token";
const yandexEnv = { YANDEX_ACCESS_TOKEN: "fixture-yandex" };
const code = (expected: string) => (error: unknown) => error instanceof GatewayError && error.code === expected;
const noRequests: Fetcher = async () => { assert.fail("unexpected upstream request"); };
const keyBody = "example-test-key";
const page = (html: string, status = 200): PublicFetch => async url => ({
  url, status, headers: new Headers({ "Content-Type": "text/html; charset=utf-8" }), bytes: Buffer.from(html),
});
const ld = (data: object) => '<script type="application/ld+json">' + JSON.stringify({ "@context": "https://schema.org", ...data }) + '</script>';
const jobLd = ld({ "@type": "JobPosting", title: "Developer", description: "<p>Build a website.</p>",
  datePosted: "2026-04-01", hiringOrganization: { name: "Example" }, jobLocation: { address: { addressCountry: "US" } } });
const validPeriod = { startDate: "2026-03-01", endDate: "2026-03-03" };

function harness(env: Env, fetcher: Fetcher = noRequests, publicFetch?: PublicFetch) {
  return createService(readConfig(env), fetcher, publicFetch);
}

test("Google lists distinct domain and URL-prefix property IDs", async () => {
  const service = harness(googleEnv, async (target, init) => {
    assert.match(String(target), /webmasters\/v3\/sites$/);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture-google");
    return Response.json({ siteEntry: [
      { siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" },
      { siteUrl: site, permissionLevel: "siteFullUser" },
    ] });
  });
  const response = await service.run("google", "default", "sites", {});
  assert.deepEqual((response.data as { propertyId: string }[]).map(item => item.propertyId), ["sc-domain:example.com", site]);
});

test("Google OAuth shares in-flight refreshes and replaces the bearer before expiry", async t => {
  const start = Date.now();
  let now = start;
  t.mock.method(Date, "now", () => now);
  let exchanges = 0;
  const bearers: (string | null)[] = [];
  const service = harness(googleOAuthEnv, async (target, init) => {
    if (String(target) === googleTokenEndpoint) {
      assert.equal(init?.method, "POST");
      assert.ok(init?.body instanceof URLSearchParams);
      assert.deepEqual(Object.fromEntries(init.body), {
        grant_type: "refresh_token", client_id: "fixture-client",
        client_secret: "fixture-secret", refresh_token: "fixture-refresh",
      });
      return Response.json({ access_token: "fixture-access-" + ++exchanges, expires_in: 60 });
    }
    assert.match(String(target), /webmasters\/v3\/sites$/);
    bearers.push(new Headers(init?.headers).get("authorization"));
    return Response.json({ siteEntry: [] });
  });
  const readSites = () => service.run("google", "default", "sites", {});

  await Promise.all([readSites(), readSites()]);
  now = start + 53_999;
  await readSites();
  assert.equal(exchanges, 1);
  now = start + 54_000;
  await Promise.all([readSites(), readSites()]);

  assert.equal(exchanges, 2);
  assert.deepEqual(bearers, [
    "Bearer fixture-access-1", "Bearer fixture-access-1", "Bearer fixture-access-1",
    "Bearer fixture-access-2", "Bearer fixture-access-2",
  ]);
});

test("Google OAuth sanitizes a failed exchange and allows a later read to retry", async () => {
  let exchanges = 0;
  const service = harness(googleOAuthEnv, async (target, init) => {
    if (String(target) === googleTokenEndpoint) {
      if (++exchanges === 1) {
        return Response.json({ error: "invalid_grant", error_description: "fixture private diagnostic" }, { status: 400 });
      }
      return Response.json({ access_token: "fixture-recovered", expires_in: 60 });
    }
    assert.match(String(target), /webmasters\/v3\/sites$/);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture-recovered");
    return Response.json({ siteEntry: [] });
  });
  const readSites = () => service.run("google", "default", "sites", {});

  await assert.rejects(readSites(), {
    code: "google_auth", status: 502, message: "Google OAuth token exchange failed.",
  });
  assert.deepEqual((await readSites()).data, []);
  assert.equal(exchanges, 2);
});

test("Google service accounts sign separate assertions for Search Console and Indexing", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const email = "fixture@example.com";
  const directory = await mkdtemp(join(tmpdir(), "webmaster-google-auth-"));
  try {
    const file = join(directory, "account.json");
    await writeFile(file, JSON.stringify({
      client_email: email, private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    }));
    const scopes = ["https://www.googleapis.com/auth/webmasters.readonly", "https://www.googleapis.com/auth/indexing"];
    let exchanges = 0;
    const service = harness({
      GOOGLE_SERVICE_ACCOUNT_FILE: file, ENABLE_GOOGLE_INDEXING: "true", GOOGLE_SITE_URL: site,
    }, async (target, init) => {
      if (String(target) === googleTokenEndpoint) {
        assert.equal(init?.method, "POST");
        assert.ok(init?.body instanceof URLSearchParams);
        assert.equal(init.body.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
        const [header, claims, signature, extra] = init.body.get("assertion")?.split(".") ?? [];
        assert.ok(header && claims && signature && extra === undefined);
        assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), { alg: "RS256", typ: "JWT" });
        const issued = Math.floor(Date.now() / 1000);
        assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), {
          iss: email, scope: scopes[exchanges], aud: googleTokenEndpoint, iat: issued, exp: issued + 3600,
        });
        assert.ok(verify("RSA-SHA256", Buffer.from(header + "." + claims), publicKey, Buffer.from(signature, "base64url")));
        return Response.json({ access_token: "fixture-service-" + ++exchanges, expires_in: 3600 });
      }
      const url = new URL(String(target));
      const bearer = new Headers(init?.headers).get("authorization");
      if (url.pathname === "/webmasters/v3/sites") {
        assert.equal(bearer, "Bearer fixture-service-1");
        return Response.json({ siteEntry: [] });
      }
      assert.equal(url.origin + url.pathname, "https://indexing.googleapis.com/v3/urlNotifications/metadata");
      assert.equal(url.searchParams.get("url"), job);
      assert.equal(bearer, "Bearer fixture-service-2");
      return Response.json({ url: job });
    });

    assert.deepEqual((await service.run("google", "default", "sites", {})).data, []);
    assert.deepEqual((await service.run("google_indexing", "default", "metadata", { url: job })).data, { url: job });
    assert.equal(exchanges, 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Google Analytics forwards new options and legacy filters, paginates and computes weighted metrics", async () => {
  let calls = 0;
  const service = harness(googleEnv, async (_target, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.type, "webMultimodal");
    assert.deepEqual(body.dimensions, ["brandedClassification"]);
    assert.equal(body.dimensionFilterGroups[0].filters[0].expression, "https://example.com/a");
    assert.deepEqual(body.dimensionFilterGroups[0].filterLists,
      [{ dimension: "device", expressions: ["MOBILE", "TABLET"] }]);
    assert.equal(body.startRow, calls++);
    return Response.json({ responseAggregationType: "byProperty", rows: calls < 3 ? [{
      keys: [calls === 1 ? "BRANDED" : "NON_BRANDED"], clicks: calls === 1 ? 1 : 2,
      impressions: calls === 1 ? 100 : 20, ctr: 0.02, position: calls === 1 ? 2 : 8,
    }] : [] });
  });
  const result = await service.run("google", "default", "analytics", {
    ...validPeriod, dimensions: ["brandedClassification"], type: "webMultimodal", rowLimit: 1,
    filter: ["page:contains:https://example.com/a"], filterLists: [{ dimension: "device", expressions: ["MOBILE", "TABLET"] }],
  });
  const data = result.data as { rows: unknown[]; totals: { position: number; ctr: number }; truncated: boolean };
  assert.equal(calls, 3);
  assert.equal(data.rows.length, 2);
  assert.equal(data.totals.position, 3);
  assert.equal(data.totals.ctr, 3 / 120);
  assert.equal(data.truncated, false);
  assert.equal(result.report?.timeZone, "America/Los_Angeles");
});

test("Google Analytics preserves missing metrics and reports missing eligibility", async () => {
  const service = harness(googleEnv, async () => Response.json({}));
  const reply = await service.run("google", "default", "analytics", { ...validPeriod, dimensions: ["brandedClassification"] });
  assert.equal(reply.report?.missingDataReason, "no_rows_returned_property_eligibility_or_query_volume");
  assert.equal((reply.data as { totals: { impressions: unknown } }).totals.impressions, null);
});

test("Google Analytics distinguishes exact limits from omitted rows", async () => {
  for (const available of [3, 4]) {
    const rows = Array.from({ length: available }, (_, index) => ({ keys: ["row-" + index], clicks: 1 }));
    for (const rowLimit of [3, 25_000]) {
      const requests: [number, number][] = [];
      const service = harness(googleEnv, async (_target, init) => {
        const { startRow, rowLimit: size } = JSON.parse(String(init?.body));
        requests.push([startRow, size]);
        return Response.json({ rows: rows.slice(startRow, startRow + size) });
      });
      const { data } = await service.run("google", "default", "analytics", { ...validPeriod, rowLimit, limit: 3 });
      assert.deepEqual(requests, rowLimit === 3 ? [[0, 3], [3, 1]] : [[0, 4]]);
      const result = data as { rows: unknown[]; totals: { clicks: number }; truncated: boolean; nextStartRow: number | null };
      assert.equal(result.rows.length, 3);
      assert.equal(result.totals.clicks, 3);
      assert.equal(result.truncated, available > 3);
      assert.equal(result.nextStartRow, available > 3 ? 3 : null);
    }
  }
});

const invalidAnalytics = [
  { dimensions: ["date", "date"] },
  { dimensions: ["searchAppearance", "date"] },
  { dimensions: ["hour"] },
  { dimensions: ["brandedClassification"], filter: ["query:equals:test"] },
  { filter: ["brandedClassification:contains:BRANDED"] },
  { filter: ["device:equals:MOBILE"], filterLists: [{ dimension: "device", expressions: ["MOBILE"] }] },
  { aggregationType: "byProperty", dimensions: ["page"] },
  { aggregationType: "byNewsShowcasePanel" },
  { startDate: "2026-03-05", endDate: "2026-03-02" },
  { filter: ["incomplete"] },
];
for (const [i, input] of invalidAnalytics.entries()) {
  test("Google Analytics rejects invalid provider combination " + (i + 1), async () => {
    await assert.rejects(harness(googleEnv).run("google", "default", "analytics", { ...validPeriod, ...input }), code("invalid_analytics"));
  });
}

test("Google comparison keeps unreported rows null and computes compatible deltas", async () => {
  const service = harness(googleEnv, async (_target, init) => {
    const before = JSON.parse(String(init?.body)).startDate !== validPeriod.startDate;
    return Response.json({ responseAggregationType: "byProperty",
      rows: [{ keys: ["shared"], clicks: before ? 1 : 3, impressions: 10, position: before ? 8 : 3, ctr: 0.1 },
        { keys: [before ? "old" : "new"], clicks: 5, impressions: 100, ctr: 0.05, position: 3 }] });
  });
  const result = await service.run("google", "default", "compare", { ...validPeriod });
  const { rows } = result.data as { rows: { keys: string[]; previous: unknown; current: unknown; delta: { position: number } | null }[] };
  assert.deepEqual(result.report?.comparisonRange, { startDate: "2026-02-26", endDate: "2026-02-28" });
  assert.equal(rows.find(row => row.keys[0] === "shared")?.delta?.position, 5);
  assert.equal(rows.find(row => row.keys[0] === "new")?.previous, null);
  assert.equal(rows.find(row => row.keys[0] === "new")?.delta, null);
  assert.equal(rows.find(row => row.keys[0] === "old")?.current, null);
});

test("Google Analytics format escapes spreadsheet formulas and unsafe Markdown", async () => {
  const position = 8.030856346043322;
  const service = harness(googleEnv, async () => Response.json({
    rows: [{ keys: [" =A1|<b>"], clicks: 1, impressions: 3, ctr: 1 / 3, position }],
  }));
  const csv = await service.run("google", "default", "analytics", { ...validPeriod, format: "csv" });
  assert.match(String(csv.data), /"' =A1\|<b>"/);
  assert.match(String(csv.data), /"0\.3333333333333333"/);
  assert.ok(String(csv.data).includes(String(position)));
  assert.doesNotMatch(String(csv.data), /Returned rows total/);
  const json = await service.run("google", "default", "analytics", validPeriod);
  assert.equal((json.data as { rows: { position: number }[] }).rows[0]?.position, position);
  const md = await service.run("google", "default", "analytics", { ...validPeriod, format: "md" });
  assert.match(String(md.data), /\\\|&lt;b&gt;/);
  assert.doesNotMatch(String(md.data), /<b>/);
  const [, , mdTotal, mdData] = String(md.data).split("\n");
  assert.equal(mdTotal, "| Returned rows total | 1 | 3 | 33.33% | 8.03 |");
  assert.match(mdData ?? "", /\| 8\.03 \|$/);
  const compare = await service.run("google", "default", "compare", { ...validPeriod, format: "md" });
  const [, , compareTotal] = String(compare.data).split("\n");
  assert.equal(compareTotal, "| Returned rows total | 1 | 3 | 33.33% | 8.03 | 1 | 3 | 33.33% | 8.03 | 0 | 0 | 0.00 pp | 0.00 |");
  const exp = await service.run("google", "default", "export", { ...validPeriod, exportDimensions: ["query", "device"] });
  assert.equal((exp.data as { sections: unknown[] }).sections.length, 2);
});

test("Google Inspection separates crawl evidence and index coverage", async () => {
  const service = harness(googleEnv, async (_target, options) => {
    assert.equal(options?.method, "POST");
    return Response.json({ inspectionResult: { indexStatusResult: {
      coverageState: "Crawled - currently not indexed", lastCrawlTime: "2026-03-01T00:00:00Z",
    } } });
  });
  const reply = await service.run("google", "default", "inspect", { inspectionUrl: job });
  assert.equal(reply.lifecycle?.crawledAt, "2026-03-01T00:00:00Z");
  assert.notEqual(reply.lifecycle?.indexed, true);
  await assert.rejects(service.run("google", "default", "inspect", { inspectionUrl: "https://other.example.com/" }), code("property_mismatch"));
});

test("Google sitemap reads explain the deprecated count and retain provider fields", async () => {
  const sitemapUrl = site + "sitemap.xml";
  const entry = { path: sitemapUrl, contents: [{ type: "web", submitted: "12", indexed: "0" }] };
  const service = harness(googleEnv, async target =>
    Response.json(String(target).endsWith("/sitemaps") ? { sitemap: [entry] } : entry));
  const list = await service.run("google", "default", "sitemaps", {});
  const detail = await service.run("google", "default", "sitemap", { sitemapUrl });
  assert.deepEqual(list.data, { sitemap: [entry] });
  assert.deepEqual(detail.data, entry);
  for (const reply of [list, detail]) {
    assert.equal(reply.report?.missingDataReason, "google_sitemap_indexed_field_deprecated");
  }
});

test("Google sitemaps require independent write and deletion controls", async () => {
  const locked = harness(googleEnv);
  const input = { sitemapUrl: site + "sitemap.xml" };
  await assert.rejects(locked.run("google", "default", "submit_sitemap", input), code("writes_disabled"));
  await assert.rejects(harness({ ...googleEnv, ALLOW_WRITES: "true" }).run("google", "default", "submit_sitemap", input), code("scope_required"));
  const methods: string[] = [];
  const enabled = harness({ ...googleEnv, ALLOW_WRITES: "true", ALLOW_DELETES: "true", GOOGLE_WRITE_SCOPE: "true" }, async (target, init) => {
    assert.match(String(target), /sitemaps\/https%3A%2F%2Fexample.com%2Fsitemap.xml$/);
    methods.push(init?.method ?? "GET");
    return new Response(null, { status: 204 });
  });
  await enabled.run("google", "default", "submit_sitemap", input);
  await enabled.run("google", "default", "remove_sitemap", input);
  assert.deepEqual(methods, ["PUT", "DELETE"]);
});

test("Google Indexing blocks ordinary HTML and accepts a supported notification only once", async () => {
  const input = { url: job, eligibility: "JobPosting" };
  const env = { ...googleEnv, ALLOW_WRITES: "true", ENABLE_GOOGLE_INDEXING: "true", GOOGLE_INDEXING_ACCESS_TOKEN: "fixture-indexing", GOOGLE_INDEXING_DAILY_LIMIT: "1" };
  const disabled = harness({ ...googleEnv, GOOGLE_INDEXING_ACCESS_TOKEN: env.GOOGLE_INDEXING_ACCESS_TOKEN });
  await assert.rejects(disabled.run("google_indexing", "default", "notify", input), code("provider_unavailable"));
  await assert.rejects(disabled.run("google_indexing", "default", "metadata", { url: job }), {
    code: "provider_unavailable", message: "Google Indexing API is disabled in the gateway configuration.",
  });
  await assert.rejects(harness(env, noRequests, page("<h1>JobPosting</h1>")).run("google_indexing", "default", "notify", input),
    code("ineligible_indexing_page"));
  let calls = 0;
  const service = harness(env, async (target, options) => {
    calls++;
    assert.match(String(target), /urlNotifications:publish$/);
    assert.deepEqual(JSON.parse(String(options?.body)), { url: job, type: "URL_UPDATED" });
    return Response.json({ urlNotificationMetadata: { url: job } });
  }, page(jobLd));
  const reply = await service.run("google_indexing", "default", "notify", input);
  assert.equal(reply.lifecycle?.status, "notification_received");
  await assert.rejects(service.run("google_indexing", "default", "notify", input), code("local_quota"));
  assert.equal(calls, 1);
});

test("Google Indexing rejects standalone BroadcastEvent", () => {
  assert.deepEqual(indexingEligibility(ld({ "@type": "BroadcastEvent", isLiveBroadcast: true })), []);
  assert.deepEqual(indexingEligibility(jobLd), ["JobPosting"]);
});

test("Google Indexing deletion needs positive past eligibility and a gone URL", async () => {
  const dir = await mkdtemp(join(tmpdir(), "webmaster-manifest-"));
  try {
    const file = join(dir, "eligible.json");
    await writeFile(file, JSON.stringify({ [job]: "JobPosting" }));
    const env = { ...googleEnv, ALLOW_WRITES: "true", ALLOW_DELETES: "true", ENABLE_GOOGLE_INDEXING: "true",
      GOOGLE_INDEXING_ACCESS_TOKEN: "fixture-indexing", GOOGLE_INDEXING_ELIGIBLE_FILE: file };
    const input = { url: job, eligibility: "JobPosting" };
    await assert.rejects(harness(env, noRequests, page(jobLd)).run("google_indexing", "default", "remove", input), code("indexed_page_still_available"));
    await assert.rejects(harness(env, noRequests, page("", 404)).run("google_indexing", "default", "remove",
      { ...input, url: site + "no-record" }), code("ineligible_indexing_page"));
    const service = harness(env, async (_url, init) => {
      assert.deepEqual(JSON.parse(String(init?.body)), { url: job, type: "URL_DELETED" });
      return Response.json({ urlNotificationMetadata: { url: job } });
    }, page("", 410));
    assert.equal((await service.run("google_indexing", "default", "remove", input)).lifecycle?.status, "notification_received");
  } finally { await rm(dir, { force: true, recursive: true }); }
});

test("Bing lists, forwards WCF GET arguments and preserves response values", async () => {
  const service = harness({ BING_API_KEY: "fixture-bing", BING_SITE_URL: site }, async (target, options) => {
    const url = new URL(String(target));
    assert.equal(url.hostname, "ssl.bing.com");
    assert.equal(url.searchParams.get("apikey"), "fixture-bing");
    assert.equal(options?.redirect, "error");
    if (url.pathname.endsWith("/GetUserSites")) return Response.json({ d: [{ Url: site }] });
    assert.equal(url.searchParams.get("siteUrl"), site);
    assert.equal(url.searchParams.get("query"), 'ö "&"');
    return Response.json({ d: [{ Clicks: 4, Date: "/Date(1316156400000-0700)/" }] });
  });
  assert.equal((await service.run("bing", "default", "sites", {})).provider, "bing");
  const result = await service.run("bing", "default", "query_traffic", { query: 'ö "&"' });
  assert.deepEqual(result.data, [{ Clicks: 4, Date: "/Date(1316156400000-0700)/" }]);
  assert.equal(result.report?.source, "GetQueryTrafficStats");
});

test("Bing OAuth shares refresh and WCF faults are sanitized", async () => {
  let exchanges = 0;
  const client = new BingClient({ mode: "oauth", clientId: "id", clientSecret: "fixture-secret", refreshToken: "fixture-refresh" },
    async (url, init) => {
      if (String(url).includes("/oauth/token")) { exchanges++; return Response.json({ access_token: "fixture-access", expires_in: 3600 }); }
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-access");
      return Response.json({ ErrorCode: 14, Message: "fixture-secret" });
    });
  const method = operations.find(operation => operation.name === "sites")!;
  for (const reply of await Promise.allSettled([client.call(method, {}), client.call(method, {})])) {
    assert.equal(reply.status, "rejected");
    if (reply.status === "rejected") {
      assert.equal(reply.reason.upstreamCode, 14);
      assert.doesNotMatch(reply.reason.message, /fixture-secret/);
    }
  }
  assert.equal(exchanges, 1);
});

test("Bing obeys current quota and does not repeat an ambiguous write", async () => {
  const methods: string[] = [];
  let daily = 0;
  const service = harness({ BING_API_KEY: "fixture", BING_SITE_URL: site, ALLOW_WRITES: "true" }, async target => {
    const method = new URL(String(target)).pathname.split("/").at(-1)!;
    methods.push(method);
    if (method === "GetUrlSubmissionQuota") return Response.json({ d: { DailyQuota: daily } });
    throw new Error("fixture upstream disconnected");
  });
  const input = { urlList: [job] };
  await assert.rejects(service.run("bing", "default", "submit_urls", input), code("bing_quota"));
  daily = 1;
  await assert.rejects(service.run("bing", "default", "submit_urls", input), code("bing_unreachable"));
  assert.deepEqual(methods, ["GetUrlSubmissionQuota", "GetUrlSubmissionQuota", "SubmitUrlBatch"]);
  await assert.rejects(service.run("bing", "default", "submit_urls", { urlList: Array.from({ length: 501 }, () => job) }), code("invalid_input"));
});

test("Bing read retries sanitized WCF throttling, with no write retry", async () => {
  const delays: number[] = [];
  let calls = 0;
  const client = new BingClient({ mode: "key", apiKey: "fixture" }, async () => {
    calls++;
    return Response.json({ ErrorCode: 5 }, { status: 400, headers: { "Retry-After": "1" } });
  }, async delay => { delays.push(delay); });
  for (const name of ["sites", "submit_url"]) {
    const op = operations.find(item => item.name === name)!;
    await assert.rejects(client.call(op, {}), code("bing_throttled"));
  }
  assert.equal(calls, 4);
  assert.deepEqual(delays, [1000, 1000]);
});

test("Yandex discovers user ID, preserves host IDs and reports returned periods", async () => {
  const seen: string[] = [];
  const service = harness(yandexEnv, async (url, options) => {
    const target = new URL(String(url));
    assert.equal(new Headers(options?.headers).get("Authorization"), "OAuth fixture-yandex");
    seen.push(target.pathname);
    if (target.pathname === "/v4/user") return Response.json({ user_id: 123 });
    if (target.pathname.endsWith("/hosts")) return Response.json({ hosts: [{ host_id: hostId, ascii_host_url: site }] });
    assert.equal(target.searchParams.get("order_by"), "TOTAL_SHOWS");
    assert.equal(target.searchParams.get("date_from"), "2026-03-01");
    return Response.json({ queries: [], date_from: "2026-03-02", date_to: "2026-03-03" });
  });
  const result = await service.run("yandex", "default", "sites", {});
  assert.equal((result.data as { propertyId: string }[])[0]?.propertyId, hostId);
  const report = await service.run("yandex", "default", "queries", { hostId, dateFrom: validPeriod.startDate, dateTo: validPeriod.endDate });
  assert.equal(report.report?.dateRange?.startDate, "2026-03-02");
  assert.equal(report.report?.missingDataReason, "no_rows_returned");
  assert.match(seen[2]!, /https%3Aexample.com%3A443/);
  assert.equal(seen.filter(path => path === "/v4/user").length, 1);
});

test("Yandex enforces recrawl quota and separates requested, crawled and failed", async () => {
  let remaining = 0;
  let state = "DONE";
  const env = { ...yandexEnv, YANDEX_USER_ID: "123", ALLOW_WRITES: "true" };
  const service = harness(env, async (url, options) => {
    const target = new URL(String(url));
    if (target.pathname.endsWith("/recrawl/quota")) return Response.json({ daily_quota: 1, quota_remainder: remaining });
    if (target.pathname.endsWith(taskId)) return Response.json({ task_id: taskId, state });
    if (target.pathname.endsWith("/queue")) {
      assert.equal(options?.method, "POST");
      assert.deepEqual(JSON.parse(String(options?.body)), { url: job });
      return Response.json({ task_id: taskId, quota_remainder: --remaining });
    }
    return Response.json({ ascii_host_url: site });
  });
  await assert.rejects(service.run("yandex", "default", "recrawl", { hostId, url: job }), code("yandex_quota"));
  remaining = 1;
  const task = await service.run("yandex", "default", "recrawl", { hostId, url: job });
  assert.equal(task.lifecycle?.status, "recrawl_requested");
  const status = () => service.run("yandex", "default", "recrawl_status", { hostId, taskId });
  assert.equal((await status()).lifecycle?.status, "crawled");
  state = "FAILED";
  assert.equal((await status()).lifecycle?.status, "crawl_failed");
  await assert.rejects(service.run("yandex", "default", "query_history", { hostId, queryId: ".." }), code("invalid_input"));
});

test("IndexNow verifies its key and sends a single shared notification", async () => {
  let calls = 0;
  const service = harness({ INDEXNOW_KEY: keyBody, INDEXNOW_HOST: "example.com", ALLOW_WRITES: "true" }, async (target, options) => {
    calls++;
    assert.equal(String(target), "https://api.indexnow.org/indexnow");
    assert.deepEqual(JSON.parse(String(options?.body)), { host: "example.com", key: keyBody, urlList: [job] });
    return new Response(null, { status: 202 });
  }, page(keyBody + "\n"));
  assert.deepEqual((await service.run("indexnow", "default", "verify_key", {})).data, { verified: true, host: "example.com" });
  const result = await service.run("indexnow", "default", "notify", { urls: [job] });
  assert.equal(result.lifecycle?.status, "notification_received_pending_verification");
  assert.equal(calls, 1);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(keyBody));
});

test("IndexNow rejects host, path, key and batch mismatches", async () => {
  const env = { INDEXNOW_KEY: keyBody, INDEXNOW_HOST: "example.com", ALLOW_WRITES: "true",
    INDEXNOW_KEY_LOCATION: site + "jobs/indexnow.txt" };
  const service = harness(env, noRequests, page("invalid-key"));
  for (const url of [site + "elsewhere", "https://other.example.com/jobs/1", site + "jobs/%2e%2e/elsewhere"]) {
    await assert.rejects(service.run("indexnow", "default", "notify", { urls: [url] }), code("indexnow_url_scope"));
  }
  await assert.rejects(service.run("indexnow", "default", "notify", { urls: Array.from({ length: 10_001 }, () => job) }), code("invalid_input"));
  await assert.rejects(service.run("indexnow", "default", "verify_key", {}), code("indexnow_key_invalid"));
});

for (const status of [400, 403, 422, 429, 500]) {
  test("IndexNow maps HTTP " + status + " without replay", async () => {
    let calls = 0;
    const service = harness({ INDEXNOW_KEY: keyBody, INDEXNOW_HOST: "example.com", ALLOW_WRITES: "true" }, async () => {
      calls++;
      return new Response(null, { status, headers: { "Retry-After": "1" } });
    }, page(keyBody));
    await assert.rejects(service.run("indexnow", "default", "notify", { urls: [job] }),
      (error: unknown) => error instanceof GatewayError && error.status === (status === 500 ? 502 : status));
    assert.equal(calls, 1);
  });
}

test("Naver verifies payload syntax with writes disabled and gates deletion", async () => {
  const env = { NAVER_ACCESS_TOKEN: "fixture-naver", NAVER_SITE_URL: site };
  const service = harness(env, async (url, init) => {
    assert.match(String(url), /verify\.json$/);
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-naver");
    assert.deepEqual(JSON.parse(String(init?.body)), { urls: [{ url: job, type: "delete" }] });
    return Response.json({ errorCode: 0, result: "valid" });
  });
  assert.deepEqual((await service.run("naver", "default", "verify", { urls: [job], type: "delete" })).data,
    { syntaxVerified: true, result: "valid" });
  await assert.rejects(service.run("naver", "default", "delete", { urls: [job] }), code("writes_disabled"));
});

test("Naver enforces account and upstream quotas and maps accepted count", async () => {
  let calls = 0;
  const service = harness({ NAVER_ACCESS_TOKEN: "fixture", NAVER_SITE_URL: site, NAVER_DAILY_QUOTA: "1", ALLOW_WRITES: "true" },
    async (url, init) => {
      calls++;
      assert.match(String(url), /submit\.json$/);
      assert.deepEqual(JSON.parse(String(init?.body)), { urls: [{ url: job, type: "update" }] });
      return Response.json({ errorCode: 0, result: { totalDeleteCount: 0, requestDeleteCount: 0, totalUpdateCount: 1, requestUpdateCount: 1 } });
    });
  const result = await service.run("naver", "default", "update", { urls: [job] });
  assert.equal(result.lifecycle?.providerAcceptedCount, 1);
  await assert.rejects(service.run("naver", "default", "update", { urls: [job] }), code("local_quota"));
  assert.equal(calls, 1);
  const exhausted = harness({ NAVER_ACCESS_TOKEN: "fixture", NAVER_SITE_URL: site, ALLOW_WRITES: "true" },
    async () => Response.json({ errorCode: 1005 }, { status: 402 }));
  await assert.rejects(exhausted.run("naver", "default", "update", { urls: [job] }), code("naver_quota"));
});

test("Seznam and Baidu stay discoverable before credentials are configured", async () => {
  const service = harness({});
  for (const provider of ["seznam", "baidu"]) {
    const status = service.catalog().find(row => row.provider === provider);
    assert.equal(status?.state, "unconfigured");
    assert.ok(status?.operations.length);
    await assert.rejects(service.run(provider, "default", provider === "seznam" ? "site" : "quota", {}), code("provider_unavailable"));
  }
});

test("quota buckets apply atomically and renew without carrying expired usage", () => {
  const quota = new Quota();
  quota.take([{ key: "daily", limit: 2, periodMs: 1000, cost: 2 }], 1);
  assert.throws(() => quota.take([{ key: "other", limit: 1, periodMs: 1000 }, { key: "daily", limit: 2, periodMs: 1000 }], 2), code("local_quota"));
  quota.take([{ key: "other", limit: 1, periodMs: 1000 }], 2);
  quota.take([{ key: "daily", limit: 2, periodMs: 1000 }], 1001);
});

test("Google exact URL analytics keeps a query string inside the filter expression", async () => {
  const url = site + "jobs/1?ref=search";
  const service = harness(googleEnv, async (_target, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)).dimensionFilterGroups[0].filters,
      [{ dimension: "page", operator: "equals", expression: url }]);
    return Response.json({ rows: [] });
  });
  await service.run("google", "default", "url_analytics", { url, ...validPeriod });
});

test("Google rejects date filters and grouping overrides before any request", async () => {
  const service = harness(googleEnv);
  const invalid = (message: RegExp) => (error: unknown) =>
    error instanceof GatewayError && error.code === "invalid_analytics" && message.test(error.message);
  await assert.rejects(service.run("google", "default", "analytics", { ...validPeriod, dimensions: ["date"],
    dimensionFilterGroups: [{ filters: [{ dimension: "date", operator: "includingRegex", expression: "^2026-03" }] }] }), invalid(/startDate and endDate/));
  await assert.rejects(service.run("google", "default", "queries", { ...validPeriod, filter: ["hour:equals:2026-03-01T10"] }), invalid(/cannot filter/));
  await assert.rejects(service.run("google", "default", "timeseries", { ...validPeriod, dimensions: ["date", "country"] }),
    invalid(/timeseries groups by date only/));
  await assert.rejects(service.run("google", "default", "timeseries", { ...validPeriod, dimensions: ["searchAppearance"] }), invalid(/Use analytics/));
  await assert.rejects(service.run("google", "default", "summary", { ...validPeriod, dimensions: ["query"] }), invalid(/fixed groupings/));
  await assert.rejects(service.run("google", "default", "export", { ...validPeriod, dimensions: ["page"] }), invalid(/exportDimensions/));
});

test("Google fixed groupings accept their own dimension and a rejected request keeps the connection", async () => {
  let reject = false;
  const service = harness(googleEnv, async (_target, init) => {
    if (reject) return Response.json({ error: { message: "fixture-google-detail" } }, { status: 400 });
    assert.deepEqual(JSON.parse(String(init?.body)).dimensions, ["date"]);
    return Response.json({ rows: [] });
  });
  await service.run("google", "default", "timeseries", { ...validPeriod, dimensions: ["date"] });
  reject = true;
  await assert.rejects(service.run("google", "default", "analytics", validPeriod), (error: unknown) =>
    error instanceof GatewayError && error.code === "google_rejected" && error.upstreamStatus === 400 && !/fixture/.test(error.message));
  assert.equal(service.catalog().find(entry => entry.provider === "google")?.connection, "verified");
});

test("Google 400 passes the provider's field violation without credentials, other statuses do not", async () => {
  // Body shape recorded from a live searchAnalytics.query call with a date filter on 2026-12-20.
  const violation = "Invalid value at 'dimension_filter_group[0].filter[0].dimension' " +
    "(type.googleapis.com/google.searchconsole.v1.searchanalytics.filters.ApiFilterDimension), \"date\"";
  let status = 400;
  let message = violation;
  const service = harness(googleEnv, async () => Response.json({ error: { code: status, message, status: "INVALID_ARGUMENT",
    details: [{ "@type": "type.googleapis.com/google.rpc.BadRequest", fieldViolations: [{ field: "x", description: message }] }] } }, { status }));
  const failure = async () => {
    try { await service.run("google", "default", "queries", validPeriod); } catch (error) { return error as GatewayError; }
    assert.fail("expected a rejection");
  };
  const first = await failure();
  assert.equal(first.code, "google_rejected");
  assert.equal(first.upstreamStatus, 400);
  assert.equal(first.upstreamMessage, violation);
  message = "bad\nvalue Bearer fixture-google ya29.fixture-token key=fixture-key";
  assert.equal((await failure()).upstreamMessage, "bad value Bearer [redacted] [redacted] key=[redacted]");
  status = 403;
  message = "User does not have sufficient permission for site fixture-property";
  const denied = await failure();
  assert.equal(denied.upstreamStatus, 403);
  assert.equal(denied.upstreamMessage, undefined);
});

test("Google summary sources totals independently of its top-row limit", async () => {
  const service = harness(googleEnv, async (_target, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.dimensions[0] === "date") {
      assert.equal(body.startRow, 0);
      return Response.json({ rows: [{ keys: [validPeriod.startDate], clicks: 55, impressions: 100, position: 1 }] });
    }
    assert.equal(body.rowLimit, 2);
    return Response.json({ rows: [{ keys: ["top"], clicks: 3, impressions: 4, position: 1 },
      { keys: ["other"], clicks: 1, impressions: 10, position: 8 }] });
  });
  const reply = await service.run("google", "default", "summary", { ...validPeriod, limit: 1 });
  const data = reply.data as { totals: { clicks: number }; queries: { data: { truncated: boolean; rows: unknown[] } } };
  assert.equal(data.totals.clicks, 55);
  assert.equal(data.queries.data.truncated, true);
  assert.equal(data.queries.data.rows.length, 1);
});

test("Google Indexing recognizes only a livestream nested inside a video", () => {
  const item = { "@type": "VideoObject", name: "Livestream", thumbnailUrl: site + "thumbnail.jpg", uploadDate: "2026-04-01",
    publication: { "@type": "BroadcastEvent", isLiveBroadcast: true, startDate: "2026-04-01T14:00:00Z" } };
  assert.deepEqual(indexingEligibility(ld(item)), ["BroadcastEvent"]);
  assert.deepEqual(indexingEligibility(ld({ ...item, publication: { ...item.publication, isLiveBroadcast: false } })), []);
  assert.deepEqual(indexingEligibility(ld({ ...item, "@context": "https://other.example.com" })), []);
});

test("Bing URL crawl evidence does not imply indexing", async () => {
  const service = harness({ BING_API_KEY: "fixture", BING_SITE_URL: site }, async () =>
    Response.json({ d: { LastCrawledDate: "/Date(1775001600000-0700)/", Url: job } }));
  const result = await service.run("bing", "default", "url_info", { url: job });
  assert.equal(result.lifecycle?.status, "crawled");
  assert.equal(result.lifecycle?.indexed, undefined);
});

test("Yandex registers and removes named sitemap entries using the documented endpoints", async () => {
  const calls: string[] = [];
  const service = harness({ ...yandexEnv, YANDEX_USER_ID: "123", ALLOW_WRITES: "true", ALLOW_DELETES: "true" },
    async (target, init) => {
      const path = new URL(String(target)).pathname;
      calls.push((init?.method ?? "GET") + " " + path);
      if (path.endsWith("/user-added-sitemaps")) {
        assert.deepEqual(JSON.parse(String(init?.body)), { url: site + "sitemap.xml" });
        return Response.json({ sitemap_id: "c7-fe:80-c0" });
      }
      if (path.endsWith("/c7-fe%3A80-c0")) return new Response(null, { status: 204 });
      return Response.json({ ascii_host_url: site });
    });
  const result = await service.run("yandex", "default", "submit_sitemap", { hostId, url: site + "sitemap.xml" });
  assert.deepEqual(result.data, { sitemap_id: "c7-fe:80-c0" });
  assert.equal((await service.run("yandex", "default", "remove_sitemap", { hostId, sitemapId: "c7-fe:80-c0" })).data, null);
  assert.deepEqual(calls.map(entry => entry.split(" ")[0]), ["GET", "POST", "DELETE"]);
});

test("IndexNow HTTP 200 confirms receipt without claiming indexing", async () => {
  const env = { INDEXNOW_KEY: keyBody, INDEXNOW_HOST: "example.com", ALLOW_WRITES: "true" };
  const service = harness(env, async () => new Response(null, { status: 200 }), page(keyBody));
  assert.deepEqual((await service.run("indexnow", "default", "notify", { urls: [job] })).lifecycle, { status: "notification_received" });
});

test("Naver rejects oversized serialized payload before sending credentials", async () => {
  const service = harness({ NAVER_ACCESS_TOKEN: "fixture", NAVER_SITE_URL: site, ALLOW_WRITES: "true" });
  const longUrls = Array.from({ length: 1000 }, (_, idx) => site + "p/" + "x".repeat(2050) + idx);
  await assert.rejects(service.run("naver", "default", "update", { urls: longUrls }), code("naver_body_limit"));
});

test("Google generative AI scope forwards scope, omits position and adapts summary and export", async () => {
  // Constraints recorded from live searchAnalytics.query calls with scope=generativeAi on 2026-12-23.
  const aiPeriod = { startDate: "2026-11-01", endDate: "2026-11-03" };
  const bodies: Record<string, unknown>[] = [];
  const service = harness(googleEnv, async (_target, init) => {
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    return Response.json({ responseAggregationType: "byProperty", rows: body.dimensions[0] === "date"
      ? [{ keys: ["2026-11-01"], clicks: 2, impressions: 200, ctr: 0.01 }] : [] });
  });
  const reply = await service.run("google", "default", "timeseries", { ...aiPeriod, scope: "generativeAi" });
  assert.equal(bodies[0]!.scope, "generativeAi");
  const data = reply.data as { scope: string; totals: { clicks: number; position: number | null } };
  assert.equal(data.scope, "generativeAi");
  assert.equal(data.totals.clicks, 2);
  assert.equal(data.totals.position, null);
  assert.equal(reply.report?.missingDataReason, "generative_ai_scope_has_no_position");
  const table = await service.run("google", "default", "timeseries", { ...aiPeriod, scope: "generativeAi", format: "csv" });
  assert.equal(String(table.data).split("\n")[0], '"date","clicks","impressions","ctr"');

  bodies.length = 0;
  await service.run("google", "default", "analytics", { ...aiPeriod, dimensions: ["date"] });
  assert.equal("scope" in bodies[0]!, false);

  bodies.length = 0;
  const empty = await service.run("google", "default", "analytics", { ...aiPeriod, scope: "generativeAi", dimensions: ["page"] });
  assert.equal(empty.report?.missingDataReason, "no_rows_returned_no_generative_ai_impressions");
  const early = await service.run("google", "default", "timeseries", { startDate: "2026-05-10", endDate: "2026-05-20", scope: "generativeAi" });
  assert.equal(early.report?.missingDataReason, "generative_ai_starts_2026_05_18");

  bodies.length = 0;
  await service.run("google", "default", "summary", { ...aiPeriod, scope: "generativeAi" });
  assert.deepEqual(bodies.map(body => (body.dimensions as string[])[0]), ["date", "page", "country", "device"]);
  bodies.length = 0;
  await service.run("google", "default", "export", { ...aiPeriod, scope: "generativeAi" });
  assert.deepEqual(bodies.map(body => (body.dimensions as string[])[0]), ["page", "date", "country", "device"]);
  bodies.length = 0;
  await service.run("google", "default", "export", aiPeriod);
  assert.deepEqual(bodies.map(body => (body.dimensions as string[])[0]), ["query", "page", "date", "country", "device"]);
});

test("Google generative AI scope rejects unsupported types, dimensions, filters and dates before any request", async () => {
  const service = harness(googleEnv);
  const aiPeriod = { startDate: "2026-11-01", endDate: "2026-11-03", scope: "generativeAi" };
  const invalid = (message: RegExp) => (error: unknown) =>
    error instanceof GatewayError && error.code === "invalid_analytics" && message.test(error.message);
  for (const type of ["image", "video", "news", "googleNews"]) {
    await assert.rejects(service.run("google", "default", "analytics", { ...aiPeriod, type, dimensions: ["date"] }), invalid(/web, webMultimodal or discover/));
  }
  await assert.rejects(service.run("google", "default", "queries", aiPeriod), invalid(/cannot group or filter by query/));
  await assert.rejects(service.run("google", "default", "analytics", { ...aiPeriod, dimensions: ["searchAppearance"] }), invalid(/by searchAppearance/));
  await assert.rejects(service.run("google", "default", "analytics", { ...aiPeriod, dimensions: ["brandedClassification"] }), invalid(/by brandedClassification/));
  await assert.rejects(service.run("google", "default", "timeseries", { ...aiPeriod, filter: ["query:contains:cards"] }), invalid(/by query/));
  await assert.rejects(service.run("google", "default", "export", { ...aiPeriod, exportDimensions: ["query"] }), invalid(/by query/));
  await assert.rejects(service.run("google", "default", "timeseries", { ...aiPeriod, startDate: "2026-05-01", endDate: "2026-05-17" }), invalid(/starts on 2026-05-18/));
  await assert.rejects(service.run("google", "default", "analytics", { ...validPeriod, scope: "aiMode" }));
});
