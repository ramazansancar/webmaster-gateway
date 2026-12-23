// Regenerates the operation and parameter sections of the provider pages from the compiled
// gateway (run `pnpm build` in the repository root first), so names, methods, access levels
// and input fields always match the code. Each section sits between marker comments such as
// {/* operations:bing:start */} and {/* operations:bing:end */}; the text in between is replaced.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const docs = join(here, "..", "docs");
const load = file => import(pathToFileURL(join(root, file)).href);
const { createService } = await load("dist/src/runtime.js");
const { readConfig } = await load("dist/src/config.js");
// Use the gateway's own zod copy, so the schemas convert with the version that built them.
const { z } = await load("node_modules/zod/index.js");

const text = {
  en: {
    operation: "Operation", tool: "MCP tool", http: "HTTP", access: "Access", summary: "Summary",
    read: "read", write: "write", destructive: "write + delete", permission: "provider permission",
    field: "Field", type: "Type", required: "Required", default: "Default", yes: "yes", no: "no",
    none: "No parameters.",
    account: "Every operation also accepts `account` (default `default`) to select an account from `ACCOUNTS_FILE`.",
  },
  tr: {
    operation: "İşlem", tool: "MCP aracı", http: "HTTP", access: "Erişim", summary: "Açıklama",
    read: "okuma", write: "yazma", destructive: "yazma + silme", permission: "sağlayıcı izni",
    field: "Alan", type: "Tür", required: "Zorunlu", default: "Varsayılan", yes: "evet", no: "hayır",
    none: "Parametre yok.",
    account: "Her işlem ayrıca `ACCOUNTS_FILE` içinden hesap seçmek için `account` alır (varsayılan `default`).",
  },
};

// Turkish operation summaries and permission descriptions; the English ones come from the code.
// A missing summary fails the build, so a new operation cannot reach the Turkish pages untranslated.
// Permissions that are identifiers (OAuth scopes such as Webmaster.read) stay as they are.
const translations = { tr: JSON.parse(readFileSync(join(here, "catalog.tr.json"), "utf8")) };
const summary = (lang, providerId, name, op) => {
  if (lang === "en") return op.summary;
  const text = translations[lang]?.summaries[providerId + "." + name];
  if (!text) throw new Error(`Missing ${lang} summary for ${providerId}.${name} in scripts/catalog.${lang}.json`);
  return text;
};
const permission = (lang, value) => lang === "en" ? value : translations[lang]?.permissions[value] ?? value;

const service = createService(readConfig({}));
const providers = new Map(service.definitions().filter(({ account }) => account === "default").map(({ provider }) => [provider.id, provider]));

function describeType(spec) {
  if (spec.enum) return spec.enum.map(value => JSON.stringify(value)).join(" | ");
  if (spec.const !== undefined) return JSON.stringify(spec.const);
  if (spec.anyOf || spec.oneOf) return [...new Set((spec.anyOf ?? spec.oneOf).map(describeType))].join(" | ");
  if (spec.type === "array") {
    const item = describeType(spec.items ?? {});
    const count = spec.maxItems !== undefined ? ` ${spec.minItems ?? 0}–${spec.maxItems}` : "";
    return (item.includes(" | ") ? "(" + item + ")" : item) + "[]" + count;
  }
  if (spec.type === "integer" || spec.type === "number") {
    const range = spec.minimum !== undefined && spec.maximum !== undefined ? ` ${spec.minimum}–${spec.maximum}` : "";
    return spec.type + range;
  }
  if (spec.type === "string" && spec.format) return "string (" + spec.format + ")";
  return spec.type ?? "object";
}

const cell = value => value.replaceAll("|", "\\|");
const access = (op, t) => op.destructive ? t.destructive : op.write ? t.write : t.read;

function operations(provider, t, lang) {
  const rows = Object.entries(provider.operations).map(([name, op]) =>
    `| [\`${name}\`](#${name}) | \`${provider.id}_${name}\` | \`${op.method}\` | ${access(op, t)} | ${cell(summary(lang, provider.id, name, op))} |`);
  return [`| ${t.operation} | ${t.tool} | ${t.http} | ${t.access} | ${t.summary} |`, "| --- | --- | --- | --- | --- |", ...rows].join("\n");
}

function parameters(provider, t, lang) {
  const sections = [t.account];
  for (const [name, op] of Object.entries(provider.operations)) {
    const { properties = {}, required = [] } = z.toJSONSchema(op.schema, { target: "draft-2020-12", io: "input" });
    const fields = Object.entries(properties).map(([field, spec]) =>
      `| \`${field}\` | \`${cell(describeType(spec))}\` | ${required.includes(field) ? t.yes : t.no} | ${spec.default === undefined ? "" : "`" + cell(JSON.stringify(spec.default)) + "`"} |`);
    sections.push(`### \`${name}\``,
      `\`${op.method} /v1/${provider.id}/{account}/${name}\` · ${access(op, t)} · ${t.permission}: \`${cell(permission(lang, op.permission))}\``,
      fields.length ? [`| ${t.field} | ${t.type} | ${t.required} | ${t.default} |`, "| --- | --- | --- | --- |", ...fields].join("\n") : t.none);
  }
  return sections.join("\n\n");
}

const marker = /\{\/\* (operations|parameters):([a-z_]+):start \*\/\}\n[\s\S]*?\{\/\* \1:\2:end \*\/\}/g;
let updated = 0;
for (const lang of Object.keys(text)) {
  const dir = join(docs, lang, "providers");
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(name => name.endsWith(".mdx"))) {
    const path = join(dir, file);
    const before = readFileSync(path, "utf8");
    const after = before.replace(marker, (_, kind, id) => {
      const provider = providers.get(id);
      if (!provider) throw new Error(`Unknown provider ${id} in ${path}`);
      const body = kind === "operations" ? operations(provider, text[lang], lang) : parameters(provider, text[lang], lang);
      return `{/* ${kind}:${id}:start */}\n${body}\n{/* ${kind}:${id}:end */}`;
    });
    if (after !== before) { writeFileSync(path, after); updated++; }
  }
}
console.log("catalog: updated", updated, "pages from", providers.size, "providers");

// The README hero images are the source of truth; the site serves copies of them.
const images = join(docs, "public", "img");
mkdirSync(images, { recursive: true });
for (const name of ["hero.svg", "hero.tr.svg"]) copyFileSync(join(root, "docs", "assets", name), join(images, name));
