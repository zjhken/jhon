# Shared JHON conformance cases

All six parsers consume `parse.json` directly. The VS Code extension also runs it through the TypeScript package it bundles.

Each entry has a unique `id`, the JHON source as `input`, and either an expected JSON `value` (including `null`) or `"error": true`. Successful cases can also specify exact `compact` and `pretty` output, with the default two-space indent. Keep expectations as literal data derived from `SPEC.md`. For a language change or a parser bug, update the shared fixture and run each language's suite.

The shared tests compare parsed values and accept/reject behavior. Object contents are compared by key, and array order is significant. Implementation-specific tests cover object insertion order, additional serializer options, structured error locations, and the editor AST.

| Directory | Command |
| --- | --- |
| `golang/` | `go test ./...` |
| `java/` | `mvn test` |
| `python/` | `uv run --locked pytest` |
| `rust/` | `cargo test --locked` |
| `typescript/` | `bun install --frozen-lockfile && bun test` |
| `vscode-ext/` | Build `typescript/` first, then `bun install --frozen-lockfile && bun test` |
| `zig/` | `zig build test` |
