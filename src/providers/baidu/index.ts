import { z } from "zod";
import { GatewayError, httpFailure, operation, requireInProperty, retryAfter, transact, upstreamShape, webUrl, writeStatus } from "../../core.js";
import type { Env } from "../../config.js";
import type { Fetcher, Provider, Quota } from "../../core.js";

const endpointHost = "data.zz.baidu.com";
const maxBatch = 2000;
const dayMs = 86400000;
const permission = "Baidu verified property and site-specific push token";
const keySchema = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/);
const bareHost = z.string().regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i);
const reply = z.object({
  success: z.int().min(0).max(maxBatch),
  remain: z.int().min(0),
  not_same_site: z.array(z.string()).max(maxBatch).optional(),
  not_valid: z.array(z.string()).max(maxBatch).optional(),
});
const failure = z.object({ error: z.int(), message: z.string() });
type Receipt = { remaining: number; observedAt: number };
type Mode = "standard" | "fast";

function submissionMode(env: Env, fast: boolean) {
  const token = fast ? env.BAIDU_FAST_TOKEN : env.BAIDU_TOKEN;
  const daily = fast ? env.BAIDU_FAST_DAILY_QUOTA : env.BAIDU_DAILY_QUOTA;
  const batch = fast ? env.BAIDU_FAST_BATCH_LIMIT : undefined;
  const type = fast ? env.BAIDU_FAST_TYPE : undefined;
  const protocol = env.BAIDU_PUSH_PROTOCOL ?? "https";
  const validTransport = protocol === "https" || (protocol === "http" && env.BAIDU_ALLOW_HTTP === "true");
  const dailyQuota = daily === undefined ? undefined : Number(daily);
  const batchLimit = Number(batch ?? maxBatch);
  const present = Boolean(token || daily || batch || type);
  const valid = Boolean(validTransport && keySchema.safeParse(token).success &&
    (dailyQuota === undefined || (Number.isSafeInteger(dailyQuota) && dailyQuota > 0)) &&
    (!fast || (Boolean(batch) && /^[A-Za-z0-9_-]{1,32}$/.test(type ?? "") && Number.isSafeInteger(batchLimit) &&
      batchLimit > 0 && batchLimit <= maxBatch)));
  return { token, dailyQuota, batchLimit, type, protocol, valid, present };
}

export function baidu(env: Env, fetcher: Fetcher, quota: Quota): Provider {
  const site = env.BAIDU_SITE;
  const propertyIsUrl = webUrl.safeParse(site).success;
  const validSite = propertyIsUrl ? !new URL(site!).search : bareHost.safeParse(site).success;
  const modes = { standard: submissionMode(env, false), fast: submissionMode(env, true) };
  const configured = validSite && (modes.standard.valid || modes.fast.valid);
  const receipts = new Map<Mode, Receipt>();
  const pending = new Map<Mode, Promise<unknown>>();

  function receiptFor(mode: Mode) {
    const item = receipts.get(mode);
    if (item && item.observedAt + dayMs > Date.now()) return item;
    receipts.delete(mode);
    return undefined;
  }

  async function submit(mode: Mode, urls: string[]) {
    const settings = modes[mode];
    if (!site || !settings.token || !settings.valid) {
      throw new GatewayError(503, "baidu_mode_unavailable", "Configure the verified site, push token and transport for this Baidu submission mode.");
    }
    if (urls.length > settings.batchLimit) throw new GatewayError(400, "baidu_batch_limit", "The batch exceeds the configured Baidu URL limit.");
    const normalized = urls.map(url => new URL(url));
    if (new Set(normalized.map(url => url.href)).size !== urls.length) {
      throw new GatewayError(400, "invalid_input", "Duplicate URLs are not accepted.");
    }
    for (const url of normalized) {
      if (propertyIsUrl) requireInProperty(site, url.href);
      else if (url.host.toLowerCase() !== site.toLowerCase()) throw new GatewayError(400, "property_mismatch", "URL is outside the Baidu property.");
    }

    const endpoint = new URL(settings.protocol + "://" + endpointHost + "/urls");
    endpoint.searchParams.set("site", site);
    endpoint.searchParams.set("token", settings.token);
    if (settings.type) endpoint.searchParams.set("type", settings.type);

    const work = (pending.get(mode) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const known = receiptFor(mode);
      if (known && Date.now() - known.observedAt < 60_000 && known.remaining < urls.length) {
        throw new GatewayError(429, "baidu_quota", "Baidu's last response reports insufficient remaining quota.",
          String(Math.ceil((known.observedAt + 60_000 - Date.now()) / 1000)));
      }
      if (settings.dailyQuota !== undefined) quota.take([{
        key: "baidu:" + site.toLowerCase() + ":" + mode, limit: settings.dailyQuota, periodMs: dayMs, cost: urls.length,
      }]);
      if (known) known.remaining -= urls.length;

      const { response, data } = await transact(fetcher, endpoint, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "text/plain; charset=utf-8" },
        body: urls.join("\n"),
      }, "baidu");
      const problem = failure.safeParse(data);
      if (response.status === 429 || (problem.success && /^over quota$/i.test(problem.data.message.trim()))) {
        receipts.set(mode, { remaining: 0, observedAt: Date.now() });
        throw new GatewayError(429, "baidu_quota", "Baidu reports an exhausted daily submission quota.",
          retryAfter(response.headers.get("Retry-After")));
      }
      if (!response.ok) throw httpFailure(response.status, "baidu", retryAfter(response.headers.get("Retry-After")));
      const result = upstreamShape(reply, data, "baidu");
      if (result.success > urls.length) throw new GatewayError(502, "baidu_invalid_response", "Baidu returned an inconsistent submission count.");
      receipts.set(mode, { remaining: result.remain, observedAt: Date.now() });
      return {
        propertyId: site, data: result,
        lifecycle: { status: result.success > 0 ? writeStatus.notified : null, providerAcceptedCount: result.success },
      };
    });
    pending.set(mode, work);
    try { return await work; }
    finally { if (pending.get(mode) === work) pending.delete(mode); }
  }

  const input = z.strictObject({ urls: z.array(webUrl).min(1).max(maxBatch) });
  const write = { method: "POST", permission, write: true } as const;
  return {
    id: "baidu", source: "Baidu Search Resource Platform URL submission", access: permission,
    state: configured ? "configured" : modes.standard.present || modes.fast.present || site ? "invalid_configuration" : "unconfigured",
    operations: {
      quota: operation(z.strictObject({ mode: z.enum(["standard", "fast"]).default("standard") }),
        { method: "GET", permission, fresh: true, verifiesConnection: false, summary: "Read Baidu quota from the last response received by this process" }, ({ mode }) => {
          if (!modes[mode].valid) throw new GatewayError(503, "baidu_mode_unavailable", "The selected Baidu submission mode is unavailable.");
          const state = receiptFor(mode);
          return { propertyId: site, data: {
            mode, remaining: state?.remaining ?? null,
            observedAt: state ? new Date(state.observedAt).toISOString() : null,
            configuredDailyLimit: modes[mode].dailyQuota ?? null,
            batchLimit: modes[mode].batchLimit, transport: modes[mode].protocol,
          } };
        }),
      submit_urls: operation(input, { ...write, accountEnabled: modes.standard.valid, summary: "Submit verified property URLs through Baidu standard push" },
        async ({ urls }) => submit("standard", urls)),
      submit_fast_urls: operation(input, { ...write, accountEnabled: modes.fast.valid, summary: "Submit URLs with an account-approved Baidu fast-push entitlement" },
        async ({ urls }) => submit("fast", urls)),
    },
  };
}
