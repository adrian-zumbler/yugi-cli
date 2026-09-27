# Agent conventions

This file documents conventions for AI coding agents (and humans) working on
`yugi-cli`. Full conventions land with the architecture documentation; for now:

- Layers: `domain` -> `application` -> `adapters` -> `composition`. Inner
  layers never import outer layers.
- Tests are behavior-first, colocated as `src/**/*.test.ts`, run with
  `pnpm test`.
- Commits follow Conventional Commits; no AI attribution lines.

See `README.md` for architecture and command details.
