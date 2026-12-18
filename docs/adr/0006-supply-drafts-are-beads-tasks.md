# 0006. Supply-side drafts are Beads tasks, not Capture requests

## Status

Superseded by [ADR 0009](0009-supply-drafts-are-github-issues.md), 18 December
2026: the drafts are now GitHub issues, as Mark stopped using Beads. Accepted 4
December 2026 (Mark's decision IMH, option a). Replaced the draft shape in ADR
0002; the rest of ADR 0002 stands.

## Context

ADR 0002 gave `assessSupply` one draft per extension with barriers, in the
input shape of the `@puddleworks/capture-log-request` workflow, for a person to
log in Capture.

On 4 December 2026 Mark decided where improvements go. An improvement to one of
his own extensions is a Beads task in that extension's own repository. Capture
is for new functionality only. Lowering an adoption barrier improves an
extension that already exists, so a Capture request is the wrong place for it.

His answer IMH (a) keeps Harvester read-only: only what it drafts changes.

`assessSupply` itself was planned for removal from Harvester. Mark answered ASR
(c), which leaves its future undecided, so the removal is on hold and the
method stays here.

## Decision

- For each extension with barriers, `assessSupply` drafts one Beads task
  instead of Capture inputs. The draft has four fields:
  - `title`: "Lower the adoption barriers in `<extension>`".
  - `description`: one line naming the extension and version assessed, the
    barriers as a list, then "Done when a new assessment of the next published
    version finds none of these." The three parts are separate paragraphs, so
    the list renders as a list.
  - `repository`: the extension's repository as the registry gives it, so
    whoever creates the task knows where it goes. It is null when the registry
    links none. Harvester does not guess one.
  - `externalRef`: `harvester-supply:<extension>@<version>`, the value that was
    the Capture draft's sourceRef. It is the same for every assessment of one
    version and new for the next version.
- The Capture-only fields `currentProcess` and `candidateExtensions` are
  dropped.
- Harvester still creates, logs, tracks and changes nothing. It never runs
  `bd`. The only commands it runs remain `swamp` and `git`, and a test fails if
  another is added.
- The report section is now "Beads task drafts". It shows each draft's fields
  as text. It does not print a ready-made `bd create` command, because the
  description holds text from the registry and from review files, and that
  text should not be pasted into a shell unread.
- The README shows how a person creates a task from a draft and how to check
  first that it does not exist already.
- The stored `supply` draft shape changes, so the version moves to
  2026.12.04.1 with a pass-through upgrade entry.

## Consequences

- Nothing detects a duplicate automatically. Beads keeps the external
  reference but does not require it to be unique (checked in bd 1.3.4), so the
  person creating a task first runs
  `bd list --all --external-ref <reference>` in that repository.
- Beads stores an external reference in 255 characters. Real extension names
  and versions fit easily. Harvester does not shorten a longer one, because a
  shortened reference would no longer identify one version.
- A task lives in one repository, so Harvester's report is the only place that
  shows every extension's barriers together.
- The repository comes from the registry and may be unverified or missing.
  Either is itself a barrier listed in the description. With no repository the
  report says so, and a person finds where the task belongs.
- Whether the named repository has Beads set up is not checked.
- The facts that `currentProcess` summarised (licence, score, labels, last
  update, review) are no longer in the draft. The barriers already say which
  of them is a problem.
- Assessments stored by earlier versions keep their Capture-shaped drafts. The
  next `assessSupply` run writes the new shape.
- If `assessSupply` later moves or is removed (ASR), this draft shape goes with
  it.
