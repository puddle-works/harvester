# 0008. Check Capture before a new request, and add the requester to a match

## Status

Accepted, 18 December 2026: merged as `bbbaf88` (PR #19), and with its
amendments merged as `fe27846` (PR #21) and published in 2026.12.18.4. Mark
asked for it on 18 December 2026: "add the ability for harvester to see if
something is already in capture so that we can gather consensus from
requesters". Amended on branch `puck/harvester-capture-rerun` (issue #20), with
Mark's approval of 18 December, so a call added to one request is never added to
a second, and amended again there after its review, which Mark answered "a" the
same day, and once more after the next review, on his choice of one more scoped
cycle. Amended on 1 January 2027 for issue #22, on Mark's request to work
through it: `checkCapture` asks for 20 matches, and `settleCapture` records what
a person decided. Amends [ADR 0006](0006-supply-drafts-are-beads-tasks.md),
which kept Harvester from changing anything outside its own records.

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
  reference on the same request.
- Once a call was added to a request, it stays with that request. A later run
  only refreshes that request's facts, and never adds the call elsewhere, even
  when another request now scores higher (Capture's `find_similar` doesn't rank
  a request higher for already listing the call). A run where Capture can't be
  asked keeps the link. Without this, a rerun added the same call to a second
  request and forgot the first, so one ask counted twice.
- When `add_requester` fails, the call keeps the request it tried, as `failed`,
  and the next run tries that request again and no other. Capture may have saved
  it despite the failure, and ignores it the second time.
- `find_similar` is asked for 20 matches, the most Capture gives. When Capture
  no longer lists the call's request, because it was closed as a duplicate or is
  listed with status `duplicate`, the call goes to no other request, since it
  may already be counted there, and a warning is logged. An added call keeps its
  record, with a note. A failed add isn't tried again, since Capture refuses to
  add to a duplicate, so it doesn't fail on every run; the record says a person
  decides where the call belongs. Capture counts a duplicate's requesters on the
  request it repeats (Capture PR #154). When all 20 places are taken by other
  requests, the call's request may only have been cut off, so a failed add is
  tried again on it. Once Capture has PR #154, an added request is never cut
  off: Capture scores it 1, as it holds the call's reference.
- `settleCapture` records what a person decided, with their note, as `settled`,
  and `checkCapture` then leaves the call alone. With `reset`, it clears the
  record, and the next `checkCapture` judges the call afresh. Neither changes
  anything in Capture.
- A weaker match is recorded as `possible` and a missing one as `none`. A person
  decides either way. Harvester never logs a new Capture request.
- What it found is kept on the call (`capture`) and shown in the report. A
  Capture that is missing or fails is recorded as `failed`, with the reason,
  unless the call was already added to a request; then it keeps that request,
  and the reason is noted beside it.
- The only commands Harvester runs are still `swamp` and `git`. The Capture runs
  happen in the swamp repository Harvester runs in.

## Consequences

- Adding a requester is the first change Harvester makes outside its own
  records. It changes no request's status, owner or spec.
- Matching is by words in titles, so a need worded quite differently is missed
  and recorded as `none`. 0.8 keeps wrong additions rare; a person can look at
  `possible` matches.
- The person Harvester acts as must be a builder in Capture's people list.
- A call stays with the first request it was added to, even if Capture later has
  a better one. Capture can't yet remove or move a requester, so a wrong
  addition stays; a person notes it on that request rather than adding the
  platform elsewhere by hand, which would count it twice. Harvester can add a
  requester to a request of any status, including a declined or withdrawn one,
  as an answer too.
- Calls stored before this version load with no check, and nothing else about
  them changes. A failed check stored by 2026.12.18.1 or .2 has no request, so
  its next run judges afresh.
- If Harvester's own save fails after Capture added the requester, the next run
  judges afresh too. Once Capture scores a request already holding the call's
  reference at 1 (Capture PR #154), it finds that one first and adding again
  changes nothing; before that, the call could be added to a second request.
- Whether Harvester should log a new request when nothing matches is left to
  Mark.
- The stored check stays one shape with an `outcome` field rather than a
  separate shape for each outcome, so checks stored by earlier versions, such as
  an `added` check with no request, still load. Checks stored before
  `settleCapture` load with no note.
- The reference stays `harvester:<call id>`, without the Harvester behavior's
  name. Capture knows a call by its reference, so changing it would add every
  call already added as a second requester. Two Harvester behaviors in one
  repository that share call ids would share references.
