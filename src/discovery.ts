import { z } from "zod";
import type { Operation } from "./core.js";
import type { Service } from "./service.js";

function inputSchema(op: Operation) {
  const { $schema, ...schema } = z.toJSONSchema(op.schema, { target: "draft-2020-12", io: "input" });
  return schema;
}

type Variant = { schema: ReturnType<typeof inputSchema>; accounts: string[] };
type Description = { provider: string; name: string; op: Operation; variants: Map<string, Variant> };

export function describeOperations(service: Service) {
  const tools = new Map<string, Description>();
  for (const { provider, account } of service.definitions()) {
    for (const [name, op] of Object.entries(provider.operations)) {
      if (op.write && !service.enabled(provider, op)) continue;
      const id = provider.id + "_" + name;
      const tool = tools.get(id) ?? { provider: provider.id, name, op, variants: new Map<string, Variant>() };
      tools.set(id, tool);
      const schema = inputSchema(op);
      const signature = JSON.stringify(schema);
      const variant = tool.variants.get(signature);
      if (variant) variant.accounts.push(account);
      else tool.variants.set(signature, { schema, accounts: [account] });
    }
  }
  return [...tools.values()].map(({ variants, ...tool }) => {
    const choices = [...variants.values()];
    const accounts = choices.flatMap(v => v.accounts);
    const accountField = (ids: string[]) => ({ type: "string" as const, enum: ids,
      ...(ids.includes("default") ? { default: "default" } : {}) });
    const alternatives = choices.map(({ schema, accounts: ids }) => ({
      ...schema, properties: { ...schema.properties, account: accountField(ids) },
      required: [...(schema.required ?? []), ...(ids.includes("default") ? [] : ["account"])],
    }));
    const schema = choices[0]!.schema;
    const properties: NonNullable<typeof schema.properties> = {};
    for (const variant of choices) {
      for (const [name, field] of Object.entries(variant.schema.properties ?? {})) {
        if (!Object.hasOwn(properties, name)) properties[name] = field;
        else if (JSON.stringify(properties[name]) !== JSON.stringify(field)) properties[name] = {};
      }
    }
    return { ...tool, account: accountField(accounts),
      body: choices.length === 1 ? schema : { type: "object" as const, anyOf: choices.map(v => v.schema) },
      properties,
      mcpInput: alternatives.length === 1 ? alternatives[0]! : {
        type: "object" as const, properties: { ...properties, account: accountField(accounts) }, anyOf: alternatives,
      },
    };
  });
}
