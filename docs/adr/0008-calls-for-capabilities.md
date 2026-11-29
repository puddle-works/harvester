# 0008. Track calls for capabilities before any extension exists

## Status

Accepted. Introduced in `0e5b6a9` (2026-11-12).

## Context

Stage 0 in Skelton's diagram is a call for capabilities. In the first version
an extension left stage 0 by linking a Lab feature request (`requestRef`).
`0e5b6a9` let a platform post a call with no extension attached. The README
says calls are local records, not a collective registry search.

## Decision

- `call` posts a call (id, need, platform); `answer` links a tracked extension
  to an open call, which lets it leave stage 0. Linking an outside request in
  `requestRef` still works.
- `closeCall` closes a call with a reason. A call can't be edited or
  reopened; post a new one instead.
- Reports list every call, including unanswered ones.

## Consequences

- A need can be recorded before anyone has built anything.
- Changing a call means closing it and posting another.
