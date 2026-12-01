# 0003. Where Harvester fits: the loop, Skelton's stages and two teams

## Status

Accepted, 1 December 2026 (Mark's decisions HPM a, HCN a and HTW a on the
comparison "Harvester compared with the loop", recommended changes 1, 2 and 5).

## Context

Puddle Works describes its work as one loop: Discover, Assess, Improve,
Distribute, Adopt. Harvester was built from Matthew Skelton's harvesting
diagram, whose stages 0 to 6 do not name the loop's steps. The README did not
say how the two relate, or when an organisation needs Harvester at all.

Skelton's harvesting moves a capability from the team that built it to a
platform that offers it to others. With one team there is nothing to harvest:
Mark's words were "the Loop doesn't work for a team of one". Harvester's records
did not say which team built an extension or which team was adopting it, so
nothing stopped one team tracking its own work as a harvest.

## Decision

- The loop is the frame; Skelton's stages sit inside it. Discover is stages 0
  and 1 (call for capabilities, candidate). Assess is stage 2 (value
  proposition) plus the platform's inspection. Improve happens inside stage 5,
  the trial. Distribute is stage 3 (showcase) plus the offering. Adopt is
  stages 4 to 6. The loop continues when new needs become a new call at stage
  0; the adopted record stays at stage 6, and linking the two is left for a
  later decision.
- An organisation grows into Harvester in four steps: one team with Capture and
  Factory, where Harvester is invisible; several teams, who need a read-only
  view of what exists, which is Search's job; a second team wanting something,
  where tracking and the handshake begin; and a platform team running the full
  loop.
- Harvester is not for a team of one. `track` names the source team and the
  adopting team, or the open call the extension answers, whose platform is the
  adopting team. It refuses with "this isn't a harvest" when both are the same
  team, compared ignoring case and surrounding spaces.

## Consequences

- `track` needs `sourceTeam`, and `adoptingTeam` or `call`. Given both, the
  adopting team must be the call's platform. Scripts that called
  it with only `extension` and `stage` now fail with a message naming the
  missing input.
- Records made before this change load with no teams and report "Teams not
  named." There is no method to add teams to them afterwards.
- Team names are free text. Harvester cannot tell two spellings of one team
  apart, beyond case and spaces.
- The README's "Where Harvester fits" section explains the frame. Search, not
  Harvester, owns step 2 of the growth path.
