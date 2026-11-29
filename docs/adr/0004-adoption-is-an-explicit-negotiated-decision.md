# 0004. Adoption is an explicit, negotiated decision, separate from stages and labels

## Status

Accepted. Introduced in `cfa519b` (2026-11-12), "Align harvesting evidence
with negotiated adoption", replacing the first version's design.

## Context

In the first version (`14d3f17`), an extension was "core" when its manifest
carried the `harvest-core` label, and stage 5 needed that label to be
published. `cfa519b` separated "optional adoption outcomes from stages and
registry metrics". The schema comment gives the reason for not converting old
data: "Old labels and free-text decisions cannot establish mutual agreement."
The README ties the new design to Skelton's talk: negotiation and "shaking
hands", the platform's choice to adopt, and consumers' independent choice to
use it.

## Decision

- Each extension has a stage (what activity it is in) and a separate
  `outcome`: `active`, `deferred`, `declined` or `adopted`.
- `decide` records an outcome with a reason. Deferring or declining is a
  legitimate result, not missing evidence, and can be resumed with `active`.
- Adoption is only `decide outcome=adopted` at stage 5, with an adoption
  agreement from both parties, an agreed steward, credit and a link to a
  usable offering. It records stage 6 and can't be withdrawn.
- The `harvest-core` label is optional published classification, not a gate.
  Harvester flags the label when no adoption is recorded.
- Adoption never mandates use. Consumer uptake is recorded separately in
  `reuseNotes`; a download count is not proof of voluntary use.

## Consequences

- Old free-text decisions and core labels were not turned into adoptions.
- Ownership never transfers automatically; any split of maintenance has to be
  written into the agreement.
- Licence, verified repository and a quality score of 80 stay as readiness
  guidance, reported for review but not blocking.
