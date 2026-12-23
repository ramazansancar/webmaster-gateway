# Webmaster Gateway docs

Rspress site published to https://ramazansancar.github.io/webmaster-gateway/ by `.github/workflows/docs.yml`. It is not part of the npm package or the Docker image.

| Command (in `website/`) | Does |
| --- | --- |
| `pnpm install` | Installs the site dependencies (separate from the gateway). |
| `pnpm dev` | Regenerates the operation tables and starts the dev server; nodemon restarts it when the config, generator or compiled gateway changes. |
| `pnpm build` | Regenerates the tables and builds `doc_build/`. |
| `pnpm preview` | Serves `doc_build/`. |

Run `pnpm build` in the repository root first: `scripts/catalog.mjs` reads the compiled gateway and rewrites the sections between `{/* operations:<id>:start */}` / `{/* parameters:<id>:start */}` markers in `docs/*/providers/`. Edit the text around the markers, not inside them. Turkish operation summaries and permission descriptions come from `scripts/catalog.tr.json`; a new operation without a Turkish summary fails the build.

Pages live in `docs/en/` and `docs/tr/` with the same file names. This site is the only documentation besides the READMEs; the former `docs/en` and `docs/tr-TR` Markdown guides were moved here.
