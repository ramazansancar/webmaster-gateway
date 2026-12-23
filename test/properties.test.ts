// Property-based tests: fast-check generates many random inputs for the parts that face untrusted
// data (provider responses, request bodies, URLs, addresses) and checks invariants that must hold
// for every input. A failure prints the smallest counterexample and the seed to replay it.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as fc from "fast-check";
import { readConfig } from "../src/config.js";
import { GatewayError, requireInProperty, safeUpstreamMessage } from "../src/core.js";
import { createApp } from "../src/http.js";
import { publicAddress } from "../src/public-web.js";
import { createService } from "../src/runtime.js";
import type { Fetcher } from "../src/core.js";

const local = "http://127.0.0.1:8787";
const googleEnv = { GOOGLE_ACCESS_TOKEN: "fixture-google", GOOGLE_SITE_URL: "sc-domain:example.com", CACHE_TTL_SECONDS: "0" };
const rowsFetcher = (keys: string[]): Fetcher => async () =>
  Response.json({ rows: keys.map((key, index) => ({ keys: [key], clicks: index, impressions: index * 10 + 1, ctr: 0.1, position: 1.5 })) });

// Text that stresses CSV and Markdown: separators, quotes, line breaks, HTML, formula prefixes, unicode.
const cellText = fc.string({
  unit: fc.oneof(
    fc.constantFrom(",", '"', "'", "|", "\\", "\n", "\r", "\t", "\u2028", "\u2029", "<", ">", "&", "=", "+", "-", "@", " ", "#"),
    fc.string({ minLength: 1, maxLength: 1, unit: "grapheme" }),
  ),
  maxLength: 40,
});

/** Minimal RFC 4180 reader: quoted fields, doubled quotes, commas and line breaks inside quotes. */
function parseCsv(text: string) {
  const records: string[][] = [];
  let record: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { record.push(field); field = ""; }
    else if (char === "\n") { record.push(field); records.push(record); record = []; field = ""; }
    else field += char;
  }
  if (field || record.length) { record.push(field); records.push(record); }
  return records;
}

const formulaStart = (value: string) => /^[\t\r\n]/.test(value) || /^\s*[=+\-@]/.test(value);

test("CSV reports keep every provider value in its own cell and neutralize formulas", async () => {
  await fc.assert(fc.asyncProperty(fc.array(cellText, { maxLength: 12 }), async keys => {
    const service = createService(readConfig(googleEnv), rowsFetcher(keys));
    const { data } = await service.run("google", "default", "analytics", { days: 7, dimensions: ["query"], format: "csv" });
    const records = parseCsv(String(data).replace(/\n$/, ""));
    assert.equal(records.length, keys.length + 1);
    assert.deepEqual(records[0], ["query", "clicks", "impressions", "ctr", "position"]);
    keys.forEach((key, index) => {
      assert.equal(records[index + 1]!.length, 5);
      assert.equal(records[index + 1]![0], formulaStart(key) ? "'" + key : key);
    });
  }), { numRuns: 200 });
});

test("Markdown reports keep one table row per provider row with a fixed column count", async () => {
  await fc.assert(fc.asyncProperty(fc.array(cellText, { maxLength: 12 }), async keys => {
    const service = createService(readConfig(googleEnv), rowsFetcher(keys));
    const { data } = await service.run("google", "default", "analytics", { days: 7, dimensions: ["query"], format: "md" });
    const lines = String(data).replace(/\n$/, "").split("\n");
    // header, separator, the returned-rows total when there are rows, then one line per row
    assert.equal(lines.length, 2 + (keys.length ? 1 : 0) + keys.length);
    for (const line of lines) {
      // [\s\S] instead of "." so a stray line or paragraph separator (U+2028, U+2029) cannot hide
      assert.match(line, /^\| [\s\S]* \|$/);
      assert.doesNotMatch(line, /[<>\r\u2028\u2029]/);
      // unescaped pipes separate the 5 columns: 6 delimiters per line
      assert.equal(line.replace(/\\\\/g, "").replace(/\\\|/g, "").split("|").length - 1, 6);
    }
  }), { numRuns: 200 });
});

