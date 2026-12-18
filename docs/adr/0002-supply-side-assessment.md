# 0002. Supply-side assessment from existing facts

## Status

Accepted, 1 December 2026 (strategy decision F8, option a). Amended the same
day: Amp-hosted repositories, rate limits, the MARSH decision, and the fixes
from the 2026.12.01.1 adversarial review. Amended 4 December 2026 by
[ADR 0006](0006-supply-drafts-are-beads-tasks.md): the drafts are now Beads
tasks for each extension's own repository, not Capture inputs. Amended again
18 December 2026 by [ADR 0009](0009-supply-drafts-are-github-issues.md): they
are now GitHub issues. The points below about the draft shape and about
logging in Capture are kept as the record of the earlier decision.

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
  readable review, no review of the published version, or any verdict other
  than `pass` or `na` in the latest review of the published version.
- Only the latest review of the published version counts. A review of another
  version does not cover it, even if newer.
- Each extension with barriers gets one draft in the exact input shape of
  `@puddleworks/capture-log-request`, with sourceRef
  `harvester-supply:<extension>@<version>`, so drafts are idempotent per
  version. Drafts are stored and shown, never logged.
- Rubrics are read from public GitHub without credentials. A private repository
  reads as unreadable, because that is what another team sees.
- Rubrics in Amp-hosted repositories (`https://ampcode.com/@ns/name`) are read
  with a shallow clone using the runner's git credentials. Only that URL shape
  is accepted, because it becomes a git argument. A failed clone is reported as
  "Amp-hosted and couldn't be read", never as possibly private.
- A refused GitHub read (403, 429 or 5xx, on any request including file
  downloads) or a timeout says nothing about the repository, so that review is
  "not checked this run" and adds no barrier.
- A review file that is not a valid rubric is a defect in the repository, so it
  is its own barrier (`review-unreadable`), naming the file.
- A repository on any other host is never tried, and its barrier says so
  rather than suggesting it may be private.
- Reads are bounded: 15 seconds per request, 60 per git command, 1 MB per file,
  20 files per repository. GitHub files are fetched only from
  raw.githubusercontent.com, and the Amp clone fetches no file contents except
  the review files. Untrusted text is reduced to one line before it reaches a
  draft.
- MARSH records are not an input (see Consequences).

## Consequences

The method makes one registry read per extension and, for GitHub, one listing
(two when the review folder is missing) plus one download per review file. It
is limited by GitHub's unauthenticated rate of 60 requests an hour.

MARSH records are not read. MARSH lives in the Amp-hosted, unpublished
repository `puddleworks/marsh` (engine 0.1.0, extension 2026.11.23.1). Read
there on 1 December 2026 at `cfff5d2`:

- `docs/RECORD.md` is MARSH's decision log, not a record schema. The record
  format is in `src/evidence.ts`: an in-toto Statement with predicate type
  `https://marsh.dev/capability-assessment/v0` and an overall
  `predicate.assessment.verdict` of `pass`, `fail` or `inconclusive`.
- The only records are for MARSH's own test fixtures and for Swampifier. None
  is for a @puddleworks extension in the registry.
- A record names its target by a local path and file digest
  (`predicate.target.root`, `subject[].name`), not by extension name and
  version, and there is no agreed place where a published extension's record
  is kept.

So an input would need Harvester to invent both where to look and how to match
a record to `@collective/name@version`. That is not small, and nothing could
test it against real records. Add it when MARSH records state the extension
name and version, and their location is agreed. MARSH was not run.

Logging drafts into Capture stays a person's step until Capture is reachable
from where Harvester runs.
