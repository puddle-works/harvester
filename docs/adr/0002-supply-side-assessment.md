# 0002. Supply-side assessment from existing facts

## Status

Accepted, 1 December 2026 (strategy decision F8, option a). MARSH input is
open: see Consequences.

## Context

Harvester's loop is Discover, Assess, Improve, Distribute, Adopt. Until now it
tracked extensions someone nominated, through Skelton's stages. It said nothing
about what makes an extension hard for another team to adopt, which is the
supply side: the extension's own readiness.

The facts already exist. The registry holds licence, repository verification,
score, labels and last update. Each puddle repository keeps its review rubric
in `swamp-extension-review/*.json`. Capture takes improvement requests through
the `@puddleworks/capture-log-request` workflow. Capture's live data is on
Mark's Mac.

## Decision

- A new `assessSupply` method assesses every extension in the runner's own
  collectives, read from the registry and the public repository. It never
  tracks, changes or contacts anything.
- A barrier is a missing licence, a missing or unverified repository, a score
  below 80, no labels, no registry update for 180 days, deprecation, a yank, no
  readable review, no review of the published version, or `issue`/`fail`
  verdicts in the latest review of the published version.
- Only the latest review of the published version counts. A review of another
  version does not cover it, even if newer.
- Each extension with barriers gets one draft in the exact input shape of
  `@puddleworks/capture-log-request`, with sourceRef
  `harvester-supply:<extension>@<version>`, so drafts are idempotent per
  version. Drafts are stored and shown, never logged.
- Rubrics are read from public GitHub without credentials. A private repository
  reads as unreadable, because that is what another team sees.

## Consequences

The method makes one registry read and one GitHub listing per extension, and
is limited by GitHub's unauthenticated rate of 60 listings an hour.

MARSH records are not read. No MARSH record or format was found in the
puddle-works or mellens repositories, so the input was left out rather than
guessed. Adding it needs a decision on where MARSH records live and what they
hold.

Logging drafts into Capture stays a person's step until Capture is reachable
from where Harvester runs.
