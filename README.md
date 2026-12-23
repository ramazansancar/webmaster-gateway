# webmaster-gateway

<p align="center">
  <img src="https://raw.githubusercontent.com/ramazansancar/webmaster-gateway/main/docs/assets/hero.svg" alt="Webmaster Gateway: AI agents, the CLI and apps reach Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam, Baidu and technical SEO checks through one self-hosted gateway" width="100%">
</p>

<p align="center"><b>Ask your AI agent, script the CLI or call the REST API. One self-hosted gateway reads and manages your sites in Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam and Baidu.</b></p>

<div align="center">

[![CI](https://github.com/ramazansancar/webmaster-gateway/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ramazansancar/webmaster-gateway/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/webmaster-gateway?style=flat-square)](https://www.npmjs.com/package/webmaster-gateway)
[![npm downloads](https://img.shields.io/npm/dm/webmaster-gateway?style=flat-square)](https://npm-stat.com/charts.html?package=webmaster-gateway)
[![Node.js](https://img.shields.io/node/v/webmaster-gateway?style=flat-square)](https://nodejs.org/)
[![License](https://img.shields.io/npm/l/webmaster-gateway?style=flat-square)](./LICENSE)
[![Socket](https://socket.dev/api/badge/npm/package/webmaster-gateway)](https://socket.dev/npm/package/webmaster-gateway)
[![Bundlephobia](https://img.shields.io/bundlephobia/minzip/webmaster-gateway?style=flat-square)](https://bundlephobia.com/package/webmaster-gateway)
[![Snyk](https://snyk.io/test/npm/webmaster-gateway/badge.svg)](https://security.snyk.io/package/npm/webmaster-gateway)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18591/badge)](https://www.bestpractices.dev/projects/18591)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ramazansancar/webmaster-gateway/badge)](https://scorecard.dev/viewer/?uri=github.com/ramazansancar/webmaster-gateway)
[![npmgraph](https://img.shields.io/badge/npmgraph-dependency%20graph-cb3837?style=flat-square&logo=npm)](https://npmgraph.js.org/?q=webmaster-gateway)
[![GitHub stars](https://img.shields.io/github/stars/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/stargazers)
[![Last commit](https://img.shields.io/github/last-commit/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/commits/main)
[![Platforms](https://img.shields.io/badge/Linux%20%7C%20macOS%20%7C%20Windows-4493F8?style=flat-square)](#npm-package)
[![MCP](https://img.shields.io/badge/MCP-stdio-6e56cf?style=flat-square)](#mcp)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.1-6BA539?style=flat-square&logo=openapiinitiative&logoColor=white)](#http-and-reports)
[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](#docker-compose)

[Quick start](#quick-start) · [MCP](#mcp) · [Providers](#connect-providers) · [Documentation](https://ramazansancar.github.io/webmaster-gateway/) · [Türkçe](Readme_tr-TR.md)

</div>

## What you can do

- **Ask an AI agent about your sites.** Connect `webmaster-gateway mcp` to Claude, Cursor or any MCP client. The agent can compare this week's Google clicks with last week (`google_compare`), check whether a page is indexed in Bing and Seznam (`bing_url_info`, `seznam_document`) or read Google's generative AI performance (`scope: "generativeAi"`).
- **Run reports from the terminal.** `webmaster-gateway google queries --input '{"days":28,"format":"md"}' --raw` prints a Markdown table. `webmaster-gateway "google,bing,yandex" sites` runs one operation against several engines in parallel, and `batch` takes a JSON list of different requests.
- **Serve dashboards and scripts.** `webmaster-gateway serve` exposes every operation under `/v1/{provider}/{account}/{operation}`, described by `GET /openapi.json`.
- **Keep control.** Writes and deletes stay off until you enable them. Credentials stay on your server. Quotas, retries and caching follow each provider's documented limits, and errors keep the provider's HTTP status.

The [provider pages](https://ramazansancar.github.io/webmaster-gateway/providers/) record access requirements, endpoint quotas, pricing sources and [verification dates](https://ramazansancar.github.io/webmaster-gateway/reference/verification). [Other engines and candidates](https://ramazansancar.github.io/webmaster-gateway/providers/candidates) covers regional and independent engines such as Brave, Qwant, Marginalia and YaCy.

## Quick start

Use a current, security-patched Node.js release at or above 22.18 and pnpm 10.34.10.

### Linux and macOS

```sh
cp .env.example .env
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

From a second terminal, list providers and make a public SEO read.

```sh
curl -fsS http://127.0.0.1:8787/providers
curl -fsS http://127.0.0.1:8787/v1/seo/default/url_check \
  -H 'Content-Type: application/json' \
  --data '{"url":"https://example.com/"}'
pnpm cli providers
```

### Windows CMD

```bat
copy .env.example .env
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Run the first read from another CMD window.

```bat
curl.exe -fsS http://127.0.0.1:8787/providers
curl.exe -fsS http://127.0.0.1:8787/v1/seo/default/url_check ^
  -H "Content-Type: application/json" ^
  --data "{\"url\":\"https://example.com/\"}"
pnpm cli providers
```

In PowerShell, you can use `Copy-Item .env.example .env` and `pnpm.cmd`. For a simple HTTP read, run `Invoke-RestMethod 'http://127.0.0.1:8787/providers'`.

### npm package

Install the published package to run the gateway without a checkout. The `webmaster-gateway` command runs CLI operations, `webmaster-gateway serve` starts the HTTP API and `webmaster-gateway mcp` starts the stdio MCP server.

```sh
npm install -g webmaster-gateway
webmaster-gateway providers
webmaster-gateway serve
```

The commands read `.env` from the current directory, or the file named in `ENV_FILE`. Relative credential paths in that file resolve against its directory. Start from [`.env.example`](.env.example), which the package also includes. The same commands work in Windows CMD and PowerShell. To run a single command without installing, use `npx -y webmaster-gateway providers`.

### Docker Compose

```sh
docker compose up -d --build
docker compose logs gateway
docker compose exec -T gateway node dist/src/cli.js providers
```

Compose publishes `127.0.0.1:8787` on the host. Set `GATEWAY_HTTP_PORT` to change the host port. Store Google credentials, TLS files and account definitions under `secrets/`. Compose mounts that directory read-only at `/app/secrets`, so `GOOGLE_SERVICE_ACCOUNT_FILE=./secrets/google.json` works in both environments. On Linux, grant the container's `node` user read access to the files it needs and keep the Compose network dedicated to trusted containers.

### Prebuilt image

Every push to `main` publishes `ghcr.io/ramazansancar/webmaster-gateway:edge`, and every `v*` tag publishes the version tags and `latest`, for `linux/amd64` and `linux/arm64`.

```sh
docker run --rm -p 127.0.0.1:8787:8787 \
  -e HOST=0.0.0.0 -e COMPOSE_LOOPBACK_ONLY=true \
  --env-file .env -v "$PWD/secrets:/app/secrets:ro" \
  --read-only --cap-drop ALL \
  ghcr.io/ramazansancar/webmaster-gateway:latest
```

`COMPOSE_LOOPBACK_ONLY=true` lets the container listen on `0.0.0.0` without `API_TOKEN` only while the host port stays on `127.0.0.1`. For CLI or MCP, run `node dist/src/cli.js <args>` or `node dist/src/cli.js mcp` in the same image with `-i`.

### HTTPS deployment

Use the [deployment guide](https://ramazansancar.github.io/webmaster-gateway/guide/deployment#https) for a reverse proxy or native Node TLS. Provider-specific steps are on the [Baidu](https://ramazansancar.github.io/webmaster-gateway/providers/baidu#transport) and [Seznam](https://ramazansancar.github.io/webmaster-gateway/providers/seznam#setup) pages.

## Connect providers

Set the relevant variables from [`.env.example`](.env.example), then run the corresponding read. Replace sample properties with sites you manage.

| Provider | Setup | First read |
| --- | --- | --- |
| Google Search Console | Enable the Search Console API in Google Cloud, add your service account to the property and set `GOOGLE_SERVICE_ACCOUNT_FILE`. User OAuth refresh credentials (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`) or `GOOGLE_ACCESS_TOKEN` also work. `GOOGLE_SITE_URL` is optional. For sitemap writes, set `GOOGLE_WRITE_SCOPE=true` and use the `webmasters` scope. | `pnpm cli google sites` |
| Google Indexing API | Enable the separate Indexing API and give the service account owner access to the Search Console property. Obtain an approved production quota. Set `ENABLE_GOOGLE_INDEXING=true` and `GOOGLE_INDEXING_SERVICE_ACCOUNT_FILE` or `GOOGLE_INDEXING_ACCESS_TOKEN`. | `pnpm cli google_indexing metadata --file inspection.json` |
| Bing Webmaster Tools | Generate a key in Bing Webmaster Tools and set `BING_API_KEY`. For OAuth, use `BING_ACCESS_TOKEN` or set `BING_CLIENT_ID`, `BING_CLIENT_SECRET` and `BING_REFRESH_TOKEN`. `BING_SITE_URL` is optional. | `pnpm cli bing sites` |
| Yandex Webmaster | Register a Yandex OAuth application, obtain `webmaster:hostinfo` for reads and `webmaster:verify` for management, then set `YANDEX_ACCESS_TOKEN`. The gateway discovers the token's user ID. You can supply `YANDEX_USER_ID` explicitly. Verify the property and review the partner conditions in the Yandex documentation. | `pnpm cli yandex sites` |
| IndexNow | Set `INDEXNOW_HOST` and `INDEXNOW_KEY`. Publish the UTF-8 `<key>.txt` file at the HTTPS root, or configure a same-host `INDEXNOW_KEY_LOCATION`. URLs must fall within the selected key-file directory. | `pnpm cli indexnow verify_key` |
| Naver Search Advisor | Obtain a Bearer token from an approved Crawl Request API partnership. Set `NAVER_ACCESS_TOKEN`, `NAVER_SITE_URL` and, if available, `NAVER_DAILY_QUOTA`. The verify operation checks submission syntax. | `pnpm cli naver verify --file naver-verify.json` |
| Seznam Webmaster | Verify the property and generate its API key in Seznam Webmaster. Set `SEZNAM_SITE_URL` and `SEZNAM_API_KEY` for the site overview, URL samples, URL details and index history. Recrawl requires property write rights. | `pnpm cli seznam database_info` (public), then `pnpm cli seznam site` (property key) |
| Baidu Search Resource Platform | Set `BAIDU_SITE` and `BAIDU_TOKEN` from the verified site's standard submission panel. The gateway supports standard push and account-configured fast push. Check the [provider transport](https://ramazansancar.github.io/webmaster-gateway/providers/baidu#transport) from your server. | `pnpm cli baidu quota` |

Provider setup references [Google Search Console OAuth](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing), [Google Indexing prerequisites](https://developers.google.com/search/apis/indexing-api/v3/prereqs), [Bing OAuth](https://learn.microsoft.com/en-us/bingwebmaster/oauth2), [Yandex OAuth](https://yandex.ru/dev/webmaster/doc/en/tasks/how-to-get-oauth) and [Naver Crawl Request API](https://searchadvisor.naver.com/guide/crawl-request-api).

Baidu `quota` reports the last receipt in the same gateway process. Before any push it reports the configured limits and unknown remaining quota. The credential stays unverified until an approved write succeeds.

A sample `inspection.json` contains `{"siteUrl":"sc-domain:example.com","url":"https://example.com/jobs/1"}`. A sample `naver-verify.json` contains `{"urls":["https://example.com/article"],"type":"update"}`.

### Multiple accounts

Set `ACCOUNTS_FILE=./secrets/accounts.json`. The file maps provider account IDs to environment variable prefixes.

```json
[
  { "provider": "bing", "id": "agency", "prefix": "AGENCY" },
  { "provider": "google", "id": "editorial", "prefix": "EDITORIAL" }
]
```

The Bing account uses `AGENCY_BING_API_KEY` and the Google account uses `EDITORIAL_GOOGLE_SERVICE_ACCOUNT_FILE`. The unprefixed account is `default`. Select another account using the HTTP path, CLI `--account agency` or MCP argument `"account":"agency"`. Provider property IDs stay distinct, including Google domain and URL-prefix properties.

## Bing Webmaster

The gateway provides 33 reads and 24 writes for Bing. To read crawl settings, save `{"siteUrl":"https://example.com/"}` as `site.json`, using the exact property returned by `bing sites`. In MCP, call `bing_crawl_settings` with the same JSON. [Complete Bing operation list](https://ramazansancar.github.io/webmaster-gateway/providers/bing)

Linux and macOS

```sh
curl -fsS -G http://127.0.0.1:8787/v1/bing/default/crawl_settings --data-urlencode 'siteUrl=https://example.com/'
pnpm --silent cli bing crawl_settings --file - < site.json
curl -fsS http://127.0.0.1:8787/limits
```

Windows CMD

```bat
curl.exe -fsS -G http://127.0.0.1:8787/v1/bing/default/crawl_settings --data-urlencode "siteUrl=https://example.com/"
pnpm --silent cli bing crawl_settings --file - < site.json
curl.exe -fsS http://127.0.0.1:8787/limits
```

- Set `BING_SITE_URL` for frequently used site reads and submissions. Site registration, verification, removal and granting or revoking roles always require an explicit `siteUrl`.
- `GET /providers` shows the full catalog and whether each operation is enabled per account. OpenAPI and MCP list a write operation when at least one configured account has it enabled. Writes require `ALLOW_WRITES=true`. Operations marked `destructive`, including applying URL blocks, also require `ALLOW_DELETES=true`.
- `url_children` accepts the integer filters `CrawlDateFilter`, `DiscoveredDateFilter`, `DocFlagsFilters` and `HttpCodeFilters`. They default to zero. The gateway sends them in Bing’s nested `filterProperties` object.
- For ownership verification and delegation codes, use the HTTP or CLI results of `sites` and `site_roles`. The MCP text and structured results omit `AuthenticationCode`, `DnsVerificationCode` and `DelegatedCode`.
- Read `submission_quota` for URL submissions and `content_quota` for content submissions. For `submit_content`, encode the complete HTTP response in `httpMessage` and optional markup in `structuredData` using Base64. Their combined decoded limit is 10 MiB. HTTP and CLI allow 16 MiB of JSON for this operation and 4 MiB for ordinary requests. Use `--file PATH` or `--file -` for large inputs. A CLI batch also accepts stdin and shares one 16 MiB ceiling, with at most 4 MiB outside the encoded content.
- A successful `fetch_url` reports `recrawl_requested`. URL and content submissions report `notification_received`. Use `url_info` to read Bing’s subsequent crawl and index information.
- `url_backlinks` accepts the target as `link` or `url`. For Bing reads, pass `"dateFormat":"iso"` to return timestamps in top-level records as ISO 8601 UTC. Bing's unset sitemap timestamp at the Windows FILETIME epoch is returned as `null`, as are timestamp strings that cannot be parsed as an instant. Calendar dates and report periods retain their date values. The default keeps the provider's date strings.

## HTTP and reports

`GET /health` checks the service. `GET /providers` lists capabilities, permissions and account status. `GET /openapi.json` describes operation-specific schemas and methods. Run operations under `/v1/{provider}/{account}/{operation}`. GET operations accept query fields or a single JSON `input` parameter. POST and DELETE operations accept an `application/json` body. Structured read operations such as analytics and SEO checks use POST and remain available in read-only mode.

- Google Search Console exposes `analytics`, `queries`, `pages`, `countries`, `devices`, `timeseries`, `url_analytics`, `summary`, `compare` and `export`. Use `rowLimit`, `startRow` and `limit` for pagination and report size.
- Filters can use `dimensionFilterGroups`, `filterLists` or shorthand such as `["page:contains:/blog/"]`. The `webMultimodal` type covers supported multimodal search. `brandedClassification` is available for eligible top-level properties from February 21, 2026.
- Set `"scope":"generativeAi"` to read performance in Google's generative AI features only. The default `overall` includes them. This scope supports the `web`, `webMultimodal` and `discover` types and data from May 18, 2026. Group or filter by `page`, `country`, `device`, `date` or `hour`. A `query`, `searchAppearance` or `brandedClassification` grouping or filter returns `invalid_analytics` before any Google request. Google returns no position, so the totals report `null` and CSV and Markdown omit the column. `summary` skips its query breakdown, and the default `export` sections omit `query`. When no row is returned, `report.missingDataReason` is `no_rows_returned_no_generative_ai_impressions`. [Google's query reference](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) · [Announcement](https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms)
- Compare with the immediately preceding period of the same length, or specify `compareStartDate` and `compareEndDate`. Reports retain provider, property, source, period, time zone and data availability where supplied. Missing observations remain `null`.
- Use `"format":"csv"` or `"format":"md"` for a text report. On single-table HTTP requests, set `Accept: text/csv` or `Accept: text/markdown` to receive the raw download and `X-Report-*` metadata headers. CLI `--raw` prints the table. Multi-section exports retain the JSON envelope.
- Markdown tables show CTR as a percentage, CTR differences in percentage points, and positions to two decimal places. Grouped tables show the returned rows' total first. JSON and CSV keep raw numeric values. `truncated` indicates that an additional row was available beyond the gateway's returned rows.
- Group by `searchAppearance` alone. To use other groupings, filter by one of the search appearance values. [Google's Search Analytics guide](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data#getting_search_appearance_data)
- `date` and `hour` are grouping dimensions only. Select days with `startDate` and `endDate`. A filter on either returns `invalid_analytics` before any Google request. [Google's query reference](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)
- `queries`, `pages`, `countries`, `devices` and `timeseries` group by their own dimension. `summary` and `export` use fixed groupings. A different `dimensions` value returns `invalid_analytics`. Use `analytics` for other groupings.
- Google deprecated `contents[].indexed` in sitemap responses. Treat the indexed count as unavailable regardless of the value. The gateway retains the upstream field and reports `google_sitemap_indexed_field_deprecated` in `report.missingDataReason`. [Google's Sitemaps reference](https://developers.google.com/webmaster-tools/v1/sitemaps)

Create `analytics.json` with the following input.

```json
{
  "siteUrl": "sc-domain:example.com",
  "days": 28,
  "dimensions": ["query", "device"],
  "limit": 100,
  "format": "json"
}
```

```sh
curl -fsS http://127.0.0.1:8787/v1/google/default/analytics \
  -H 'Content-Type: application/json' --data-binary @analytics.json
pnpm cli google analytics --file analytics.json
```

Windows CMD

```bat
curl.exe -fsS http://127.0.0.1:8787/v1/google/default/analytics -H "Content-Type: application/json" --data-binary "@analytics.json"
pnpm cli google analytics --file analytics.json
```

## Parallel CLI requests

Use a comma-separated provider list to run the same operation and input against multiple providers.

```sh
pnpm cli "google,bing,yandex" sites
```

For different accounts, operations or inputs, save a JSON array as `requests.json`.

```json
[
  { "provider": "google", "operation": "sites" },
  {
    "provider": "bing",
    "account": "agency",
    "operation": "backlink_counts",
    "input": { "siteUrl": "https://example.com/", "page": 0 }
  },
  { "provider": "seo", "operation": "robots", "input": { "url": "https://example.com/" } }
]
```

```sh
pnpm cli batch --file requests.json
```

These commands also work in Windows CMD. Use `pnpm.cmd` in PowerShell. For JSON-only output from pnpm, use `pnpm --silent cli`. Use `--input` to pass a small batch inline. An omitted account uses `default`, and omitted input uses an empty object.

Requests run concurrently. The JSON `results` array follows the input order and contains an `ok` flag and `status` for each request. The CLI prints all results to stdout and exits with code `1` if any request fails, or `0` if they all succeed. Write permissions and provider quotas apply to each operation.

## MCP

**Local Node.** Run `pnpm build` and open the repository root in a client that supports project-level `.mcp.json`. The included configuration starts the `webmaster` stdio server from that directory and loads the project's `.env`. [Project MCP configuration](.mcp.json)

If your client starts servers from another directory, add the following entry to its `mcpServers` configuration. Replace both paths with absolute paths to your checkout. On Windows you can use forward slashes, for example `C:/Projects/webmaster-gateway/.env`.

```json
{
  "mcpServers": {
    "webmaster": {
      "command": "node",
      "args": ["/home/user/webmaster-gateway/dist/src/mcp-stdio.js"],
      "env": {
        "ENV_FILE": "/home/user/webmaster-gateway/.env"
      }
    }
  }
}
```

**npm package.** Add the following entry to your client's `mcpServers` configuration and point `ENV_FILE` to your `.env`. On Windows, use `"command": "cmd"` and put `"/c", "npx"` before the other arguments. After `npm install -g webmaster-gateway`, you can use `"command": "webmaster-gateway"` with `"args": ["mcp"]` instead. [npm MCP configuration](examples/mcp/npm.json)

```json
{
  "mcpServers": {
    "webmaster": {
      "command": "npx",
      "args": ["-y", "webmaster-gateway", "mcp"],
      "env": {
        "ENV_FILE": "/home/user/webmaster/.env"
      }
    }
  }
}
```

**Docker Compose.** Start the service with `docker compose up -d --build gateway`. Copy the `webmaster-docker` entry from the example into your client's `mcpServers` and replace `/home/user/webmaster-gateway` with the absolute path to the directory containing `compose.yaml`. The stdio process runs inside the existing container and uses its provider credentials. [Docker MCP configuration](examples/mcp/docker.json)

Start with the `providers` tool, then call a read such as `google_sites`, `bing_sites` or `yandex_sites`.

## Write access, quotas and network configuration

- Writes require `ALLOW_WRITES=true`. Operations marked `destructive` in `/providers`, such as removing a site or sitemap, also require `ALLOW_DELETES=true`. In Bing, lifting a URL, preview or deep-link block requires write access.
- Google Indexing starts disabled. Updates require supported public JSON-LD for `JobPosting` or a `BroadcastEvent` inside a `VideoObject`. Removal requires `GOOGLE_INDEXING_ELIGIBLE_FILE` with the exact URL mapped to its previously eligible type and a current 404, 410 or `robots noindex` meta tag in the HTML head.
- IndexNow sends one notification to the sharing network. HTTP 202 indicates pending key verification. A Yandex `DONE` task confirms a crawl. Each operation reports the lifecycle state supported by the provider response.
- Bing and Yandex check provider quotas before relevant writes. Google and configured Naver limits use process-local counters. The provider's account quota still applies across CLI processes, MCP clients and multiple server replicas. Writes with uncertain outcomes are never retried automatically.
- Node and Compose publish on loopback by default. For remote HTTP, configure `HOST`, `ALLOWED_HOSTS` and a separate `API_TOKEN` of at least 32 visible ASCII characters. Use `API_TLS_CERT_FILE` and `API_TLS_KEY_FILE` for native TLS, or terminate TLS at a reverse proxy. Send the gateway token in the `Authorization` bearer header.
- SEO checks read HTTP status, canonical and hreflang declarations, noindex signals, `robots.txt` and XML sitemap indexes. `url_check` reports the redirects it followed, and `robots` includes rules grouped by user agent. The gateway resolves and pins public addresses and validates each redirect target.

## Verify and troubleshoot

| Signal | Check |
| --- | --- |
| `provider_unavailable` | Inspect `/providers` for credentials, account state and prerequisites. |
| `401` or `403` | Check the gateway bearer token, exact property ID and provider permissions. |
| `upstreamStatus` in an error | The provider's HTTP status. `400` and `422` describe the input, `404` means the provider has no record of the resource. Only provider `403`, authentication and server errors set the account's `/providers` connection to `upstream_error`. On a Google `400`, `upstreamMessage` carries Google's field violation with credential-like values removed. |
| `429` | Check `Retry-After` and the provider's current account quota. |
| `unsafe_target` | Verify the target resolves to public addresses and uses a standard HTTP(S) port. |
| `all predefined address pools have been fully subnetted` | In the project's `.env`, set `GATEWAY_DOCKER_SUBNET` to an unused private CIDR (for example, `10.254.87.0/24` if it is free across Docker, LAN and VPN routes). Rerun `docker compose -f compose.yaml up -d --build gateway`. |
| MCP fails to connect | Verify the compiled server path, `ENV_FILE`, and that Compose is running when using Docker. Keep stdout reserved for MCP messages. |

Run `pnpm test` for the build, provider fixtures, request validation, quota behavior, security checks and HTTP/CLI/MCP integration tests. Run `pnpm audit --audit-level low` to check the lockfile against npm advisories. The [live verification log](https://ramazansancar.github.io/webmaster-gateway/reference/verification) records the latest live reads.

## License

[MIT](LICENSE)

## Contributors

<a href="https://github.com/ramazansancar/webmaster-gateway/graphs/contributors">
  <img alt="Webmaster Gateway contributors" src="https://contrib.rocks/image?repo=ramazansancar/webmaster-gateway" />
</a>

## Star history

<a href="https://www.star-history.com/#ramazansancar/webmaster-gateway&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=ramazansancar/webmaster-gateway&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=ramazansancar/webmaster-gateway&type=Date" />
    <img alt="GitHub star history chart for ramazansancar/webmaster-gateway" src="https://api.star-history.com/svg?repos=ramazansancar/webmaster-gateway&type=Date" />
  </picture>
</a>
