# Contributing

Bug reports and feature requests go to [GitHub issues](https://github.com/ramazansancar/webmaster-gateway/issues). Security problems go through private reporting, see [SECURITY.md](SECURITY.md). Code and docs changes come as pull requests against `main`.

## Setup

Node.js 22.18 or later and pnpm 10.34.10.

```sh
pnpm install --frozen-lockfile
pnpm build
```

## Checks

Every pull request must pass these, locally and in CI (Linux, Windows and macOS with Node.js 22.18, 24 and 26):

| Command | Checks |
| --- | --- |
| `pnpm typecheck` | TypeScript in strict mode, no errors |
| `pnpm test` | Build and the full test suite (`node --test`) |
| `pnpm test:coverage` | The same with Node.js coverage of `dist/src`; fails below 80% branches, 90% lines or 90% functions (CI runs it on Linux with Node.js 26) |
| `pnpm audit --audit-level low` | No known vulnerable dependency |

CI also packs the npm package, installs it into an empty project and runs `e2e/smoke.mjs` against the installed `webmaster-gateway` command.

## Tests

- A bug fix comes with a test that fails without the fix.
- A new operation, option or provider comes with tests for valid input, rejected input and the provider's error responses.
- Tests never call a provider: they use the fetcher fixtures in `test/`. Live checks with real accounts are done by hand and recorded in the provider matrix.
- Code that handles untrusted data (report escaping, request handling, URL and address checks, provider messages) also has property-based tests with [fast-check](https://fast-check.dev/) in `test/properties.test.ts`. A failure prints the smallest counterexample and the seed to replay it.
- Every provider has a simulated-response property test in `test/provider-responses.test.ts`: generated replies of any shape and status must become data or a typed `GatewayError`, never a crash or a leaked credential. A new provider or operation is added there too.

## Commits and pull requests

- [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, for example `fix(seznam): ...`, `docs(website): ...`. The body explains why.
- Keep provider code in its own folder under `src/providers/`, and keep the HTTP, CLI and MCP operation names in sync (they come from the same catalog).
- Docs exist in English and Turkish with the same file names: `docs/en/` and `docs/tr-TR/`, `website/docs/en/` and `website/docs/tr/`, `README.md` and `Readme_tr-TR.md`. Change both.
- Never commit credentials, tokens, `.env` files or real property data. Use `example.com` in fixtures and examples.

## Docs site

See [website/README.md](website/README.md). The operation and parameter tables are generated from the compiled gateway; edit the text around the marker comments, not inside them.
