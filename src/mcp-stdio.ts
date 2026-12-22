#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { publicError } from "./core.js";
import { loadEnv } from "./env.js";
import { createMcpServer } from "./mcp.js";
import { createService } from "./runtime.js";

try {
  loadEnv();
  await createMcpServer(createService()).connect(new StdioServerTransport());
} catch (error) {
  console.error(JSON.stringify(publicError(error).body));
  process.exitCode = 1;
}
