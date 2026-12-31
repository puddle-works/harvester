# 0012. Reconcile demand with supply, deterministically

## Status

Accepted, 31 December 2026 (Mark's brief "Mission: Complete Harvester").

## Context

Mark's brief sets Harvester's purpose: keep discovering what people and agents
need, find what already meets each need, and highlight what still has to be
built ("Harvest needs. Discover capabilities. Build only what's missing."). Its
distinguishing feature is that it keeps reconciling the two as either changes.

Before this decision Harvester tracked Skelton's harvesting stages for
extensions a person chose to track. Its only demand record, a call, had no
criteria or provenance, and nothing searched the registry for a need, kept what
it found, or noticed a new or deprecated extension.

Other components cover parts of the problem but keep no memory:

- Search answers "does something already do this?" once: up to 10 registry hits,
  their adoption barriers and a reuse/smoosh/create hint. It stores no history,
  does not return dependencies or version history, and is private.
- Capture holds structured requests; Dredge finds repeated work in agent threads
  with a paid model and logs Capture drafts.
- Factory builds from an agreed Capture spec.

The brief asks for minimum sufficient intelligence, deterministic execution
where practical, explicit human accountability, and Swamp primitives over a
parallel framework.

## Decision

- **One ledger.** A `ledger` resource holds needs, the capability catalogue, the
  searches made and supply events. It sits beside the Skelton records, which are
  unchanged.
- **Needs** have a statement, criteria, importance (1 to 5), sources (human,
  agent, capture, dredge, call; who, ref, when, count) and a status (open,
  satisfied, deferred, declined). A need that repeats an open one, by the same
  source ref or criteria overlapping at least 60% (Jaccard on stemmed terms),
  adds its source there. Demand is frequency × importance.
- **Sources of demand**: `need` for people and agents; `importCalls` for the
  tracker's open calls; `importCapture` reads Capture's
  `capture-request-list/v1`; `importDredge` reads a `dredge-candidates/v1`
  document and checks its checksum as Dredge's receiver does. Harvester never
  logs a Capture request (ADR 0008 still holds).
- **Supply** comes from the Swamp CLI, as the rest of Harvester already reads
  it: `swamp extension search` per need (20 hits) and `swamp extension info` for
  new or changed hits and for capabilities an open need relies on. A query is
  not repeated within 24 hours unless forced. `swamp extension list` gives
  installed and `swamp model list` configured. Only `verify`, a person's note,
  makes a capability verified. Software and products outside the registry are
  recorded by hand with `offer`. Harvester does not use Search for this, because
  it needs the history and fields Search doesn't keep.
- **Matching uses no model.** A criterion is covered when every word of it, or
  one alternative of a word written `a|b`, appears in a capability's name
  (without the collective), labels or description after light stemming. Without
  explicit criteria each content word of the statement is one, leaving out
  function words and generic verbs such as "find" or "list". Each candidate
  records the evidence: which terms matched in which field, and what is missing.
  Fit is kept apart from availability (deprecated, yanked, removed),
  authorisation (licence) and readiness (discovered, installed, configured,
  verified).
- **Recommendation rules**, in order: reuse a full, available match; compose
  when up to three available capabilities cover every criterion between them;
  defer when the need has never been searched successfully; adapt the best
  candidate when it covers at least half; build when demand reaches `minDemand`
  (3, one person at normal importance); otherwise defer for lack of value. Build
  and adapt carry a draft in Capture's `create_request` shape, with
  `harvester-need:<id>` as the idempotency key.
- **Reconciliation** reassesses every open need each run and compares it with
  the last assessment: newly satisfiable, improved, regressed, changed or
  unchanged. It writes the `reconciliation` record
  (`puddleworks.dev/harvester-reconciliation/v1`), the markdown `demandReport`,
  whom to tell, and development opportunities ranked by demand × (1 + needs
  sharing the gap) ÷ effort (adapt 1, build 2). It notifies nobody itself.
- The `@puddleworks/harvester-reconcile` workflow runs discover, then reconcile.

## Consequences

- Matching is only as good as the words. A capability described in other words
  is missed until someone adds an alternative to the criterion, and a word
  shared by chance gives a weak partial match. Both are visible in the evidence,
  so a person can correct the criteria; neither is hidden behind a score.
- Discovery outside the swamp registry is manual (`offer`). Automatic package
  registry or web discovery waits until a need shows it is worth its trust and
  rate-limit costs.
- Capture requests and Dredge candidates are read, never written. A request
  closed in Capture updates its source's status; a person resolves the need.
- Calls (stage 0 of the Skelton tracker) become needs through `importCalls`,
  which the reconcile workflow runs first; the call itself is unchanged.
- The ledger is one document. With hundreds of needs and capabilities it stays
  small (tens of kilobytes); a much larger catalogue would need splitting.
