# 0005. Track only extensions in your own collectives, and read as little account data as possible

## Status

Accepted. Introduced in `14d3f17`; collective tokens accepted in `29d7568`
(2026-11-12).

## Context

From the first version, tracking has been checked against
`swamp auth whoami`, and only the username and collectives are read; no email
or name is stored. The adversarial review of 2026.11.12.1 found that a
collective-token sign-in, as CI uses, has no username, so `track` failed with
"Not signed in"; `29d7568` made a token act for its own collective. The
`report` code says it authenticates first so that "an old tracked record must
not expose extensions from a collective the runner no longer belongs to".

Why tracking is limited to your own collectives (permission, privacy, scope,
or all three): **rationale not recorded.**

## Decision

- `track` accepts only `@collective/name` extensions in a collective the
  signed-in account (or token) belongs to.
- Only the username, or a token's collective, and the collective list are
  read from the account.
- Each `report` checks membership again and leaves out tracked records from
  collectives the runner has left. They are not deleted.
- If identity can't be verified, `report` fails without writing.

## Consequences

- Harvester is a tracker for your own nominated extensions, not a
  registry-wide harvesting programme. Leads in other collectives go in a call
  or the Lab.
- No profile emails are collected.

## Questions for Mark

- Why only your own collectives?
