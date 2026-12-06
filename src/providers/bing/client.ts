import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { Credentials } from "./index.js";
import { GatewayError, transact } from "../../core.js";
import type { Operation } from "./operations.js";

const KEY_API = "https://ssl.bing.com/webmaster/api.svc/json/";
const OAUTH_API = "https://www.bing.com/webmaster/api.svc/json/";
const TOKEN_ENDPOINT = "https://www.bing.com/webmasters/oauth/token";

const faultCodes: Record<number, [403 | 400 | 404 | 409 | 429 | 502, string, string]> = {
  3: [502, "bing_auth", "Bing rejected the configured API key."],
  4: [429, "bing_throttled", "Bing throttled the account."],
  5: [429, "bing_throttled", "Bing throttled the site."],
  6: [403, "bing_forbidden", "Bing blocked the account."],
  7: [400, "bing_invalid_url", "Bing rejected a URL."],
  8: [400, "bing_invalid_parameter", "Bing rejected a request parameter."],
  10: [403, "bing_forbidden", "Bing could not identify the account."],
  11: [404, "bing_not_found", "Bing could not find the requested resource."],
  12: [409, "bing_conflict", "The resource already exists in Bing."],
  13: [403, "bing_forbidden", "Bing did not allow this operation."],
  14: [403, "bing_forbidden", "The Bing credentials lack access to this resource or operation."],
  16: [502, "bing_deprecated", "Bing has deprecated this operation."],
};
const faultSchema = z.object({ ErrorCode: z.number().int().positive() });
const tokenSchema = z.object({
  access_token: z.string().regex(/^[!-~]+$/),
  expires_in: z.coerce.number().int().positive().max(365 * 86400),
  refresh_token: z.string().min(1).optional(),
});

function retryAfterMs(value?: string): number | undefined {
  if (!value) return undefined;
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(delay) ? Math.max(0, delay) : undefined;
}

function bingError(response: Response, body: unknown) {
  const fault = faultSchema.safeParse(body);
  const code = fault.success ? fault.data.ErrorCode : undefined;
  const header = response.headers.get("Retry-After") ?? undefined;
  const delay = retryAfterMs(header);
  const retryAfter = delay === undefined ? undefined : String(Math.ceil(delay / 1000));
  if (code !== undefined && Object.hasOwn(faultCodes, code)) {
    const mapped = faultCodes[code];
    if (mapped) return new GatewayError(...mapped, retryAfter, code);
  }
  switch (response.status) {
    case 400: return new GatewayError(400, "bing_bad_request", "Bing rejected the request.", undefined, code);
    case 401: return new GatewayError(502, "bing_auth", "Bing rejected the configured credentials.", undefined, code);
    case 403: return new GatewayError(403, "bing_forbidden", "Bing refused access to this resource or operation.", undefined, code);
    case 404: return new GatewayError(404, "bing_not_found", "Bing could not find the requested resource.", undefined, code);
    case 429: return new GatewayError(429, "bing_throttled", "Bing throttled the request.", retryAfter, code);
    default: return new GatewayError(502, "bing_upstream", "Bing returned an upstream error.", retryAfter, code);
  }
}

async function requestJson(fetcher: typeof fetch, url: URL | string, init: RequestInit) {
  const result = await transact(fetcher, url, init, 'bing');
  return { response: result.response, body: result.data, empty: result.empty };
}

export class BingClient {
  private session?: { token: string; refreshAt: number };
  private refreshing?: Promise<string>;
  private refreshToken?: string;

  constructor(
    private readonly credentials: Credentials,
    private readonly fetcher: typeof fetch = fetch,
    private readonly wait: (ms: number) => Promise<unknown> = sleep,
  ) {
    if (credentials.mode === "oauth") this.refreshToken = credentials.refreshToken;
  }

  private async refresh(credentials: Extract<Credentials, { mode: "oauth" }>): Promise<string> {
    const { response, body } = await requestJson(this.fetcher, TOKEN_ENDPOINT, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        refresh_token: this.refreshToken ?? credentials.refreshToken,
      }),
    });
    const parsed = tokenSchema.safeParse(body);
    if (!response.ok || !parsed.success) {
      throw new GatewayError(502, "bing_oauth", "Bing could not refresh the OAuth access token.");
    }
    const token = parsed.data;
    this.refreshToken = token.refresh_token ?? this.refreshToken;
    const lifetime = token.expires_in * 1000;
    this.session = { token: token.access_token, refreshAt: Date.now() + lifetime - Math.min(60_000, lifetime / 10) };
    return token.access_token;
  }

  private authorization(credentials: Exclude<Credentials, { mode: "key" }>): Promise<string> {
    if (credentials.mode === "bearer") return Promise.resolve(credentials.accessToken);
    if (this.session && this.session.refreshAt > Date.now()) return Promise.resolve(this.session.token);
    this.refreshing ??= this.refresh(credentials).finally(() => { this.refreshing = undefined; });
    return this.refreshing;
  }

  private async request(operation: Operation, input: Record<string, unknown>): Promise<unknown> {
    const credentials = this.credentials;
    const url = new URL(operation.bingMethod, credentials.mode === "key" ? KEY_API : OAUTH_API);
    const headers = new Headers({ Accept: "application/json" });
    if (credentials.mode === "key") url.searchParams.set("apikey", credentials.apiKey);
    else headers.set("Authorization", "Bearer " + await this.authorization(credentials));

    const init: RequestInit = { method: operation.bingVerb, headers };
    if (operation.bingVerb === "GET") {
      for (const [key, value] of Object.entries(input)) {
        // Bing takes string arguments as they are: a JSON-quoted URL is rejected
        // with ErrorCode 7 (InvalidUrl) and a quoted query matches nothing.
        url.searchParams.set(key, String(value));
      }
    } else {
      headers.set("Content-Type", "application/json");
      init.body = JSON.stringify(operation.toBody ? operation.toBody(input) : input);
    }

    const { response, body, empty } = await requestJson(this.fetcher, url, init);
    if (!response.ok || faultSchema.safeParse(body).success) throw bingError(response, body);
    if (body !== null && typeof body === "object" && Object.hasOwn(body, "d")) {
      return (body as { d: unknown }).d;
    }
    // Some documented void methods (including RemoveFeed) return an empty body.
    if (operation.write && (empty || body === null)) return null;
    throw new GatewayError(502, "bing_invalid_response", "Bing returned an unexpected response.");
  }

  async call(operation: Operation, input: Record<string, unknown>): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.request(operation, input);
      } catch (error) {
        if (operation.write || attempt >= 2 || !(error instanceof GatewayError)) throw error;
        if (!["bing_throttled", "bing_upstream", "bing_unreachable", "bing_timeout"].includes(error.code)) throw error;
        const delay = retryAfterMs(error.retryAfter) ?? 250 * 2 ** attempt + Math.random() * 100;
        if (delay > 5000) throw error;
        await this.wait(delay);
      }
    }
  }
}
