# webmaster-gateway

<p align="center">
  <img src="https://raw.githubusercontent.com/ramazansancar/webmaster-gateway/main/docs/assets/hero.svg" alt="Webmaster Gateway: AI agents, the CLI and apps reach Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam, Baidu and technical SEO checks through one self-hosted gateway" width="100%">
</p>

<p align="center"><b>Ask your AI agent, script the CLI or call the REST API. One self-hosted gateway reads and manages your sites in Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam and Baidu.</b></p>

<div align="center">

[![CI](https://github.com/ramazansancar/webmaster-gateway/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ramazansancar/webmaster-gateway/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/webmaster-gateway?style=flat-square)](https://www.npmjs.com/package/webmaster-gateway)
[![npm last update](https://img.shields.io/npm/last-update/webmaster-gateway?style=flat-square&label=npm%20last%20update)](https://www.npmjs.com/package/webmaster-gateway)
[![npm downloads](https://img.shields.io/npm/dm/webmaster-gateway?style=flat-square)](https://npm-stat.com/charts.html?package=webmaster-gateway)
[![Install size](https://badgen.net/packagephobia/install/webmaster-gateway)](https://packagephobia.com/result?p=webmaster-gateway)
[![Node.js](https://img.shields.io/node/v/webmaster-gateway?style=flat-square)](https://nodejs.org/)
[![License](https://img.shields.io/npm/l/webmaster-gateway?style=flat-square)](./LICENSE)
<br>
[![GitHub release](https://badgen.net/github/release/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/releases/latest)
[![Last commit](https://img.shields.io/github/last-commit/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/commits/main)
[![Commits](https://badgen.net/github/commits/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/commits/main)
[![Open issues](https://badgen.net/github/open-issues/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/issues)
[![Open PRs](https://badgen.net/github/open-prs/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/pulls)
[![Merged PRs](https://badgen.net/github/merged-prs/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/pulls?q=is%3Apr+is%3Amerged)
[![GitHub stars](https://img.shields.io/github/stars/ramazansancar/webmaster-gateway?style=flat-square)](https://github.com/ramazansancar/webmaster-gateway/stargazers)
[![Contributors](https://badgen.net/github/contributors/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/graphs/contributors)
[![Forks](https://badgen.net/github/forks/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/forks)
[![Watchers](https://badgen.net/github/watchers/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/watchers)
[![Repository dependents](https://badgen.net/github/dependents-repo/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/network/dependents)
[![Dependabot](https://badgen.net/github/dependabot/ramazansancar/webmaster-gateway)](https://github.com/ramazansancar/webmaster-gateway/network/updates)
<br>
[![Platforms](https://img.shields.io/badge/Linux%20%7C%20macOS%20%7C%20Windows-4493F8?style=flat-square)](https://ramazansancar.github.io/webmaster-gateway/guide/getting-started)
[![MCP](https://img.shields.io/badge/MCP-stdio-6e56cf?style=flat-square)](https://ramazansancar.github.io/webmaster-gateway/guide/mcp)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.1-6BA539?style=flat-square&logo=openapiinitiative&logoColor=white)](https://ramazansancar.github.io/webmaster-gateway/guide/http-api)
[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://ramazansancar.github.io/webmaster-gateway/guide/deployment)
<br>
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18591/badge)](https://www.bestpractices.dev/projects/18591)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ramazansancar/webmaster-gateway/badge)](https://scorecard.dev/viewer/?uri=github.com/ramazansancar/webmaster-gateway)
[![Socket](https://socket.dev/api/badge/npm/package/webmaster-gateway)](https://socket.dev/npm/package/webmaster-gateway)
[![Bundlephobia](https://img.shields.io/bundlephobia/minzip/webmaster-gateway?style=flat-square)](https://bundlephobia.com/package/webmaster-gateway)
[![Snyk](https://snyk.io/test/npm/webmaster-gateway/badge.svg)](https://security.snyk.io/package/npm/webmaster-gateway)
[![npmgraph](https://img.shields.io/badge/npmgraph-dependency%20graph-cb3837?style=flat-square&logo=npm)](https://npmgraph.js.org/?q=webmaster-gateway)

[Documentation](https://ramazansancar.github.io/webmaster-gateway/) · [Quick start](#quick-start) · [Providers](#providers) · [Türkçe](Readme_tr-TR.md)

</div>

## What you can do

- **Ask an AI agent about your sites.** Connect `webmaster-gateway mcp` to Claude, Cursor or any MCP client. The agent can compare this week's Google clicks with last week (`google_compare`), check whether a page is indexed in Bing and Seznam (`bing_url_info`, `seznam_document`) or read Google's generative AI performance (`scope: "generativeAi"`).
- **Run reports from the terminal.** `webmaster-gateway google queries --input '{"days":28,"format":"md"}' --raw` prints a Markdown table. `webmaster-gateway "google,bing,yandex" sites` runs one operation against several engines in parallel, and `batch` takes a JSON list of different requests.
- **Serve dashboards and scripts.** `webmaster-gateway serve` exposes every operation under `/v1/{provider}/{account}/{operation}`, described by `GET /openapi.json`.
- **Keep control.** Writes and deletes stay off until you enable them. Credentials stay on your server. Quotas, retries and caching follow each provider's documented limits, and errors keep the provider's HTTP status.

## Quick start

Requires Node.js 22.18 or later.

```sh
npm install -g webmaster-gateway
webmaster-gateway providers
webmaster-gateway seo url_check --input '{"url":"https://example.com/"}'
```

The command reads `.env` from the current directory, or the file in `ENV_FILE`. Start from [`.env.example`](.env.example) and fill in only the providers you use; each [provider page](https://ramazansancar.github.io/webmaster-gateway/providers/) lists its variables. Without installing: `npx -y webmaster-gateway providers`.

**MCP** — add the server to Claude, Cursor or any MCP client ([details](https://ramazansancar.github.io/webmaster-gateway/guide/mcp)):

```json
{
  "mcpServers": {
    "webmaster": {
      "command": "npx",
      "args": ["-y", "webmaster-gateway", "mcp"],
      "env": { "ENV_FILE": "/home/user/webmaster/.env" }
    }
  }
}
```

**HTTP API** — `webmaster-gateway serve`, then `curl -fsS http://127.0.0.1:8787/health` ([details](https://ramazansancar.github.io/webmaster-gateway/guide/http-api)).

**Docker** — the image is published to GitHub Container Registry for `linux/amd64` and `linux/arm64` ([details](https://ramazansancar.github.io/webmaster-gateway/guide/deployment)):

```sh
docker run --rm -p 127.0.0.1:8787:8787 \
  -e HOST=0.0.0.0 -e COMPOSE_LOOPBACK_ONLY=true \
  --env-file .env -v "$PWD/secrets:/app/secrets:ro" \
  --read-only --cap-drop ALL \
  ghcr.io/ramazansancar/webmaster-gateway:latest
```

## Providers

| Provider | ID | Operations |
| --- | --- | --- |
| [Google Search Console](https://ramazansancar.github.io/webmaster-gateway/providers/google/search-console) | `google` | 17 |
| [Google Indexing API](https://ramazansancar.github.io/webmaster-gateway/providers/google/indexing) | `google_indexing` | 3 |
| [Bing Webmaster Tools](https://ramazansancar.github.io/webmaster-gateway/providers/bing) | `bing` | 57 |
| [Yandex Webmaster](https://ramazansancar.github.io/webmaster-gateway/providers/yandex) | `yandex` | 16 |
| [IndexNow](https://ramazansancar.github.io/webmaster-gateway/providers/indexnow) | `indexnow` | 2 |
| [Naver Search Advisor](https://ramazansancar.github.io/webmaster-gateway/providers/naver) | `naver` | 3 |
| [Seznam Webmaster](https://ramazansancar.github.io/webmaster-gateway/providers/seznam) | `seznam` | 6 |
| [Baidu](https://ramazansancar.github.io/webmaster-gateway/providers/baidu) | `baidu` | 3 |
| [Technical SEO](https://ramazansancar.github.io/webmaster-gateway/providers/seo) | `seo` | 3 |

Writes and deletes are off until `ALLOW_WRITES` / `ALLOW_DELETES` are set. Engines without an integration yet: [other engines and candidates](https://ramazansancar.github.io/webmaster-gateway/providers/candidates).

## Documentation

| Topic | Page |
| --- | --- |
| Install, first reads | [Getting started](https://ramazansancar.github.io/webmaster-gateway/guide/getting-started) |
| Credentials, multiple accounts, write safety | [Configuration](https://ramazansancar.github.io/webmaster-gateway/guide/configuration) |
| Interfaces | [CLI](https://ramazansancar.github.io/webmaster-gateway/guide/cli) · [HTTP API](https://ramazansancar.github.io/webmaster-gateway/guide/http-api) · [MCP](https://ramazansancar.github.io/webmaster-gateway/guide/mcp) |
| Docker, HTTPS, remote access | [Deployment](https://ramazansancar.github.io/webmaster-gateway/guide/deployment) |
| Error codes, report fields, limits | [Errors](https://ramazansancar.github.io/webmaster-gateway/reference/errors) · [Reports](https://ramazansancar.github.io/webmaster-gateway/reference/reports) · [Limits](https://ramazansancar.github.io/webmaster-gateway/reference/limits) |
| What was tested with real accounts | [Live verification](https://ramazansancar.github.io/webmaster-gateway/reference/verification) |

## Development

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the checks and the test policy, and [SECURITY.md](SECURITY.md) to report a vulnerability privately.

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
