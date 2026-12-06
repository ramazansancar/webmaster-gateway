import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { GatewayError, upstreamJson, upstreamShape } from "../../core.js";
import type { Fetcher } from "../../core.js";
import type { Env } from "../../config.js";

const tokenUrl = "https://oauth2.googleapis.com/token";
const serviceAccount = z.object({ client_email: z.email(), private_key: z.string(), project_id: z.string().optional() });
const reply = z.object({ access_token: z.string().regex(/^[!-~]+$/), expires_in: z.int().positive() });

export function googleAuth(env: Env, fetcher: Fetcher, scope: string, indexing = false) {
  const token = indexing ? env.GOOGLE_INDEXING_ACCESS_TOKEN : env.GOOGLE_ACCESS_TOKEN;
  const file = indexing ? env.GOOGLE_INDEXING_SERVICE_ACCOUNT_FILE ?? env.GOOGLE_SERVICE_ACCOUNT_FILE : env.GOOGLE_SERVICE_ACCOUNT_FILE;
  if (token) {
    if (!/^[!-~]+$/.test(token)) throw new Error("Invalid Google token");
    return { token: async () => token, project: env.GOOGLE_PROJECT_ID, identity: token };
  }
  const email = env.SERVICE_CLIENT_EMAIL;
  const encoded = env.PRIVATE_KEY_BTOA;
  let makeBody: () => URLSearchParams;
  let project = env.GOOGLE_PROJECT_ID;
  let identity: string;
  if (file || email || encoded) {
    const credentials = file ? serviceAccount.parse(JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))) : serviceAccount.parse({
      client_email: email, private_key: Buffer.from(encoded ?? "", "base64").toString("utf8").replaceAll("\\n", "\n").trim(),
    });
    project ??= credentials.project_id;
    identity = credentials.client_email;
    const key = createPrivateKey(credentials.private_key);
    if (key.asymmetricKeyType !== "rsa") throw new Error("Invalid Google service-account key");
    makeBody = () => {
      const iat = Math.floor(Date.now() / 1000);
      const payload = JSON.stringify({ iss: credentials.client_email, scope, aud: tokenUrl, iat, exp: iat + 3600 });
      const unsigned = Buffer.from('{"alg":"RS256","typ":"JWT"}').toString("base64url") + "." + Buffer.from(payload).toString("base64url");
      const assertion = unsigned + "." + sign("RSA-SHA256", Buffer.from(unsigned), key).toString("base64url");
      return new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
    };
  } else if (!indexing && (env.GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_SECRET || env.GOOGLE_REFRESH_TOKEN)) {
    const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_REFRESH_TOKEN: refreshToken } = env;
    if (!clientId || !clientSecret || !refreshToken) throw new Error("Incomplete OAuth credentials");
    identity = refreshToken;
    makeBody = () => new URLSearchParams({ grant_type: "refresh_token", client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken });
  } else return undefined;

  let cached: { token: string; refreshAt: number } | undefined;
  let pending: Promise<string> | undefined;
  return {
    project, identity,
    token() {
      if (cached && cached.refreshAt > Date.now()) return Promise.resolve(cached.token);
      pending ??= (async () => {
        try {
          const data = upstreamShape(reply, await upstreamJson(fetcher, tokenUrl, { method: "POST", body: makeBody() }, "google_oauth", true), "google_oauth");
          const lifetime = data.expires_in * 1000;
          cached = { token: data.access_token, refreshAt: Date.now() + lifetime - Math.min(60_000, lifetime / 10) };
          return data.access_token;
        } catch {
          throw new GatewayError(502, "google_auth", "Google OAuth token exchange failed.");
        }
      })().finally(() => { pending = undefined; });
      return pending;
    },
  };
}
