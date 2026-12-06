import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { GatewayError, webUrl } from "./core.js";

const denied = new BlockList();
for (const [address, size] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) denied.addSubnet(address, size, "ipv4");
for (const [address, size] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  denied.addSubnet(address, size, "ipv6");
}
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");

export function publicAddress(address: string) {
  if (isIP(address) === 4) return !denied.check(address, "ipv4");
  return isIP(address) === 6 && globalV6.check(address, "ipv6") && !denied.check(address, "ipv6");
}

interface Redirect { from: string; status: number; to: string }
export interface PublicResponse { url: string; status: number; headers: Headers; bytes: Buffer; redirects?: Redirect[] }
type Address = { address: string; family: number };
type Lookup = (hostname: string) => Promise<Address[]>;
type ReadWire = (url: URL, address: Address, limit: number, signal: AbortSignal) => Promise<PublicResponse>;
export type PublicFetch = (url: string, options?: { maxBytes?: number; redirects?: number; sameOrigin?: boolean }) => Promise<PublicResponse>;

async function readWire(url: URL, address: Address, limit: number, signal: AbortSignal): Promise<PublicResponse> {
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  const servername = url.hostname.replace(/^\[|\]$/g, "");
  return new Promise((resolve, reject) => {
    const req = send({
      protocol: url.protocol, hostname: address.address, family: address.family,
      port: url.port || undefined, path: url.pathname + url.search, agent: false, signal,
      headers: { Host: url.host, "User-Agent": "webmaster-gateway/0.1", "Accept-Encoding": "identity" },
      ...(url.protocol === "https:" && !isIP(servername) ? { servername } : {}),
    }, res => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(res.headers)) {
        for (const item of ([] as string[]).concat(value ?? [])) headers.append(name, item);
      }
      const status = res.statusCode ?? 502;
      if (status >= 300 && status < 400 && headers.has("location")) {
        res.destroy();
        resolve({ url: url.href, status, headers, bytes: Buffer.alloc(0) });
        return;
      }
      let bytes = 0;
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > limit) {
          reject(new GatewayError(502, "target_body_too_large", "Public document exceeds the configured read limit."));
          res.destroy();
        } else chunks.push(chunk);
      });
      res.once("end", () => resolve({ url: url.href, status, headers, bytes: Buffer.concat(chunks) }));
      res.once("error", reject);
    });
    req.once("error", reject);
    req.end();
  });
}

function targetError() {
  return new GatewayError(400, "unsafe_target", "Target must resolve exclusively to public web addresses on the default HTTP(S) port.");
}

export function createPublicFetch(
  resolve: Lookup = hostname => lookup(hostname, { all: true }),
  read: ReadWire = readWire,
): PublicFetch {
  return async (value, { maxBytes = 2 * 1024 * 1024, redirects = 4, sameOrigin = false } = {}) => {
    const signal = AbortSignal.timeout(10_000);
    const followed: Redirect[] = [];
    let next = value;
    let original: URL | undefined;
    for (let depth = 0; depth <= redirects; depth++) {
      if (!webUrl.safeParse(next).success) throw targetError();
      const url = new URL(next);
      original ??= url;
      const name = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
      const literalFamily = isIP(name);
      if (url.port || (!literalFamily && (!name.includes(".") || /(?:^|\.)(?:local|localhost|internal|home|invalid|test|onion|example)$/i.test(name))) ||
          (sameOrigin && original.origin !== url.origin)) throw targetError();
      try {
        const answers = literalFamily ? [{ address: name, family: literalFamily }] : await new Promise<Address[]>((done, fail) => {
          const abort = () => fail(signal.reason);
          if (signal.aborted) { abort(); return; }
          signal.addEventListener("abort", abort, { once: true });
          void resolve(name).then(done, fail).finally(() => signal.removeEventListener("abort", abort));
        });
        const address = answers[0];
        if (!address || answers.some(item => item.family !== isIP(item.address) || !publicAddress(item.address))) throw targetError();
        const reply = await read(url, address, maxBytes, signal);
        const location = reply.headers.get("location");
        if (![301, 302, 303, 307, 308].includes(reply.status) || !location) return { ...reply, redirects: followed };
        const target = URL.parse(location, url);
        if (!target || (url.protocol === "https:" && target.protocol !== "https:")) throw targetError();
        target.hash = "";
        followed.push({ from: url.href, status: reply.status, to: target.href });
        next = target.href;
      } catch (error) {
        if (error instanceof GatewayError) throw error;
        throw new GatewayError(signal.aborted ? 504 : 502, "public_fetch_failed", "Public web request failed.");
      }
    }
    throw new GatewayError(502, "redirect_limit", "Public web redirect limit exceeded.");
  };
}
