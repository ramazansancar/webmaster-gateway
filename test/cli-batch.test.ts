import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { runCli } from "../src/cli.js";
import { readConfig } from "../src/config.js";
import { GatewayError } from "../src/core.js";
import { createService } from "../src/runtime.js";

const site = "https://example.com/";
const exec = promisify(execFile);
const code = (name: string) => (error: unknown) => error instanceof GatewayError && error.code === name;

test("the CLI provider list starts reads concurrently and keeps input order after a partial failure", { timeout: 3000 }, async () => {
  let bingStarted!: () => void;
  let finishGoogle!: () => void;
  const bing = new Promise<void>(resolve => { bingStarted = resolve; });
  const google = new Promise<void>(resolve => { finishGoogle = resolve; });
  const service = createService(readConfig({ GOOGLE_ACCESS_TOKEN: "fixture-google", BING_API_KEY: "fixture-bing" }),
    async url => {
      const host = new URL(String(url)).hostname;
      if (host === "www.googleapis.com") {
        await google;
        return Response.json({ siteEntry: [{ siteUrl: site, permissionLevel: "siteOwner" }] });
      }
      assert.equal(host, "ssl.bing.com");
      bingStarted();
      return Response.json({ d: [{ Url: site }] });
    });
  const output = runCli(["google,yandex,bing", "sites"], service);
  await bing;
  finishGoogle();
  const { results } = JSON.parse(await output);
  assert.deepEqual(results.map(({ provider, account, ok, status }: { provider: string; account: string; ok: boolean; status: number }) =>
    [provider, account, ok, status]), [
    ["google", "default", true, 200], ["yandex", "default", false, 503], ["bing", "default", true, 200],
  ]);
  assert.equal(results[1].error.code, "provider_unavailable");
  assert.ok(results[0].data.length);
  assert.ok(results[2].data.length);
});

test("the CLI batch file preserves per-request accounts, operations and inputs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wm-cli-batch-"));
  const path = join(dir, "requests.json");
  try {
    const config = readConfig({ SECOND_BING_API_KEY: "fixture-second" });
    config.accounts.push({ provider: "bing", id: "second", prefix: "SECOND" });
    const service = createService(config, async endpoint => {
      const url = new URL(String(endpoint));
      assert.equal(url.pathname, "/webmaster/api.svc/json/GetLinkCounts");
      assert.equal(url.searchParams.get("apikey"), "fixture-second");
      assert.equal(url.searchParams.get("siteUrl"), site);
      assert.equal(url.searchParams.get("page"), "1");
      return Response.json({ d: [] });
    }, async url => ({ url, status: 200, headers: new Headers(), bytes: Buffer.from("User-agent: *") }));
    await writeFile(path, "\uFEFF" + JSON.stringify([
      { provider: "bing", account: "second", operation: "backlink_counts", input: { siteUrl: site, page: 1 } },
      { provider: "seo", operation: "robots", input: { url: site } },
    ]));

    const { results } = JSON.parse(await runCli(["batch", "--file", path], service));
    assert.equal(results[0].account, "second");
    assert.equal(results[0].ok, true);
    assert.equal(results[1].account, "default");
    assert.equal(results[1].ok, true);
    assert.equal(results[1].data.status, 200);
  } finally {
    await rm(path, { force: true });
    await rmdir(dir);
  }
});

test("CLI batch validation preserves the write gate and rejects malformed envelopes before dispatch", async () => {
  let called = 0;
  const service = createService(readConfig({ BING_API_KEY: "fixture-bing" }), async () => {
    called++;
    return Response.json({ d: [] });
  });
  const invalid = JSON.stringify([{ provider: "bing", operation: "sites" }, { provider: "bing" }]);
  await assert.rejects(runCli(["batch", "--input", invalid], service), code("invalid_batch"));
  await assert.rejects(runCli(["bing,google", "sites", "--raw"], service), code("invalid_arguments"));
  assert.equal(called, 0);

  const batch = JSON.stringify([
    { provider: "bing", operation: "submit_url", input: { siteUrl: site, url: site + "a" } },
    { provider: "bing", operation: "backlink_counts", input: { siteUrl: site, page: -1 } },
    { provider: "bing", operation: "sites" },
  ]);
  const { results } = JSON.parse(await runCli(["batch", "--input", batch], service));
  assert.deepEqual(results.map((result: { error?: { code: string } }) => result.error?.code ?? "ok"),
    ["writes_disabled", "invalid_input", "ok"]);
  assert.equal(called, 1);
});

test("a compiled CLI batch returns results to stdout and a failing process code for partial failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wm-cli-process-"));
  try {
    const program = join(process.cwd(), "dist", "src", "cli.js");
    const env = { ...process.env, ENV_FILE: undefined, BAIDU_SITE: site, BAIDU_TOKEN: "fixture-baidu",
      BAIDU_PUSH_PROTOCOL: "https", ENABLE_GOOGLE_INDEXING: "false" };
    const first = { provider: "baidu", operation: "quota" };
    const successful = await exec(process.execPath, [program, "batch", "--input", JSON.stringify([first])], { cwd: dir, env });
    assert.equal(JSON.parse(successful.stdout).results[0].ok, true);
    assert.equal(successful.stderr, "");
    const batch = JSON.stringify([first, { provider: "google_indexing", operation: "metadata" }]);
    await assert.rejects(exec(process.execPath, [program, "batch", "--input", batch], { cwd: dir, env }),
      (error: unknown) => {
        const failure = error as { code: number; stdout: string; stderr: string };
        assert.equal(failure.code, 1);
        assert.equal(failure.stderr, "");
        const { results } = JSON.parse(failure.stdout);
        assert.equal(results[0].ok, true);
        assert.equal(results[1].error.code, "provider_unavailable");
        return true;
      });
  } finally { await rmdir(dir); }
});
