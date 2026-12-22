---
pageType: home
title: Webmaster Gateway
hero:
  name: Webmaster Gateway
  text: One self-hosted gateway for search engine webmaster tools
  tagline: Google Search Console, Bing, Yandex, IndexNow, Naver, Seznam and Baidu through REST, CLI and MCP.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: How it works
      link: /guide/introduction
  image:
    src: /logo.svg
    alt: Webmaster Gateway logo
features:
  - title: MCP server for AI agents
    details: The webmaster-gateway mcp command exposes every enabled operation as a stdio MCP tool.
    link: /guide/mcp
  - title: CLI with parallel and batch runs
    details: Run one operation on several providers, or a JSON list of different requests, with ordered results and exit codes.
    link: /guide/cli
  - title: REST API with OpenAPI 3.1
    details: Every operation under /v1/{provider}/{account}/{operation}, described by GET /openapi.json.
    link: /guide/http-api
  - title: Nine providers, one schema
    details: Search Console, Indexing API, Bing (57 operations), Yandex, IndexNow, Naver, Seznam, Baidu and technical SEO checks.
    link: /providers/
  - title: Writes stay off by default
    details: Writes need ALLOW_WRITES=true, deletions also ALLOW_DELETES=true. Uncertain writes are never retried.
    link: /guide/configuration
  - title: Reports with their limits
    details: JSON, CSV or Markdown, with the period, time zone, provider HTTP status and a reason when data is missing.
    link: /reference/reports
---
