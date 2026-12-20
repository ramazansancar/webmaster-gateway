import { GatewayError, stableKey } from "./core.js";
import type { Operation, Output, Provider } from "./core.js";
import type { Config } from "./config.js";

interface Entry { account: string; provider: Provider }
type Connection = "not_checked" | "verified" | "upstream_error";

function available(provider: Provider, op: Operation) {
  return provider.state === "configured" || (op.publicRead === true && !op.write && provider.state !== "disabled");
}

export class Service {
  private readonly providers = new Map<string, Entry>();
  private readonly connections = new Map<string, Connection>();
  private readonly cache = new Map<string, { expires: number; output: Output }>();
  private readonly pending = new Map<string, Promise<Output>>();

  constructor(readonly config: Config, entries: Entry[]) {
    for (const entry of entries) this.providers.set(entry.provider.id + "/" + entry.account, entry);
  }

  catalog() {
    return [...this.providers].map(([key, { provider, account }]) => ({
      provider: provider.id, account, source: provider.source, access: provider.access,
      state: provider.state, connection: this.connections.get(key) ?? "not_checked",
      unavailable: provider.unavailable,
      operations: Object.entries(provider.operations).map(([name, op]) => ({
        name, summary: op.summary, method: op.method, permission: op.permission,
        enabled: this.enabled(provider, op),
        write: Boolean(op.write), destructive: Boolean(op.destructive),
      })),
    }));
  }

  definitions() { return [...this.providers.values()]; }

  enabled(provider: Provider, op: Operation) {
    return available(provider, op) && op.accountEnabled !== false && this.allowed(op);
  }

  private allowed(op: Operation) {
    return (!op.write || this.config.ALLOW_WRITES) && (!op.destructive || this.config.ALLOW_DELETES);
  }

  async run(providerId: string, account: string, name: string, input: unknown) {
    const key = providerId + "/" + account;
    const provider = this.providers.get(key)?.provider;
    if (!provider) throw new GatewayError(404, "unknown_provider_or_account", "Provider or account does not exist.");
    const op = Object.hasOwn(provider.operations, name) ? provider.operations[name] : undefined;
    if (!op && !provider.unavailable) throw new GatewayError(404, "unknown_operation", "Provider operation does not exist.");
    if (!op || !available(provider, op)) {
      const reason = provider.state === "disabled" ? provider.source + " is disabled in the gateway configuration."
        : "Provider credentials are not configured.";
      throw new GatewayError(503, "provider_unavailable", provider.unavailable ?? reason);
    }
    if (!this.allowed(op)) throw new GatewayError(403, "writes_disabled", "Enable the matching write and deletion settings for this operation.");

    const bypass = op.write || op.fresh || this.config.CACHE_TTL_SECONDS === 0;
    const resolve = async () => {
      try {
        const result = await op.run(input);
        if (op.verifiesConnection !== false) this.connections.set(key, "verified");
        return result;
      } catch (error) {
        // Invalid requests and missing records describe the input, not the provider connection.
        if (!op.publicRead && error instanceof GatewayError &&
            (error.status >= 500 || /_auth$/.test(error.code) || (/_rejected$/.test(error.code) && error.status === 403))) {
          this.connections.set(key, "upstream_error");
        }
        throw error;
      }
    };
    const out = (output: Output, cache: string) => ({
      provider: providerId, account, source: provider.source, operation: name, cache, data: output.data,
      ...(output.propertyId === undefined ? {} : { propertyId: output.propertyId }),
      ...(output.report === undefined ? {} : { report: output.report }),
      ...(output.lifecycle === undefined ? {} : { lifecycle: output.lifecycle }),
    });

    if (bypass) {
      try { return out(await resolve(), "BYPASS"); }
      finally {
        if (op.write) { this.cache.clear(); this.pending.clear(); }
      }
    }
    const cacheKey = stableKey([key, name, input]);
    const hit = this.cache.get(cacheKey);
    if (hit) {
      this.cache.delete(cacheKey);
      if (hit.expires > Date.now()) {
        this.cache.set(cacheKey, hit);
        return out(hit.output, "HIT");
      }
    }
    const inFlight = this.pending.get(cacheKey);
    if (inFlight) return out(await inFlight, "HIT");

    const promise = resolve();
    this.pending.set(cacheKey, promise);
    try {
      const output = await promise;
      if (this.pending.get(cacheKey) === promise) {
        this.cache.set(cacheKey, { output, expires: Date.now() + this.config.CACHE_TTL_SECONDS * 1000 });
        const oldest = this.cache.keys().next().value;
        if (this.cache.size > 64 && oldest !== undefined) this.cache.delete(oldest);
      }
      return out(output, "MISS");
    } finally {
      if (this.pending.get(cacheKey) === promise) this.pending.delete(cacheKey);
    }
  }
}
