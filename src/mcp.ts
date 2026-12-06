import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { describeOperations } from "./discovery.js";
import { accountId, GatewayError, publicError } from "./core.js";
import { version } from "./runtime.js";
import type { Service } from "./service.js";

export function createMcpServer(service: Service) {
  const server = new Server({ name: "webmaster-gateway", version }, { capabilities: { tools: {} } });
  const tools = new Map(describeOperations(service).map(({ provider, name, op, mcpInput }) => {
    const id = provider + "_" + name;
    const description: Tool = {
      name: id, description: op.summary, inputSchema: mcpInput as Tool["inputSchema"],
      annotations: { readOnlyHint: !op.write, destructiveHint: Boolean(op.destructive), openWorldHint: true },
    };
    return [id, { description, provider, operation: name, mcpData: op.mcpData }] as const;
  }));
  const providers: Tool = { name: "providers", description: "List provider capabilities, accounts and connection state",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true } };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [providers, ...[...tools.values()].map(item => item.description)] }));

  const result = (value: Record<string, unknown>, isError = false) => ({
    structuredContent: value,
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    ...(isError ? { isError } : {}),
  });
  server.setRequestHandler(CallToolRequestSchema, async request => {
    try {
      const { name, arguments: args = {} } = request.params;
      if (name === "providers") {
        if (Object.keys(args).length) throw new GatewayError(400, "invalid_input", "Providers does not take arguments.");
        return result({ providers: service.catalog() });
      }
      const target = tools.get(name);
      if (!target) throw new GatewayError(404, "unknown_operation", "Tool does not exist.");
      const { account = "default", ...input } = args;
      if (typeof account !== "string" || !accountId.safeParse(account).success) throw new GatewayError(400, "invalid_input", "Invalid account ID.");
      const output = await service.run(target.provider, account, target.operation, input);
      return result(target.mcpData ? { ...output, data: target.mcpData(output.data) } : output);
    } catch (error) {
      return result(publicError(error).body, true);
    }
  });
  return server;
}
