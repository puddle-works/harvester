# 0010. Review one extension's score

## Status

Accepted, 22 December 2026 (Capture request #24, version 2).

## Context

To raise an extension's review score, someone looked up its percentage and grade
in the registry, ran `swamp extension quality` in its source checkout, and
worked out from the failing factors what to change. `assessSupply`
([ADR 0002](0002-supply-side-assessment.md)) reads the registry's score for a
whole collective, but only says when it is below 80.

Harvester tracks Skelton's stages. This has no stage: it is about an extension
you already own.

## Decision

- `reviewScore` is a method of its own beside `assessSupply`, in the loop's
  Assess step ([ADR 0003](0003-where-harvester-fits.md)). It needs nothing
  tracked and reads and writes no stage, evidence or report. Its result is one
  resource, `score`.
- It scores a temporary copy of the checkout. `swamp extension quality` writes
  in the repository it runs in, and an older checkout may be upgraded by a newer
  swamp. The copy keeps both away from uncommitted work. Links that lead out of
  the checkout are left out of the copy, so nothing can write back through one.
- The copy is of the files as they are on disk, not of the last commit, because
  the score wanted is that of the work in hand.
- The points for a verified repository count as earned once the registry has
  verified it. Only the registry can award them, so otherwise no public
  extension could ever have nothing left to earn.
- The whole method has one limit of 8 seconds. puddlerouter gives a whole answer
  15, and starting swamp and matching took up to 6 of those on a busy computer.
  At the limit it gives the registry's score and says the local run did not
  finish. On a computer busier still, puddlerouter can give up first and pass
  the question to Claude.
- The suggestions are fixed text for each factor of rubric v7. A factor added
  later gets swamp's own remediation until Harvester has words for it.

## Consequences

- The package is a recipe pack, labelled `puddlerouter-recipe`. It can't be
  labelled `effects-read`, since other methods write Harvester's records, so a
  desk that wants the answer without a question lists the method under `reads`.
- Harvester has its first setting, `checkoutsDir`. Existing models keep working
  with its default, `~/dev`.
- The tests now need to write temporary files, read the environment and run
  `git` and `sh`. They still never run `swamp` or reach the network.
- A checkout that is behind its origin is scored as it is. The answer shows both
  version numbers so the reader can tell.
