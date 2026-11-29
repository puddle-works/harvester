# 0007. Take weekly pull readings, at most one a day, as supporting context only

## Status

Accepted. Readings introduced in `14d3f17`; same-day skip in `2d102a2`
(2026-11-06); no longer a gate since `cfa519b` (2026-11-12).

## Context

The registry keeps only a lifetime `pullCount`, so the README says trends have
to come from Harvester's own readings and can't be backfilled. In the first
version, readings gated stages: stage 1 needed two readings showing growth,
and stages 4 and 5 needed "before" and "after" readings. `cfa519b` dropped
that, and the README now says growth is never required to move on and a
download count doesn't establish voluntary use or value. `2d102a2` skips a
second reading on the same UTC day "so a rerun is safe". The portfolio
registry records the weekly reading as working.

Why weekly was chosen as the cadence: **rationale not recorded.**

## Decision

The `@puddleworks/harvester-weekly` workflow runs `refresh` (one pull-count
reading per tracked extension per UTC day) and then `report`. One unreadable
extension logs a warning without losing the others' readings. Readings are
shown as context and never block a stage.

## Consequences

- History starts when tracking starts; earlier pulls are lost.
- The workflow can be rerun the same day without skewing the numbers.
- The workflow is run on demand; this repo doesn't schedule it.

## Questions for Mark

- Why weekly, and where should the weekly run be scheduled?
