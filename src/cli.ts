#!/usr/bin/env node
import { createReadStream, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { accountId, GatewayError, publicError } from "./core.js";
import { loadEnv } from "./env.js";
import { createService } from "./runtime.js";
import { CONTENT_JSON_BYTES, DEFAULT_JSON_BYTES, inputByteLimit } from "./limits.js";
import type { Service } from "./service.js";

const usage = [
  "webmaster-gateway serve      Start the HTTP API",
  "webmaster-gateway mcp        Start the stdio MCP server",
  "webmaster-gateway providers",
  "webmaster-gateway <provider> <operation> [--account ID] [--input JSON | --file PATH] [--raw]",
  "webmaster-gateway <provider,provider,...> <operation> [--account ID] [--input JSON | --file PATH]",
  "webmaster-gateway batch (--input JSON | --file PATH)",
  "Use --file - to read JSON from stdin.",
].join("\n");
const help = ["--help", "-h", "help"];
const batchSchema = z.array(z.strictObject({
  provider: accountId,
  account: accountId.default("default"),
  operation: accountId,
  input: z.unknown().default({}),
})).min(1);
type Request = z.output<typeof batchSchema>[number];
type CliResult = { output: string; exitCode?: 1 };

async function readJson(flag: "--file" | "--input", value: string, limit: number) {
  let json = value;
  let bytes = Buffer.byteLength(value);
  try {
    if (flag === "--file") {
      const chunks: Buffer[] = [];
      bytes = 0;
      for await (const chunk of value === "-" ? process.stdin : createReadStream(value)) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.length;
        if (bytes > limit) throw new GatewayError(413, "body_too_large", "JSON input exceeds the size limit.");
        chunks.push(buffer);
      }
      json = Buffer.concat(chunks, bytes).toString("utf8");
    }
    if (bytes > limit) throw new GatewayError(413, "body_too_large", "JSON input exceeds the size limit.");
    return { data: JSON.parse(json.replace(/^\uFEFF/, "")) as unknown, bytes };
  } catch (error) {
    if (error instanceof GatewayError) throw error;
    throw new GatewayError(400, "invalid_json", "Could not read valid JSON input.");
  }
}

async function runBatch(requests: Request[], service: Service): Promise<CliResult> {
  const results = await Promise.all(requests.map(async ({ provider, account, operation, input }) => {
    try {
      const result = await service.run(provider, account, operation, input);
      return { ok: true, status: 200, ...result };
    } catch (error) {
      const { status, body, retryAfter } = publicError(error);
      return { provider, account, operation, ok: false, status, ...body, retryAfter };
    }
  }));
  return { output: JSON.stringify({ results }, null, 2), exitCode: results.some(result => !result.ok) ? 1 : undefined };
}

async function executeCli(args: string[], service: Service): Promise<CliResult> {
  const [provider, name, ...flags] = args;
  if (!provider || help.includes(provider) || (provider === "batch" && name && help.includes(name) && !flags.length)) {
    return { output: usage };
  }
  if (provider === "providers" && !name) return { output: JSON.stringify({ providers: service.catalog() }, null, 2) };
  if (provider === "batch") {
    const [value] = flags;
    if ((name !== "--file" && name !== "--input") || flags.length !== 1 || value === undefined) {
      throw new GatewayError(400, "invalid_arguments", usage);
    }
    const json = await readJson(name, value, CONTENT_JSON_BYTES);
    const batch = batchSchema.safeParse(json.data);
    if (!batch.success) {
      const fields = [...new Set(batch.error.issues.map(issue => issue.path.join(".") || "batch"))];
      throw new GatewayError(400, "invalid_batch", "Invalid batch fields: " + fields.join(", "));
    }
    if (json.bytes > DEFAULT_JSON_BYTES) {
      // Only encoded Bing content receives the larger allowance in a mixed batch.
      let ordinaryBytes = json.bytes;
      for (const request of batch.data) {
        if (inputByteLimit(request.provider, request.operation) === CONTENT_JSON_BYTES &&
            request.input && typeof request.input === "object") {
          const fields = request.input as Record<string, unknown>;
          for (const key of ["httpMessage", "structuredData"]) {
            if (typeof fields[key] === "string") ordinaryBytes -= Buffer.byteLength(fields[key]);
          }
        }
      }
      if (ordinaryBytes > DEFAULT_JSON_BYTES) throw new GatewayError(413, "body_too_large", "Batch JSON exceeds the size limit.");
    }
    return runBatch(batch.data, service);
  }
  if (!name) throw new GatewayError(400, "invalid_arguments", usage);

  let input: unknown = {};
  let account = "default";
  let raw = false;
  let inputFound = false;
  let accountFound = false;

  for (let i = 0; i < flags.length; i++) {
    const flag = flags[i];
    if (flag === "--raw" && !raw) { raw = true; continue; }
    const value = flags[++i];
    if (flag === "--account" && value && !accountFound) { account = value; accountFound = true; continue; }
    if ((flag === "--input" || flag === "--file") && value && !inputFound) {
      input = (await readJson(flag, value, inputByteLimit(provider, name))).data;
      inputFound = true;
      continue;
    }
    throw new GatewayError(400, "invalid_arguments", usage);
  }

  if (provider.includes(",")) {
    const providers = provider.split(",").map(id => id.trim());
    if (raw || !accountId.safeParse(account).success || !accountId.safeParse(name).success ||
        providers.some(id => !accountId.safeParse(id).success) || new Set(providers).size !== providers.length) {
      throw new GatewayError(400, "invalid_arguments", "A provider list requires unique provider IDs, a valid account and operation, and JSON output.");
    }
    return runBatch(providers.map(provider => ({ provider, account, operation: name, input })), service);
  }

  const result = await service.run(provider, account, name, input);
  return { output: raw && typeof result.data === "string" ? result.data.trimEnd() : JSON.stringify(result, null, 2) };
}

export async function runCli(args: string[], service: Service) {
  return (await executeCli(args, service)).output;
}

// npm links bin entries on Linux and macOS, so compare the resolved path of the started script.
const startedAsMain = (script: string | undefined) => {
  try { return !!script && pathToFileURL(realpathSync(script)).href === import.meta.url; } catch { return false; }
};

// serve and mcp hand the process to the HTTP or stdio MCP entry point, which load the environment themselves.
const entryPoints: Record<string, string> = { serve: "./http-main.js", mcp: "./mcp-stdio.js" };

if (startedAsMain(process.argv[1]) && Object.hasOwn(entryPoints, process.argv[2] ?? "")) {
  if (process.argv.length > 3) {
    console.error(JSON.stringify({ error: { code: "invalid_arguments", message: process.argv[2] + " takes no arguments. Configure it with .env or ENV_FILE." } }));
    process.exitCode = 1;
  } else await import(entryPoints[process.argv[2]!]!);
} else if (startedAsMain(process.argv[1])) {
  try {
    loadEnv();
    const { output, exitCode } = await executeCli(process.argv.slice(2), createService());
    console.log(output);
    if (exitCode) process.exitCode = exitCode;
  } catch (error) {
    console.error(JSON.stringify(publicError(error).body));
    process.exitCode = 1;
  }
}
