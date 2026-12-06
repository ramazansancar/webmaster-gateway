import { readFileSync } from "node:fs";
import { z } from "zod";
import { accountId, GatewayError } from "./core.js";

export const providerIds = ["google", "google_indexing", "bing", "yandex", "indexnow", "naver", "seznam", "baidu", "seo"] as const;
export type ProviderId = (typeof providerIds)[number];
export type Env = Record<string, string | undefined>;
const entrySchema = z.strictObject({
  provider: z.enum(providerIds), id: accountId, prefix: z.string().regex(/^[A-Z][A-Z0-9_]{0,30}$/).optional(),
});
export type Account = z.infer<typeof entrySchema>;

const boolean = z.enum(["true", "false"]).default("false").transform(value => value === "true");
const globalSchema = z.object({
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  ALLOW_WRITES: boolean, ALLOW_DELETES: boolean,
  API_TOKEN: z.string().regex(/^[!-~]{32,512}$/).optional(),
  API_TLS_CERT_FILE: z.string().min(1).optional(),
  API_TLS_KEY_FILE: z.string().min(1).optional(),
  ALLOWED_HOSTS: z.string().optional(),
  CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
});

export function readConfig(env: Env = process.env) {
  const parsed = globalSchema.safeParse(env);
  if (!parsed.success) throw new GatewayError(500, "invalid_configuration", "Invalid environment fields: " + parsed.error.issues.map(item => item.path[0]).join(", "));
  const config = parsed.data;
  if (Boolean(config.API_TLS_CERT_FILE) !== Boolean(config.API_TLS_KEY_FILE)) {
    throw new GatewayError(500, "invalid_configuration", "Specify both TLS certificate and key files.");
  }

  let extras: Account[] = [];
  if (env.ACCOUNTS_FILE) {
    try {
      extras = z.array(entrySchema.required({ prefix: true })).max(100).parse(JSON.parse(readFileSync(env.ACCOUNTS_FILE, "utf8").replace(/^\uFEFF/, "")));
    } catch {
      throw new GatewayError(500, "invalid_configuration", "ACCOUNTS_FILE must contain valid provider, id and prefix entries.");
    }
  }
  const accounts: Account[] = [...providerIds.map(provider => ({ provider, id: "default" })), ...extras];
  if (new Set(accounts.map(account => account.provider + "/" + account.id)).size !== accounts.length) {
    throw new GatewayError(500, "invalid_configuration", "Provider account IDs must be unique within each provider.");
  }
  return { ...config, accounts, env };
}

export type Config = ReturnType<typeof readConfig>;
export function accountEnv(env: Env, prefix?: string): Env {
  if (!prefix) return env;
  const leading = prefix + "_";
  return Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith(leading))
    .map(([key, value]) => [key.slice(leading.length), value]));
}
