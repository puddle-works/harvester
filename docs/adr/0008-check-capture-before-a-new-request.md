# 0008. Check Capture before a new request, and add the requester to a match

## Status

Proposed, 18 December 2026. Built on branch `puck/harvester-capture-check`, not
merged or published. Mark asked for it on 18 December 2026: "add the ability for
harvester to see if something is already in capture so that we can gather
consensus from requesters". Amends
[ADR 0006](0006-supply-drafts-are-beads-tasks.md), which kept Harvester from
changing anything outside its own records.

## Context

A call records a need a platform has. When nothing answers it, someone logs it
in Capture as a request. Nothing checked whether Capture already had that need,
so the same need could be logged again, and Capture had no way to show that
several teams wanted it. On Mark's desk on 18 December 2026, 30 of 551 requests
had been closed as repeats after the fact.

Capture now has `find_similar`, which lists the requests that may already ask
for some text with a score from 0.5 to 1, and `add_requester`, which records one
more person or team asking for a request (Capture ADR-0033).

## Decision

- A new method, `checkCapture`, takes an open call. It runs Capture's
  `find_similar` with the call's need and `harvester:<call id>` as the
  reference, as its own `swamp behavior run`, with JSON inputs, no shell and a
  30 second limit.
- When the closest match scores at least `minScore` (0.8 by default), it runs
  Capture's `add_requester` on that request with the call's platform as the
  name, the reference, and the need as the note. Capture ignores the same
  reference again, so a rerun adds nobody twice.
- A weaker match is recorded as `possible` and a missing one as `none`. A person
  decides either way. Harvester never logs a new Capture request.
- What it found is kept on the call (`capture`) and shown in the report. A
  Capture that is missing or fails is recorded as `failed`, with the reason.
- The only commands Harvester runs are still `swamp` and `git`.

## Consequences

- Adding a requester is the first change Harvester makes outside its own
  records. It changes no request's status, owner or spec.
- Matching is by words in titles, so a need worded quite differently is missed
  and recorded as `none`. 0.8 keeps wrong additions rare; a person can look at
  `possible` matches.
- The person Harvester acts as must be a builder in Capture's people list.
- Calls stored before this version load with no check, and nothing else about
  them changes.
- Whether Harvester should log a new request when nothing matches is left to
  Mark.
