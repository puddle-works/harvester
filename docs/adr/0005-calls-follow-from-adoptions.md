# 0005. A new call can follow from an adoption

## Status

Accepted, 2 December 2026 (Mark's decision HFW a, after the revised comparison
"Harvester compared with the loop"). Ports `follows=` from
`wip/vacation-harvester-scratch` onto main's call model. Completes the loop
wording in ADR 0003.

## Context

Skelton's diagram runs 5→6→0: an adopted capability "fertilises new products"
(52:18). ADR 0001 left that arrow out when the Skelton fixes were ported, and
ADR 0003 said only that new needs become a new call at stage 0, with the link
left for later. Harvester never moves a record from 6 back to 0, so nothing
recorded which adoption a new need came from.

The scratch branch had `openCall follows=@collective/name` on its own call
model. Main's calls are posted with `call`, answered with `answer` and closed
with `closeCall`.

## Decision

- `call` takes an optional `follows`: the tracked extension whose use led to
  the new need.
- It must be adopted, or adopted and since retired (a retired capability may
  still have led somewhere). Any other outcome, or an untracked name, is
  refused and nothing is written.
- The link is stored on the call as `follows` and set once; calls cannot be
  edited. The adopted record is not changed.
- The report shows "Follows from X." on the call, in markdown and HTML, and
  "Led to calls: …" under the adopted extension, marking closed calls.
- Calls stored before this version load with `follows` null.

## Consequences

- The 6→0 arrow is now recorded without resetting an adoption, so the
  adoption's agreement, credit and history stay as they were.
- A call follows from at most one extension. A need that grew from several
  adoptions names one and describes the rest in `need`.
- Untracking an adopted extension leaves calls that name it; they still show
  "Follows from" with the name. Only an adopted or retired record lists "Led
  to calls", so the same name tracked again as a new candidate lists nothing.
- A report that hides a stored record (an old record from a collective the
  runner has left) also leaves its name off any call that follows it.
- The stored call shape changes, so the version moves to 2026.12.02.1 with a
  pass-through upgrade entry.
