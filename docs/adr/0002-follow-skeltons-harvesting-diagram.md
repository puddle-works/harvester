# 0002. Follow Matthew Skelton's harvesting diagram, with stage 6 as a local interpretation

## Status

Accepted. Introduced in `14d3f17` (2026-11-06); evidence fields reworked in
`cfa519b` (2026-11-12).

## Context

The README names the source: the harvesting diagram on printed page 69 of
Skelton's ProductTank Auckland slides, and the talk's sections on negotiation,
adoption, independent consumer choice and knowledge diffusion. The diagram
numbers its activities but does not define node 6. The first commit called
stage 6 "an assumption"; `cfa519b` aligned the evidence with the negotiated
adoption Skelton describes.

Why Skelton's model was chosen as the basis for tracking extensions:
**rationale not recorded.**

## Decision

Track extensions through stages 0 to 6:

0. Call for capabilities
1. Candidate
2. Value proposition
3. Showcase
4. Negotiate stewardship
5. Collaboration and possible adoption
6. Re-commoned (local interpretation): an explicit adoption has been recorded

Each stage has its own evidence fields. The README says these fields are this
implementation's way of recording the activities, not a checklist from Skelton,
and that stage 6 is not claimed to be Skelton's definition.

## Consequences

- Moving on means recording evidence, one stage at a time.
- Stage 6 no longer loops back to 0 or erases evidence (it did before
  `cfa519b`). New calls and candidates start new journeys instead.
- Old stage-6 records show "Review adoption" until someone records the
  adoption properly.

## Questions for Mark

- Why Skelton's harvesting model?
- Is "re-commoned, adoption recorded" the meaning you want for stage 6?
