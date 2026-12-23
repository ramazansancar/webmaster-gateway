import { accountEnv, readConfig } from "./config.js";
import type { Config } from "./config.js";
import { Quota } from "./core.js";
import type { Fetcher, Provider } from "./core.js";
import { createPublicFetch } from "./public-web.js";
import type { PublicFetch } from "./public-web.js";
import { Service } from "./service.js";
import { bing } from "./providers/bing/index.js";
import { google, googleIndexing } from "./providers/google/index.js";
import { indexnow } from "./providers/indexnow/index.js";
import { naver } from "./providers/naver/index.js";
import { seo } from "./providers/seo/index.js";
import { yandex } from "./providers/yandex/index.js";
import { seznam } from "./providers/seznam/index.js";
import { baidu } from "./providers/baidu/index.js";

export const version = "0.3.1";
export function createService(config: Config = readConfig(), fetcher: Fetcher = fetch, publicFetch: PublicFetch = createPublicFetch()) {
  const quota = new Quota();
  const entries = config.accounts.map(({ id, provider, prefix }) => {
    const env = accountEnv(config.env, prefix);
    const adapters: Record<typeof provider, () => Provider> = {
      google: () => google(env, fetcher, quota),
      google_indexing: () => googleIndexing(env, fetcher, publicFetch, quota),
      bing: () => bing(env, fetcher),
      yandex: () => yandex(env, fetcher),
      indexnow: () => indexnow(env, fetcher, publicFetch),
      naver: () => naver(env, fetcher, quota),
      seo: () => seo(publicFetch),
      seznam: () => seznam(env, fetcher, quota),
      baidu: () => baidu(env, fetcher, quota),
    };
    return { account: id, provider: adapters[provider]() };
  });
  return new Service(config, entries);
}
