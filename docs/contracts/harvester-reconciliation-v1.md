# Contract: `puddleworks.dev/harvester-reconciliation/v1`

What Harvester's `reconcile` method writes as the `reconciliation` resource,
instance `current`. Other workflows and agents read it to learn which needs are
unmet, which became satisfiable, whom to tell and what to build next.

Read it from a workflow with `data.latest("harvester", "current").attributes`,
or from the CLI:

```sh
swamp data get harvester current --json | jq '.content'
```

## Fields

| Field              | Meaning                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`           | Always `puddleworks.dev/harvester-reconciliation/v1`.                                                                                                                     |
| `at`               | When this reconciliation ran.                                                                                                                                             |
| `since`            | When the one before it ran, or null for the first.                                                                                                                        |
| `needs[]`          | Every need: `id`, `statement`, `status`, `demand` (`frequency`, `importance`, `score`), `action`, `capabilities`, `reason`, `coverage` (0 to 1), `change`.                |
| `newlySatisfiable` | Ids of open needs whose recommendation became reuse or compose this run.                                                                                                  |
| `regressed`        | Ids of open needs that became worse: no longer satisfiable, or lower coverage.                                                                                            |
| `notifications[]`  | For each newly satisfiable or regressed need: `need`, `change`, `action`, `capabilities`, `reason`, and `notify[]` (`by`, `kind`, `ref` of each asker).                   |
| `opportunities[]`  | Needs to adapt or build, best first: `need`, `statement`, `action`, `capability`, `missing`, `demand`, `sharedWith`, `effort`, `priority`.                                |
| `underused[]`      | `capability` and the open `needs` it meets, for capabilities chosen but not installed in this repository.                                                                 |
| `widelyUseful[]`   | `capability` and the open `needs` it covers half or more of, when there are two or more.                                                                                  |
| `events[]`         | Supply changes since `since`: `at`, `capability`, `change` (new, changed, deprecated, yanked, removed, restored, installed, uninstalled, configured, verified), `detail`. |
| `catalogue`        | `capabilities` known and how many are `available`.                                                                                                                        |

`action` is `reuse`, `compose`, `adapt`, `build` or `defer`, and is null for a
need that is not open. `change` is `first`, `newly-satisfiable`, `improved`,
`regressed`, `changed` or `unchanged`, and null for a need that is not open.
`effort` is 1 for adapt and 2 for build; `priority` is demand × (1 + number of
`sharedWith`) ÷ effort.

Each need's full evidence, candidate by candidate, and its Capture work request
draft are in the `ledger` resource under `needs.<id>.assessment`.

## Compatibility

Writers may add optional fields; readers ignore fields they don't know. Any
other change is a new format version.
