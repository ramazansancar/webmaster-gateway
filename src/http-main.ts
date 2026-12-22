import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { serve } from "@hono/node-server";
import { publicError } from "./core.js";
import { loadEnv } from "./env.js";
import { createApp } from "./http.js";
import { createService } from "./runtime.js";

try {
  loadEnv();
  const service = createService();
  const config = service.config;
  const app = createApp(service);
  const options = { fetch: app.fetch, hostname: config.HOST, port: config.PORT };
  const tls = config.API_TLS_CERT_FILE && config.API_TLS_KEY_FILE;
  const server = tls
    ? serve({ ...options, createServer, serverOptions: { cert: readFileSync(config.API_TLS_CERT_FILE!), key: readFileSync(config.API_TLS_KEY_FILE!) } })
    : serve(options);
  // Report the bound socket rather than configuration values.
  server.once("listening", () => {
    const bound = server.address();
    const where = bound && typeof bound === "object" ? bound.address + " port " + bound.port : "its configured address";
    console.error("Webmaster Gateway listening on " + where + (tls ? " with TLS" : ""));
  });
  server.once("error", () => { console.error("HTTP listener could not start."); process.exitCode = 1; });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => server.close());
} catch (error) {
  console.error(JSON.stringify(publicError(error).body));
  process.exitCode = 1;
}
