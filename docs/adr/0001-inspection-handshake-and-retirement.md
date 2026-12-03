# 0001. Inspection, each party's agreement, and retirement

## Status

Accepted, 1 December 2026. Ported from `wip/vacation-harvester-scratch`
(commit 8a27c18) onto main.

## Context

Matthew Skelton describes the end of harvesting as "the platform inspects it,
we shake hands over it" (54:22) and expects technology "to disappear in a short
space of time" (58:43). Harvester on main recorded one free-text
`collaborationAgreement` and one `adoptionAgreement`, said nothing about an
inspection, and treated an adoption as permanent.

The scratch branch fixed this, but it was built on an earlier call model.
Main has since gained its own calls (`call`, `answer`, `closeCall`), tracking
limited to the runner's own collectives, and a collective inventory in the
report. Merging the branch wholesale would have undone those.

## Decision

Bring across only the three behaviours, on top of main's model:

- **Inspection.** `inspectionNotes` stores what the platform inspected, when,
  and which readiness concerns (licence, repository, score) the registry showed.
  Leaving stage 4 and adopting both need one. A concern that appears later asks
  for a new inspection; one it saw stays advice.
- **Two-party agreement.** The agreement fields are the terms. The platform and
  the original grouping each record their own agreement with `agree`. Changing
  the terms clears agreement to the old terms. Adoption is agreed at stage 5,
  separately from the trial. After adoption the terms and `credit` are fixed.
- **Retirement.** `decide outcome=retired` ends an adoption with a reason. The
  record, agreement and attribution stay; a retired record cannot be reopened.

Not brought across, because main already decided otherwise or it was outside
these three fixes: the scratch call model and tracking from any collective,
removing the `whoami` read, calls that follow an adopted capability
(`follows=`, the 6→0 arrow, later ported in ADR 0005), the scratch files under `.amp/in/scratchpad`, and
a version bump.

## Consequences

Stored records load unchanged: no inspection, nobody's agreement. Old agreement
text becomes the terms and is not read as consent, so a trial or adoption in
progress needs `inspectionNotes` and each party's `agree` before it moves on.
These changes ship in version 2026.12.01.1, together with the supply-side
assessment (ADR 0002). That version is prepared and reviewed but not
published.