test("HTTP answers any JSON body with a JSON result or a client error, never a server error", async () => {
  const app = createApp(createService(readConfig(googleEnv), rowsFetcher(["a"])));
  const operation = fc.constantFrom("analytics", "queries", "compare", "export", "summary", "url_analytics", "inspect", "sites", "nope");
  await fc.assert(fc.asyncProperty(operation, fc.jsonValue({ maxDepth: 3 }), async (name, body) => {
    const reply = await app.request(local + "/v1/google/default/" + name, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    assert.ok(reply.status < 500, "status " + reply.status);
    const payload = await reply.json() as { error?: { code?: unknown }; data?: unknown };
    if (reply.status >= 400) assert.equal(typeof payload.error?.code, "string");
    else assert.ok("data" in payload);
  }), { numRuns: 150 });
});

test("HTTP rejects arbitrary paths without a server error", async () => {
  const app = createApp(createService(readConfig({})));
  const segment = fc.string({ maxLength: 20 }).map(value => encodeURIComponent(value));
  await fc.assert(fc.asyncProperty(fc.array(segment, { minLength: 1, maxLength: 5 }), async parts => {
    const reply = await app.request(local + "/" + parts.join("/"));
    assert.ok(reply.status < 500, "status " + reply.status);
  }), { numRuns: 200 });
});

test("provider messages lose credentials, control characters and excess length", async () => {
  const secret = fc.stringMatching(/^[A-Za-z0-9_-]{12,40}$/).map(value => "SECRET" + value);
  const noise = fc.string({ maxLength: 300 }).filter(value => !value.includes("SECRET"));
  const leak = fc.oneof(
    secret.map(value => ({ value, text: "Bearer " + value })),
    secret.map(value => ({ value, text: "ya29." + value })),
    fc.tuple(fc.constantFrom("key", "token", "access_token", "client_secret", "refresh_token"), secret)
      .map(([name, value]) => ({ value, text: name + "=" + value })),
  );
  await fc.assert(fc.property(noise, leak, noise, (before, { value, text }, after) => {
    const message = safeUpstreamMessage(before + " " + text + " " + after);
    if (message === undefined) return;
    assert.ok(!message.includes(value), message);
    assert.ok(message.length <= 500);
    assert.doesNotMatch(message, /[\x00-\x1f\x7f]/);
  }), { numRuns: 500 });
});

const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
// "." and ".." segments are excluded: URL parsing resolves them, which can leave the property on purpose.
const path = fc.array(fc.stringMatching(/^[a-z0-9._~-]{1,8}$/).filter(part => part !== "." && part !== ".."), { maxLength: 4 })
  .map(parts => "/" + parts.join("/"));
// Outside hosts start with a letter: a numeric last label would make the URL itself invalid.
const word = fc.stringMatching(/^[a-z][a-z0-9-]{0,10}[a-z0-9]$/);

test("domain properties accept the domain and its subdomains only", async () => {
  const inside = fc.tuple(fc.array(label, { maxLength: 3 }), path)
    .map(([labels, rest]) => "https://" + [...labels, "example.com"].join(".") + rest);
  const outside = fc.tuple(word, path).chain(([name, rest]) => fc.constantFrom(
    "https://" + name + "example.com" + rest,
    "https://example.com." + name + rest,
    "https://" + name + ".example.org" + rest,
    "https://example.com@" + name + ".test" + rest,
  ));
  await fc.assert(fc.property(inside, url => { requireInProperty("sc-domain:example.com", url); }), { numRuns: 300 });
  await fc.assert(fc.property(outside, url => {
    assert.throws(() => requireInProperty("sc-domain:example.com", url),
      (error: unknown) => error instanceof GatewayError && error.code === "property_mismatch");
  }), { numRuns: 300 });
});

test("URL-prefix properties accept their own path tree only", async () => {
  await fc.assert(fc.property(path, rest => { requireInProperty("https://example.com/blog/", "https://example.com/blog" + rest); }), { numRuns: 300 });
  const sibling = fc.tuple(fc.stringMatching(/^[a-z0-9]{1,6}$/), path).map(([suffix, rest]) => "https://example.com/blog" + suffix + rest);
  await fc.assert(fc.property(sibling, url => {
    assert.throws(() => requireInProperty("https://example.com/blog/", url),
      (error: unknown) => error instanceof GatewayError && error.code === "property_mismatch");
  }), { numRuns: 300 });
});

// Independent reference list of the IPv4 ranges outbound checks must refuse.
const reserved4: [number, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
].map(([base, bits]) => [toNumber(base as string), bits as number]);
function toNumber(address: string) { return address.split(".").reduce((sum, part) => sum * 256 + Number(part), 0); }
const inRange = (value: number, [base, bits]: [number, number]) => Math.floor(value / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits));

test("outbound checks refuse exactly the reserved IPv4 ranges", async () => {
  await fc.assert(fc.property(fc.ipV4(), address => {
    const reserved = reserved4.some(range => inRange(toNumber(address), range));
    assert.equal(publicAddress(address), !reserved, address);
  }), { numRuns: 2000 });
});

test("outbound checks refuse IPv6 outside global unicast and IPv4 written as IPv6", async () => {
  const nonGlobal = fc.ipV6().filter(address => !/^[23][0-9a-f]{0,3}:/i.test(address));
  await fc.assert(fc.property(nonGlobal, address => { assert.equal(publicAddress(address), false, address); }), { numRuns: 1000 });
  await fc.assert(fc.property(fc.ipV4(), address => {
    assert.equal(publicAddress("::ffff:" + address), false);
    assert.equal(publicAddress("::" + address), false);
  }), { numRuns: 500 });
});
