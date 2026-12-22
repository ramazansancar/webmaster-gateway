# Security Policy

## Supported versions

Security fixes go into the latest minor release.

| Version | Supported |
| ------- | --------- |
| 0.3.x   | Yes       |
| < 0.3   | No        |

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately on GitHub instead: open the [Security tab](https://github.com/ramazansancar/webmaster-gateway/security) and click "Report a vulnerability", or use [this link](https://github.com/ramazansancar/webmaster-gateway/security/advisories/new).

Include the version, how you run the gateway (npm, Docker image, source), what an attacker could do, and the steps to reproduce it. Never include real provider credentials or API tokens. We reply within a week, and once a fix is released we publish an advisory and credit you, unless you prefer not to be named.

## Scope

In scope: the gateway's HTTP API, CLI and MCP server, its handling of credentials and API tokens, write and delete guards, outbound request checks (SSRF), the npm package and the `ghcr.io/ramazansancar/webmaster-gateway` image.

Report problems in a provider's own service (Google, Bing, Yandex, IndexNow, Naver, Seznam, Baidu) to that provider.
