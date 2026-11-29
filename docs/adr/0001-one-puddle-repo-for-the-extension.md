# 0001. Build harvester as one swamp extension in its own puddle repo

## Status

Accepted. In place since the first commit (`2a8c7a7`, 2026-11-04) and the
extension commit (`14d3f17`, 2026-11-06).

## Context

The repo was made from `puddle-works/puddle-template`, and `CLAUDE.md` cites
[ADR-004 "one repo per puddle"](https://github.com/puddle-works/puddleworks-apps/blob/main/docs/adr/ADR-004-one-repo-per-puddle.md)
in `puddle-works/puddleworks-apps`. That ADR holds the general reasoning for
the pattern; it is not restated here.

Why harvester is a swamp extension (Mark, 2026-11-29): it's part of the
Puddleworks products, which are all similar. Some of them are open source and
some are commercial products.

## Decision

Harvester is one swamp extension, `@puddleworks/harvester`, with one model
(`harvester`) and one workflow (`@puddleworks/harvester-weekly`), in its own
repo that holds only that puddle.

## Consequences

- It stays similar to the other Puddleworks products.
- It runs anywhere `swamp` runs and stores its records as swamp data.
- It follows the shared puddle rules: workflows are `workflow-*.yaml` files
  with their own UUID, every workflow declares `maxReruns` and `maxWallClock`,
  and data reads by other workflows go in `contracts.ts` (see 0010).
