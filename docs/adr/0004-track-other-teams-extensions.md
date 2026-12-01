# 0004. Track other teams' extensions, read-only

## Status

Accepted, 1 December 2026 (Mark's decision HCN a, recommended change 6 on
"Harvester compared with the loop"). Supersedes the rule that only extensions in
the runner's own collectives can be tracked.

## Context

`track` refused any extension outside the runner's own collectives, checked
with `swamp auth whoami`. But a harvest moves something from one team to
another: the team adopting an extension is usually not the team that published
it, and on the registry different teams often publish under different
collectives. The own-collective rule stopped the adopting team from tracking the
very thing it wanted to adopt.

The `report` method also hid every tracked record outside the runner's current
collectives, so that a record kept after the runner left a collective would not
show that collective's extensions.

## Decision

- `track` takes an extension in any collective. It reads the extension's
  registry entry once, to check the name exists, and refuses one the registry
  does not have or cannot return. It no longer reads the account.
- Tracking is read-only towards the extension: Harvester never changes it,
  publishes it, opens pull requests on it or contacts its owners.
- `report` shows every record that names its teams, whichever collective it is
  in, because each was tracked deliberately and checked against the registry.
  Records made before teams were named were tracked under the old rule, so they
  are still shown only while the runner belongs to their collective. The
  untracked inventory still lists only the runner's own collectives.
- `assessSupply` is unchanged: it assesses the runner's own collectives only.

## Consequences

- An adopting team can track an extension another team publishes, without
  joining that collective.
- A report can now show extensions from collectives the runner does not belong
  to. They are names and evidence someone recorded, not registry data the
  runner could not otherwise read.
- An extension the registry hides from the runner cannot be tracked, and a
  failed registry read refuses the track rather than guessing.
- The `assertOwnCollective` check is removed. `report` and `assessSupply` still
  fail without a verified identity.
