# Contributing

Thanks for your interest. Issues and pull requests are welcome.

## Before you start

1. Follow the setup in `README.md` (Node 24, pnpm 12.21.0, `pnpm install`, `pnpm fetch:model`).
2. Never commit real secrets or personal data. Tests and examples use fake values only. `.env.local` and `key.pem` are
   gitignored; keep them that way.

## Making a change

- Branch from `main` and open a pull request to `main`.
- Run `pnpm typecheck`, `pnpm lint`, `pnpm test` and, for storage, ingest or model code, `pnpm test:browser`. CI runs
  the same checks.
- Service interfaces live in `packages/contracts`. A change to them needs a note in `docs/contract-changes/`.
- Shield rule changes must keep the evaluation honest: re-run `pnpm eval:shield`, never overwrite
  `eval/results/first-contact-rules.json`, and label tuned numbers "in-sample".

By contributing, you agree that your contribution is licensed under the Apache License 2.0.
