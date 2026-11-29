# 0006. Read the registry by running the swamp CLI, and accept the deno-command warning

## Status

Accepted. Introduced in `14d3f17`; warning accepted in `21bcd27` (2026-11-06);
listing added in `4d25216` (2026-11-13).

## Context

The `Makefile` says "Registry reads go through the swamp CLI (Deno.Command),
which swamp flags." `21bcd27` accepts that `deno-command` warning in the
publish dry run, and `c0360da` added a README line saying the extension runs
swamp as a subprocess. `4d25216` added one registry listing per collective
instead of an info request per untracked extension.

Why the CLI is used rather than calling the registry another way:
**rationale not recorded.**

## Decision

Harvester runs only `swamp auth whoami`, `swamp extension info` and
`swamp extension search --collective <own-collective>` (pages of 100), as
subprocesses. Extension names must match `@collective/name` before they are
passed to a command. The `deno-command` warning is listed in
`ACCEPTED_WARNINGS` and in CI's publish job only (`3876b34`).

## Consequences

- `swamp` must be on the `PATH` wherever Harvester runs.
- Every publish dry run shows the accepted warning.
- Tests replace the registry through a `_registry` argument instead of
  running swamp.

## Questions for Mark

- Why read the registry through the swamp CLI?
