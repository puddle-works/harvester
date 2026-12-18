# 0009. Supply-side drafts are GitHub issues, not Beads tasks

## Status

Proposed, 18 December 2026, on branch `puck/harvester-supply-github-issues`, to
ship in 2026.12.18.5. Mark approved the change ("1a", 18 December 2026, relayed
by the portfolio manager); merging and releasing it need his separate approval.
Supersedes [ADR 0006](0006-supply-drafts-are-beads-tasks.md). The rest of
[ADR 0002](0002-supply-side-assessment.md) stands.

## Context

ADR 0006 made each `assessSupply` draft a Beads task for the extension's own
repository. Mark has since stopped using Beads: he tracks bugs, improvements and
features as GitHub issues in each repository, with one Project board for the
overall view. Repositories that are not on GitHub, such as Amp-hosted ones, have
their items recorded in BACKLOG.md in the portfolio repository instead.

A Beads task carried its external reference in a field of its own, which
`bd list --external-ref` could match. A GitHub issue has no such field, so the
reference has to be in text that a search of the repository's issues finds.

## Decision

- For each extension with barriers, `assessSupply` drafts one GitHub issue
  instead of a Beads task. It keeps the same four fields: `title`,
  `description`, `repository` and `externalRef`.
- The description now ends with a line
  `Harvester reference: harvester-supply:<extension>@<version>`, so the issue
  body holds the reference and a search of the repository's issues finds an
  issue already opened from the same draft.
- When the repository's host is not github.com, the report adds "send this draft
  to the portfolio manager for BACKLOG.md" under the draft. A draft with no
  repository keeps the note that someone must find it first.
- Harvester stays read-only. It opens no issue and never runs `gh` or `bd`. The
  only commands it runs remain `swamp` and `git`, and a test still fails if
  another is added.
- The report section is now "GitHub issue drafts". It shows each draft's fields
  as text and no ready-made command, for the same reason as before: the
  description holds text from the registry and from review files.
- The stored draft has a longer description, so the version moves to
  2026.12.18.5 with a pass-through upgrade entry.

## Consequences

- Nothing detects a duplicate automatically. GitHub does not refuse a second
  issue with the same text, so the person opening one first searches the
  repository's issues, open and closed, for the reference. GitHub's search index
  can lag a newly opened issue by a minute or so.
- GitHub search splits the reference on punctuation, so the search quotes it to
  match the phrase. A loose match is checked by eye.
- The search is `gh issue list --state all --search '"<reference>"'`. The README
  does not use `gh search issues`, because gh 2.106 rewrites a search word
  containing a colon, and every reference has one, so that command always fails.
  An error from the search means nothing was checked, not that nothing was
  found.
- Opening an issue needs write access to that repository, which another
  collective's repository may not give. That is unchanged from Beads.
- Assessments stored by earlier versions keep their Beads-shaped drafts, which
  have the same fields. The next `assessSupply` run writes the new description.
- If `assessSupply` later moves or is removed (ASR in ADR 0006), this draft
  shape goes with it.
