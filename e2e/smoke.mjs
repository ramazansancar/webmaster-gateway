// End-to-end check of an installed webmaster-gateway package.
// Usage: node e2e/smoke.mjs <project dir with webmaster-gateway and @modelcontextprotocol/sdk installed>
// It runs the package's own bin (the npm symlink on Linux and macOS, the bin target on Windows),
// so it covers the bin entry, the subcommands, the HTTP server and the stdio MCP server.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const project = resolve(process.argv[2] ?? ".");
const windows = process.platform === "win32";
const installed = join(project, "node_modules", "webmaster-gateway");
const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
const { version } = manifest;
// Linux and macOS: the symlink npm creates in node_modules/.bin, executed directly (no shell).
// Windows: npm's .cmd shim needs cmd.exe, so run the same bin target with node instead.
const bin = windows ? join(installed, manifest.bin["webmaster-gateway"]) : join(project, "node_modules", ".bin", "webmaster-gateway");
// No .env in the project directory: every provider runs unconfigured, as on a fresh install.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "ENV_FILE"));
const command = (args) => windows ? [process.execPath, [bin, ...args]] : [bin, args];

function run(args) {
  const [file, argv] = command(args);
  return new Promise((done, fail) => {
    const child = spawn(file, argv, { cwd: project, env, windowsHide: true });
    let stdout = "", stderr = "";
    child.stdout.on("data", chunk => stdout += chunk);
    child.stderr.on("data", chunk => stderr += chunk);
    child.on("error", fail);
    child.on("close", code => done({ code, stdout, stderr }));
  });
}

async function step(name, check) {
  const started = Date.now();
  await check();
  console.log(`ok - ${name} (${Date.now() - started} ms)`);
}

const freePort = () => new Promise((done, fail) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => done(port));
  }).on("error", fail);
});

console.log(`webmaster-gateway ${version} on Node.js ${process.version} (${process.platform}/${process.arch})`);

await step("--help prints the usage and exits 0", async () => {
  const { code, stdout } = await run(["--help"]);
  assert.equal(code, 0);
  for (const line of ["webmaster-gateway serve", "webmaster-gateway mcp", "webmaster-gateway providers"]) assert.match(stdout, new RegExp(line));
});

await step("providers lists the nine providers", async () => {
  const { code, stdout } = await run(["providers"]);
  assert.equal(code, 0);
  const ids = JSON.parse(stdout).providers.map(entry => entry.provider);
  for (const id of ["google", "google_indexing", "bing", "yandex", "indexnow", "naver", "seznam", "baidu", "seo"]) assert.ok(ids.includes(id), id);
});

await step("an unknown provider fails with exit code 1 and a JSON error", async () => {
  const { code, stdout, stderr } = await run(["nope", "sites"]);
  assert.equal(code, 1);
  assert.equal(JSON.parse(stdout + stderr).error.code, "unknown_provider_or_account");
});

await step("an unconfigured provider reports provider_unavailable", async () => {
  const { code, stdout, stderr } = await run(["bing", "sites"]);
  assert.equal(code, 1);
  assert.equal(JSON.parse(stdout + stderr).error.code, "provider_unavailable");
});

await step("serve rejects extra arguments", async () => {
  const { code, stderr } = await run(["serve", "--port", "1"]);
  assert.equal(code, 1);
  assert.equal(JSON.parse(stderr).error.code, "invalid_arguments");
});

await step("serve answers /health, /providers, /limits and /openapi.json", async () => {
  const port = await freePort();
  const [file, argv] = command(["serve"]);
  const child = spawn(file, argv, { cwd: project, env: { ...env, PORT: String(port) }, windowsHide: true });
  const base = `http://127.0.0.1:${port}`;
  try {
    let health;
    for (let attempt = 0; attempt < 100 && !health; attempt++) {
      health = await fetch(base + "/health").then(reply => reply.json(), () => undefined);
      if (!health) await new Promise(wait => setTimeout(wait, 100));
    }
    assert.deepEqual(health, { status: "ok" });
    assert.equal((await (await fetch(base + "/providers")).json()).providers.length, 9);
    assert.equal((await (await fetch(base + "/limits")).json()).maxUrlsPerBatch, 500);
    const openapi = await (await fetch(base + "/openapi.json")).json();
    assert.equal(openapi.openapi, "3.1.0");
    assert.equal(openapi.info.version, version);
    assert.ok(Object.keys(openapi.paths).length > 50);
  } finally {
    child.kill("SIGTERM");
  }
});

await step("mcp negotiates over stdio, lists tools and calls providers", async () => {
  const sdk = (file) => import(pathToFileURL(join(project, "node_modules", "@modelcontextprotocol", "sdk", "dist", "esm", ...file)).href);
  const { Client } = await sdk(["client", "index.js"]);
  const { StdioClientTransport } = await sdk(["client", "stdio.js"]);
  const [file, argv] = command(["mcp"]);
  const client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: file, args: argv, cwd: project, env }));
  try {
    assert.equal(client.getServerVersion()?.version, version);
    const { tools } = await client.listTools();
    assert.ok(tools.some(tool => tool.name === "providers"));
    assert.ok(tools.some(tool => tool.name === "google_queries"));
    assert.ok(tools.every(tool => tool.annotations?.readOnlyHint !== undefined || tool.name === "providers"));
    const reply = await client.callTool({ name: "providers", arguments: {} });
    assert.equal(reply.structuredContent.providers.length, 9);
    const error = await client.callTool({ name: "bing_sites", arguments: {} });
    assert.equal(error.isError, true);
  } finally {
    await client.close();
  }
});

console.log("all checks passed");
