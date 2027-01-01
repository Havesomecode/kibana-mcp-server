# Contributing

## Quick Start

1. Ensure Node.js 22+ (see `.node-version`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the full verification suite:
   ```bash
   npm run verify
   ```

## Development Scripts

- `npm run lint` - Biome lint (warnings fail)
- `npm run format` - Biome format (writes)
- `npm run format:check` - Biome format check
- `npm run check:types` - TypeScript typecheck
- `npm test` - Vitest suite
- `npm run verify` - full CI equivalent (lint, types, tests, build, entrypoint check)

## Lint and Git hooks

PRs check the title, every commit message, code, formatting and workflows; pushes to `master` run the same checks except the title. Lint warnings fail. Dependabot PRs skip the commit-message check. Actions are pinned by commit SHA (`uses: owner/repo@<sha> # vX.Y.Z`).

```bash
npm ci
npx --no-install commitlint --from <base-sha> --to <head-sha> --verbose
npm run check
uvx ruff@0.17.8 check .
uvx ruff@0.17.8 format --check .
uvx --from actionlint-py==1.7.12.25 actionlint
```

Optionally install Lefthook 2.3.3 and run `lefthook install` once. On commit it checks the message, formats staged files and runs lint, types and actionlint as the staged files require; on push it runs the CI lint, format, type and workflow checks. Git hooks are shared across worktrees.

## Source Catalogs

1. Use connection bootstrap for an empty managed catalog saved with the machine profile. Add indexes through `configure_index` only with explicit user approval.
2. Use guided `setup` to import an operator-selected hand-authored catalog. Choose `config/sources.example.json` explicitly if needed as a template.
3. Set `KIBANA_SOURCE_CATALOG_PATH` for environment startup unless a configuration-file store supplies it. Saved profiles carry their catalog path; no checkout file loads implicitly.

Never commit real environment catalogs or credentials.

## Schema Endpoints

Report blocked schema endpoints when relevant: `describe_fields` can fail, and exact-field promotion or nested validation may be unavailable.

## Pull Requests

1. Keep changes focused; update docs when behavior changes.
2. Use Conventional Commits for commit messages and PR titles, for example `feat: add guided profile import` or `fix: handle missing keychain`.
3. Pass `npm run verify` before requesting review.

## Security

See the [Code of Conduct](CODE_OF_CONDUCT.md) and report vulnerabilities via [SECURITY.md](SECURITY.md).
