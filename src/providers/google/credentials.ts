import { z } from "zod";
import { webUrl } from "../../core.js";
import type { Fetcher } from "../../core.js";
import type { Env } from "../../config.js";
import { googleAuth } from "./auth.js";

export const property = z.union([z.string().regex(/^sc-domain:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9][a-z0-9-]*$/).max(265), webUrl]);

export function credentials(env: Env, fetcher: Fetcher, scope: string, indexing = false) {
  try {
    const auth = googleAuth(env, fetcher, scope, indexing);
    return { auth, state: auth ? "configured" as const : "unconfigured" as const };
  } catch { return { state: "invalid_configuration" as const, auth: undefined }; }
}

export function propertyField(fallback: string | undefined) { return fallback ? property.default(fallback) : property; }
