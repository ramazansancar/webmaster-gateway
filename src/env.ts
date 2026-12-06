import { isAbsolute, dirname, resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { GatewayError } from "./core.js";

const fileSetting = /(?:^|_)(?:ACCOUNTS_FILE|GOOGLE_SERVICE_ACCOUNT_FILE|GOOGLE_INDEXING_SERVICE_ACCOUNT_FILE|GOOGLE_INDEXING_ELIGIBLE_FILE|API_TLS_CERT_FILE|API_TLS_KEY_FILE)$/;

export function loadEnv() {
  const file = resolve(process.env.ENV_FILE ?? ".env");
  try { loadEnvFile(file); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || process.env.ENV_FILE) {
      throw new GatewayError(500, "environment_file", "Could not load the requested environment file.");
    }
    return;
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (value && fileSetting.test(key) && !isAbsolute(value)) process.env[key] = resolve(dirname(file), value);
  }
}
