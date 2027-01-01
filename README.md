# harvester

**Harvest needs. Discover capabilities. Build only what's missing.**

Harvester keeps a list of what people and AI agents need, finds what already
exists that could meet each need, and tells you, for each one, whether to reuse
something, combine a few things, extend something close, build something new, or
wait. It keeps checking: when a new extension is published, or one changes or is
withdrawn, Harvester notices, reassesses the needs it affects, and says which
ones can now be met and who asked for them.

It is a [swamp](https://swamp-club.com) extension, `@puddleworks/harvester`. It
recommends; a person decides. It never installs software, logs requests, builds
anything or contacts anyone.

Harvester has two parts:

1. **[Needs and what meets them](#needs-and-what-meets-them)**: the demand and
   supply loop described above. This is the main use.
2. **[Tracking a harvest between teams](#tracking-a-harvest-between-teams)**:
   evidence for Matthew Skelton's harvesting stages, when one team's extension
   is adopted by another, plus two checks on our own extensions (`assessSupply`
   and `reviewScore`).

## Needs and what meets them

### The idea in one picture

```text
people, agents,             swamp registry,
Capture, Dredge             products you record
      │                           │
      ▼                           ▼
   needs ──────── match ──── capabilities
      │      (word by word,       │
      │       with evidence)      │
      ▼                           ▼
reuse · compose · adapt · build · defer
      │
      ├─ newly satisfiable? tell whoever asked
      └─ build or adapt? a draft request for Capture
```

Each run of the `@puddleworks/harvester-reconcile` workflow brings the tracker's
open calls in as needs, searches the registry for every open need, records what
is new or changed, and reassesses every open need. The answer is a report you
read and a record other workflows can read.

### Try it in five minutes

In a swamp repository (`swamp repo init` makes one):

```sh
swamp extension pull @puddleworks/harvester
swamp model create @puddleworks/harvester harvester

# 1. Say what you need. Criteria are what a match must do; a|b means either word.
swamp model method run harvester need \
  --input statement="Find credentials committed anywhere in a git repository's history" \
  --input 'criteria=git history, secret|credential' \
  --input by="Security team"

# 2. Search the registry and reassess every need.
swamp workflow run @puddleworks/harvester-reconcile

# 3. Read the answer.
swamp data get harvester demand-md --json | jq -r .content
```

On the live registry that need gets **Reuse @puddleworks/git-history-secrets**,
because its name contains "git", "history" and "secret", and the report says it
is licensed but not installed in this repository yet.

### Where needs come from

| How                         | Command                                                                                                         | What is recorded                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A person or an agent asks   | `need` with `statement`, `by`, and optionally `criteria`, `importance` (1 to 5, default 3), `kind=agent`, `ref` | One need, with who asked and their reference.                                                                         |
| Requests already in Capture | `importCapture` (`capture=` the Capture behavior, `as=` who reads, `scope=mine`, `available` or `shared`)       | Each request that still wants something built, with `capture:#12` as its reference. Closed ones are not imported.     |
| Open calls in the tracker   | `importCalls`, which the reconcile workflow runs first                                                          | Each open call, by its platform, with `call:<id>` as its reference. A call closed later is marked closed on its need. |
| Repeated work Dredge found  | `importDredge --input path=<file>`, a `dredge-candidates/v1` file                                               | Each candidate scoring at least `minSwampability` (6), counted by how many threads it was seen in.                    |

**The same need twice is one need.** A need with the same reference as an
existing one, or whose criteria share at least 60% of their words with an open
need, adds its asker to that need instead of making a new one. The same asker
twice counts once. Demand is the number of times it was asked (Dredge counts its
threads) times its importance.

**Criteria decide the match.** Without criteria, each meaningful word of the
statement becomes one, leaving out small words and verbs every tool has, such as
"find", "list" or "check". Words are compared in a rough root form, so
"certificates" matches "certificate" and "expiring" matches "expire". Give
criteria when the statement is vague, and use `a|b` when the same thing goes by
two names (`secret|credential`).

### Where capabilities come from

- **The swamp registry.** `discover` runs `swamp extension search` with each
  open need's words, keeps up to 20 hits, and reads `swamp extension info` for
  hits that are new or have changed. It also rechecks capabilities an open need
  relies on even when no search lists them, so a deprecation or removal is
  noticed. A search made in the last 24 hours is not repeated (`searchTtlHours`,
  or `force=true` to search anyway).
- **Software and products outside the registry.** Record them with `offer`, for
  example
  `--input name=product:pagerduty --input kind=product --input
  description="Alerts the on-call engineer by phone"`.
  They are matched like extensions. Nothing is installed.

For every capability Harvester keeps its version history, description, labels,
licence, quality score, dependencies, repository and documentation link, when it
was first and last seen, and every change: new, changed, deprecated, yanked,
removed, restored.

It also tracks how ready each one is **here**:

| Readiness  | How Harvester knows                                                 |
| ---------- | ------------------------------------------------------------------- |
| discovered | Found in the registry or offered.                                   |
| installed  | `swamp extension list` in this repository shows it pulled.          |
| configured | `swamp model list` shows a behavior of one of its types.            |
| verified   | A person ran `verify` with a note saying how they checked it works. |

### How a recommendation is made

For each open need Harvester checks every capability against every criterion. A
criterion is met when all its words (or one word of each `a|b`) appear in the
capability's name, labels or description. The collective's name (`@acme/`) does
not count. Then, in this order:

| Recommendation | When                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| **Reuse**      | One available capability meets every criterion.                                                        |
| **Compose**    | Two or three available capabilities meet every criterion between them.                                 |
| **Defer**      | The registry hasn't been searched for this need successfully yet: not enough evidence.                 |
| **Adapt**      | The closest available capability meets at least half of the criteria.                                  |
| **Build**      | Less than half is met, and demand is at least `minDemand` (3: one person asking at normal importance). |
| **Defer**      | Less than half is met, and demand is below `minDemand`: not worth building yet.                        |

A deprecated, yanked or removed capability is never recommended; the reason says
it would have met the need. The recommendation is about **fit**. **Licence** and
**readiness** are shown beside it, because "it does the job" and "we may use it
here today" are different questions.

Every recommendation comes with its evidence: for each candidate, which criteria
it meets, which words matched and where, and what is missing.

No AI model is used anywhere in this. The rules are simple enough to check by
hand, they give the same answer every time, and they cost nothing to run
([ADR 0012](docs/adr/0012-reconcile-demand-with-supply.md)).

### What you get

`reconcile` writes three things:

- **The demand report** (`demandReport`, instance `demand-md`), in markdown:
  newly satisfiable needs and whom to tell, needs that got worse, a table of
  recommendations, ranked development opportunities, capabilities that would
  help but aren't installed, each need's evidence, decided needs and supply
  changes since the last run.
- **The reconciliation record** (`reconciliation`, instance `current`) in format
  `puddleworks.dev/harvester-reconciliation/v1`, for other workflows and agents
  ([contract](docs/contracts/harvester-reconciliation-v1.md)).
- **The ledger** (`ledger`): every need, capability, search and change, kept
  between runs.

**Development opportunities** are the needs to adapt or build, ranked by demand
× (1 + the number of other needs missing the same thing) ÷ effort, where
adapting counts as 1 and building as 2. A gap many needs share ranks higher,
because one build serves them all.

**For build and adapt**, each need carries a draft work request in the shape of
Capture's `create_request` (title, description with the criteria and evidence,
candidate extensions, `change`, and `harvester-need:<id>` as the idempotency
key, so logging it twice gives the same request). Harvester logs nothing. Review
the draft, check Capture for a similar request, and log it yourself; once agreed
in Capture, Factory can build it.

### Deciding

A person closes the loop:

```sh
swamp model method run harvester resolve --input need=<id> --input outcome=satisfied \
  --input capability=@puddleworks/git-history-secrets --input by="Security team" \
  --input note="Installed and ran it on the main repo"
swamp model method run harvester verify --input capability=@puddleworks/git-history-secrets \
  --input by="Security team" --input note="Found the test key we planted"
```

`outcome` is `satisfied` (naming the capability), `deferred`, `declined` or
`open` to reopen. Decided needs keep their history and are no longer reassessed.

### Run it every week

```sh
swamp workflow run @puddleworks/harvester-reconcile
swamp workflow trigger set @puddleworks/harvester-reconcile --schedule "0 7 * * 1"
```

### See the whole loop without the live registry

`examples/scenario/run.sh` runs the full story through the real swamp CLI in a
throwaway repository, with a recorded registry so the answer never changes: a
need for renewing TLS certificates is captured; the registry has only a
certificate viewer, so Harvester recommends **build**; the need stays open; a
certificate rotator is published; Harvester discovers it, reassesses the need,
marks it newly satisfiable and recommends **reuse**, telling the team that
asked. It stops with an error if any step gives a different answer.

```sh
sh examples/scenario/run.sh
```

The same story is an automated test, the first of the needs tests in
`extensions/models/harvester_test.ts`.

### What it doesn't do yet

- It finds software outside the swamp registry only when you `offer` it.
- It matches words, not meaning: a capability described in other words is missed
  until a criterion names that word as an alternative. The evidence shows what
  matched, so a wrong match is easy to spot.

[GAP-ANALYSIS.md](GAP-ANALYSIS.md) lists what is done and what is next.

## Tracking a harvest between teams

The rest of this README covers the harvest tracker. It records evidence of
useful work, buyer interest, negotiation and collaboration, with explicit
decisions to defer, decline or adopt, following the activities in Matthew
Skelton's harvesting diagram (Team Topologies, Conflux 2024). A person decides
every move: Harvester never deprecates, transfers, publishes, contacts anyone or
requires teams to use an offering.

The source is the harvesting diagram on printed page 69 of the
[ProductTank Auckland slides][slides]. The [talk][talk] describes negotiation
and "shaking hands" at 54:22, the platform's choice to adopt at 56:03,
consumers' independent choice to use it at 56:36, and active knowledge diffusion
at 1:00:55. The evidence fields below are this implementation's way of recording
those activities, not a checklist prescribed by Skelton.

## Where Harvester fits

Puddle Works runs one loop: **Discover → Assess → Improve → Distribute →
Adopt**. Skelton's stages sit inside it:

| Loop step  | Skelton's stages in Harvester                                    |
| ---------- | ---------------------------------------------------------------- |
| Discover   | 0 Call for capabilities and 1 Candidate                          |
| Assess     | 2 Value proposition, plus the platform's inspection              |
| Improve    | inside 5 Collaboration: the trial feedback and resulting changes |
| Distribute | 3 Showcase, plus the offering the platform runs                  |
| Adopt      | 4 Stewardship to 6: the trial and the adoption decision          |

The loop then starts again: an adopting team's new needs become a new call at
stage 0. The adopted record itself stays at stage 6. Post the new call with
`follows=` naming the adopted extension that led to it (see
[Following on from an adoption](#following-on-from-an-adoption)).

Harvester is for when one team builds something and a different team adopts it.
It is not for a team of one: with only one team there is nobody to harvest from,
and `track` refuses when the same team is named on both sides. An organisation
grows into it:

1. **One team** uses Capture and Factory. Harvester is invisible.
2. **Several teams** need a read-only view of what already exists. That is
   Search's job, not Harvester's.
3. **A second team wants something** another team built. Tracking and the
   handshake begin here: `track` names both teams.
4. **A platform team runs the full loop**, posting calls, inspecting, agreeing
   terms and offering what it adopts.

## Stages

| Stage | Name                                | Evidence                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Call for capabilities               | A platform posts a call with `call`, before any extension exists. A tracked extension moves on once it `answer`s an open call, or links an outside request in `requestRef`.                                                                                                                                                                                                                                |
| 1     | Candidate                           | `discoveryNotes`: source team, how it was found, follow-up owner/action. `flowEvidence`: a demonstrated improvement to flow or reduced effort.                                                                                                                                                                                                                                                             |
| 2     | Value proposition                   | `valueStatement`: wider value, beneficiaries, incentives to share, stewardship costs and how to assess benefit.                                                                                                                                                                                                                                                                                            |
| 3     | Showcase                            | A `showcase` record and `interest` from prospective consumers or platforms, with their feedback. A steward need not be agreed yet.                                                                                                                                                                                                                                                                         |
| 4     | Negotiate stewardship               | Named `platform` and `steward`, `negotiationNotes`, `inspectionNotes` saying what the platform inspected and found, `collaborationAgreement` recording the terms of a trial (scope and care responsibilities), and each party's own agreement to those terms (`agree to=collaboration`).                                                                                                                   |
| 5     | Collaboration and possible adoption | `collaborationNotes` covering trial feedback and the originating team's needs. Adoption additionally requires a current inspection, `adoptionAgreement` terms with each party's own agreement (`agree to=adoption`), agreed stewardship, `credit` recording the value recognised and attributing it back to the original grouping, and `offeringRef` linking a usable offering, documentation and support. |
| 6     | Re-commoned (local interpretation)  | An explicit adoption decision has been recorded. Use `reuseNotes` to review voluntary uptake, feedback and outcomes, including no uptake.                                                                                                                                                                                                                                                                  |

The diagram does not define node 6. This implementation uses it to record an
agreed adoption and shared offering; it does not claim that Skelton defined
"re-commoned" as stage 6. The innovation cycle leads to new calls and
candidates, not to erasing an adopted capability's agreement, attribution and
history.

These are evidence records, not electronic signatures. Harvester checks that the
records exist; a person must verify their content.

## Shaking hands

Skelton describes adoption as a handshake between the platform and the original
grouping. Harvester records it in two steps. First record the terms with
`collaborationAgreement` (for the trial) or `adoptionAgreement` (for adoption).
Then each side records its own agreement with `agree`. These commands work only
on an extension you have already tracked with `track` (see [Use](#use) below for
setting up and tracking); otherwise `agree` says the extension "is not tracked":

```sh
swamp model method run harvester agree --input extension=@acme/tool --input to=collaboration --input party=platform --input by="Developer platform team"
swamp model method run harvester agree --input extension=@acme/tool --input to=collaboration --input party=source --input by="Payments team"
```

`party=source` is the original grouping. One side cannot agree for the other,
and text in the terms that mentions agreement does not count. Changing the terms
clears both sides' agreement to the old terms, so they agree again. Adoption is
agreed separately, at stage 5, after the trial. Once a capability is adopted,
the agreed terms and `credit` are kept as agreed and cannot be rewritten;
`reuseNotes` stays open.

## Decisions and optional use

Stage describes the activity; `outcome` is `active`, `deferred`, `declined`,
`adopted` or `retired`. Use `decide` with a reason to defer or decline at any
pre-adoption stage. These are legitimate outcomes, not missing evidence. The
current owner retains care. Resume with `outcome=active` and a reason; earlier
evidence and the decision history remain available.

Use `decide` with `outcome=adopted` at stage 5 once the agreement and offering
evidence are present. It records stage 6. Neither `record decision=...` nor a
registry label constitutes an adoption decision. `advance` handles activities
0–5 only; it cannot adopt or reset stage 6.

Skelton expects technology "to disappear in a short space of time" (58:43). When
the platform stops offering an adopted capability, use `decide` with
`outcome=retired` and a reason. Only an adopted capability can be retired;
before adoption use `deferred` or `declined`. A retired record keeps its stage,
agreement, attribution and history, takes no new agreements, and cannot be
reopened: what follows it is a new call or candidate. `reuseNotes` stays open.

## Following on from an adoption

Skelton's diagram has an arrow from 6 back to 0: an adopted capability
"fertilises new products" (52:18). In Harvester that arrow is a new call, not
the same extension starting again. When using an adopted extension leads to a
new need, post the call with `follows=` and the extension's name:

```sh
swamp model method run harvester call --input id=deploy-previews --input need="A preview environment for every deploy" --input platform="Developer platform" --input follows=@acme/tool
```

The extension must be tracked and adopted, or adopted and since retired; an
extension that was never adopted is refused. The link is set when the call is
posted and cannot be changed. The adopted record is not touched: it stays at
stage 6 with its agreement, credit and history. The report shows "Follows from
@acme/tool." on the call, and "Led to calls: deploy-previews" under the adopted
extension. Calls posted before this version follow from nothing.

Platform adoption does not mandate consumer uptake. Record consumer experience
separately in `reuseNotes`; a download count does not establish voluntary use or
value. A narrow mandatory-use exception, such as security, needs its own
justification and usability review. Adoption may mean supporting an integration
while upstream maintenance stays with the source team; spell this out in the
agreement. No automatic ownership transfer occurs.

## Core

`harvest-core` is optional published classification, not a harvesting gate.
Harvester flags the label if no explicit adoption is recorded. No new label or
collective is needed to nominate, defer, decline or adopt a capability. The
`platform` field identifies which platform is adopting it; core is not
necessarily organization-wide.

Licence, repository verification and a quality score of 80 are retained as local
readiness guidance, separate from Skelton's stages. Missing checks are reported
for human review, not used as proof of value. Pull readings remain supporting
context; growth is never required to move on.

## Inspection

Skelton: "the platform inspects it, we shake hands over it" (54:22). Before a
trial (leaving stage 4) and again before adoption, record what the platform
inspected and found with `inspectionNotes`. Harvester stores the note, its date,
and which readiness concerns (licence, repository, score) the latest registry
reading showed at that moment. A concern the inspection saw stays advice: a
person has judged it. A concern that appears after the inspection blocks the
next step until someone inspects again. A new `inspectionNotes` replaces the
last one.

## Use

`track` takes any extension the registry has, in your collectives or another
team's. It only reads the registry entry, to check the name exists; it never
changes, contacts or publishes anything. Name the team that built it
(`sourceTeam`) and the team adopting it (`adoptingTeam`), or the open call it
answers (`call`), whose platform is then the adopting team; given both, they
must match. The same team on both sides is refused: that isn't a harvest.

`report` and `assessSupply` read your username and collectives with
`swamp auth whoami`, to list your own collectives. No email or name is stored. A
collective token works too: it has no username, so its own collective is used.

Harvester reads the registry by running `swamp auth whoami` and
`swamp extension info` as subprocesses, so `swamp` must be on your `PATH`.
`report` and `assessSupply` also run
`swamp extension search --collective <own-collective>`: one listing per
collective, with pages of 100 when needed. `assessSupply` then runs
`swamp extension info` once per listed extension and reads review files from
GitHub over HTTPS. For an Amp-hosted repository it runs `git clone`,
`git ls-tree` and `git cat-file` (below). `reviewScore` runs
`swamp extension info`, `swamp extension quality` on a temporary copy, and
`git rev-parse`, `git remote get-url` and `git ls-files` in the checkout
(below). `checkCapture` runs `swamp behavior run <capture> find_similar` and
`add_requester` in the same repository (below). For needs, `discover` runs
`swamp extension search <words>`, `swamp extension info`, `swamp extension list`
and `swamp model list`, and `importCapture` runs Capture's `list_requests`.
Those are the only commands it runs. Tracked extension names must match
`@collective/name` before they are passed to one.

Inside a swamp repository (create one with `swamp repo init` if you don't have
one), pull the extension and create its model once:

```sh
swamp extension pull @puddleworks/harvester
swamp model create @puddleworks/harvester harvester
```

Swamp's extension archive pins imported dependencies. The source repository's
`deno.json` and `deno.lock` support development but are not in that archive. For
the Desk, adding Harvester `2026.12.28.1` to the tracked Desk lockfile and
validating offline with the router on remain tasks for Desk #43.

Then track extensions, record evidence and move them on:

```sh
swamp model method run harvester call --input id=fast-onboarding --input need="Onboard a new team in a day" --input platform="Developer platform"
swamp model method run harvester track --input extension=@acme/tool --input stage=0 --input sourceTeam=Payments --input call=fast-onboarding
swamp model method run harvester track --input extension=@other/linter --input sourceTeam="Team A" --input adoptingTeam="Team B"
swamp model method run harvester record --input extension=@acme/tool --input steward=platform-team
swamp model method run harvester advance --input extension=@acme/tool --input to=2 --input note="why"
swamp model method run harvester decide --input extension=@acme/tool --input outcome=deferred --input note="No support capacity yet"
swamp model method run harvester decide --input extension=@acme/tool --input outcome=active --input note="Capacity now available"
swamp model method run harvester decide --input extension=@acme/tool --input outcome=adopted --input note="Both teams approved the supported offering"
swamp model method run harvester closeCall --input id=fast-onboarding --input note="Met by @acme/tool"
swamp model method run harvester untrack --input extension=@acme/tool   # older stored versions keep its history
swamp workflow run @puddleworks/harvester-weekly   # weekly: refresh, then report
swamp model method run harvester reviewScore --input extension=acme/tool   # one extension's score, and how to raise it
```

The commands illustrate separate actions, not a complete walkthrough: record the
table's evidence before advancing or adopting. The steward has no default; it
must be agreed before leaving stage 4.

`report` writes two files: markdown (`report`, instance `weekly`) and HTML
(`reportHtml`, instance `weekly-html`). The distinct names avoid a data-instance
collision in current Swamp; consumers of the old HTML instance `weekly` should
switch to `weekly-html`.

The HTML report redraws Skelton's diagram: his legend on the left, and the loop
from 0 at the bottom left, up to 1 and 2, down through 3 to 5 on the right, and
back along the bottom through 6 to 0. Each stage lists its tracked extensions by
name, with a coloured edge and a status word. Open calls sit at stage 0.
Deferred and declined extensions remain at their stage with explicit labels;
stage 6 is labelled as the local interpretation. A stage with more than five
names folds the rest into "+N more". The team and platform bands are the
diagram's context only; Harvester records the team that built each extension and
the team adopting it, not where they sit on the diagram. Each extension's
evidence starts with "Source team: … Adopting team: …", or "Teams not named."
for records made before teams were named. Select a name to jump to its evidence
or decision notes. Screens narrower than 1280 px use a vertical stage list with
the legend text under each stage.

The report shows every extension tracked with named teams, whichever collective
it lives in. All other extensions in your own collectives appear under **Not yet
tracked**, outside the wave, without an inferred stage. No registry result is
automatically tracked. Totals include the union of registry listings and tracked
records, including tracked extensions no longer listed. Records made before
teams were named were tracked under the old own-collective rule, so they are
shown only while you still belong to their collective; the others are omitted,
not deleted. If a listing fails, the report shows scoped tracked records with an
explicit unknown inventory count. If identity cannot be verified, reporting
fails without writing new reports. Calls are local records, not a collective
registry search.

Ready means the evidence supports the next activity or decision, not an
obligation to adopt. Registry pull counts remain supporting context only.

A second `refresh` on the same UTC day adds no reading, so a rerun is safe.

### Preview with synthetic data

`examples/preview.ts` serves the real HTML renderer with 19 fictional extensions
across two fictional collectives. It never reads the registry or writes tracking
data. Its scenario links cover every stage and outcome, four tracked extensions,
no tracked extensions, inventory failure and a crowded stage.

```sh
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
"$DENO" run --allow-env=PORT --allow-net examples/preview.ts
```

The server listens on port 8000 by default; set `PORT` to change it.

## Supply-side assessment

`assessSupply` checks every extension in your own collectives for things that
may stop another team adopting it. It uses only facts that already exist:

- the registry entry: licence, linked and verified repository, quality score,
  labels, last update (180 days or more counts as stale), deprecation and yanks;
- the repository's `swamp-extension-review/*.json` rubrics: whether the
  published version was reviewed, and any verdict other than `pass` or `na` in
  its latest review (such as `issue`, `fail`, or an unfinished `pending`). A
  review file that isn't a valid rubric (not JSON, no version, too large, or a
  folder or link named `.json`) is a barrier of its own, naming the file.

```sh
swamp model method run harvester assessSupply
```

It writes the `supply` resource (barriers per extension) and a markdown file
(`supplyReport`, instance `supply-md`).

If a registry or review read fails, the assessment reports partial coverage and
counts the extensions it could not finish, without treating an unchecked review
as a barrier. The `unchecked` list, `uncheckedCount`, and `partial` fields are
stored in `supply`; the next run reads those extensions first. A later complete
run clears the list and reports complete coverage. Older assessments gain the
coverage summary on their next run.

### GitHub issue drafts

Lowering a barrier improves an extension you already own, so it is an issue in
that extension's own repository on GitHub. It is not a Capture request: Capture
is for new functionality. For each extension with barriers, `assessSupply`
drafts one GitHub issue with four fields:

| Field         | What it holds                                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`       | "Lower the adoption barriers in `<extension>`"                                                                                                                                         |
| `description` | The issue body: the barriers, then "Done when a new assessment of the next published version finds none of these.", then the line `Harvester reference: <externalRef>`.                |
| `repository`  | The extension's repository, as the registry gives it. This is where the issue goes. It is empty when the registry links none; the report says so and you find the repository yourself. |
| `externalRef` | `harvester-supply:<extension>@<version>`. One version always gets the same reference, and a new version gets a new one.                                                                |

In the description, every `@name` and `#number`, the extension's own name
included, is put in a code span, so the issue mentions no person or team and
links no other issue. The reference line is left as it is.

The reference is in the issue body because a GitHub issue has no field of its
own for it. That way a search of the repository's issues finds an issue already
opened from the same draft.

A draft looks like this in the report:

```markdown
### Lower the adoption barriers in @acme/tool

Repository: https://github.com/acme/tool

External reference: harvester-supply:@acme/tool@2026.11.20.1

Harvester's supply-side assessment of `@acme/tool` 2026.11.20.1 found what may
stop another team adopting it:

- No licence in the registry, so another team can't tell whether they may reuse
  it.
- No labels, so it is hard to find by searching the registry.

Done when a new assessment of the next published version finds none of these.

Harvester reference: harvester-supply:@acme/tool@2026.11.20.1
```

**Harvester opens nothing.** It never runs `gh`, so no issue exists until you
open it. It also tracks nothing, changes no extension and contacts no one.
Review the drafts. For each one you want, save its description to a file, then
run these with the draft's own repository, title and external reference:

```sh
# 1. Was this draft already turned into an issue, open or closed?
#    If it lists one whose reference line is exactly this one, stop.
gh issue list --repo acme/tool --state all --search '"harvester-supply:@acme/tool@2026.11.20.1"'

# 2. If not, open it.
gh issue create --repo acme/tool \
  --title 'Lower the adoption barriers in @acme/tool' \
  --body-file description.md
```

GitHub does not refuse a second issue with the same text, so step 1 is what
stops a duplicate. `--state all` finds open and closed issues. Keep the double
quotes around the reference, so GitHub matches it as one phrase. GitHub still
matches words, not exact text, so the reference for version `1.0` can also find
an issue opened for `1.0.1`. Open each issue it lists and compare its "Harvester
reference" line with the draft's: stop only when they are the same. If step 1
prints an error, nothing was checked: don't open the issue until it runs
cleanly. Use `gh issue list --search`, not `gh search issues`: gh 2.106 rewrites
a search word that contains a colon, and every reference contains one, so
`gh search issues` fails. A newly opened issue can take a minute or so to appear
in search. Keep the single quotes on the title too: it comes from the registry,
and single quotes stop your shell treating any part of it as a command. They
can't protect a value that itself holds a quote, `$`, a space or another unusual
character, so when the extension's name, version or repository holds one, the
report says under that draft not to paste it: send it to the portfolio manager
instead. Opening an issue needs write access to that repository.

**A repository not on GitHub**, such as an Amp-hosted one, can't take an issue.
The report says so under that draft: send the draft to the portfolio manager,
who records it in BACKLOG.md in the portfolio repository.

### Where review rubrics are read from

Review rubrics are read from where the registry says the repository is:

- **GitHub** (`https://github.com/owner/repo`): one contents listing per
  repository from `api.github.com` (plus one more request when the folder is
  missing, to tell a missing folder from a private repository), then each JSON
  file, only from `raw.githubusercontent.com`. No credentials are sent. A
  private repository reads as "could not be read publicly", which is what
  another team would find.
- **Amp-hosted** (`https://ampcode.com/@namespace/name`): a shallow clone
  without a checkout or file contents, with your own git credentials, into a
  temporary directory that is removed afterwards. Only the review files'
  contents are then fetched. If the clone fails, the barrier says the repository
  is Amp-hosted and couldn't be read.
- **Anywhere else**: not tried. The barrier names the host and says Harvester
  can only read GitHub and Amp-hosted repositories.

Each network read times out after 15 seconds and each git command after 60.
Review files over 1 MB are not read, and at most 20 are read per repository.
Text taken from review files and the registry is reduced to one line before it
goes into a draft, so it can't add sections to the markdown you copy from. It is
still someone else's text: read a draft before you create a task from it.

Unauthenticated GitHub allows 60 requests an hour, about two assessments of a
25-extension collective (fewer if many repositories have no review folder). If
GitHub refuses a read (rate limit or outage) or a read times out, that
extension's review is marked "not checked this run" in the report and adds no
barrier: run again later. MARSH records are not read (see ADR 0002).

## Review one extension's score

`reviewScore` puts the registry's score for one extension beside a local
`swamp extension quality` run of its source, and says what would earn each
missing point. It is part of Assess: it needs nothing tracked, and it changes no
stage, evidence or report.

```sh
swamp model method run harvester reviewScore --input extension=acme/tool
```

It answers in lines like these, stored as `items` in the `score` resource:

```text
@acme/tool: the registry gives it 100% (A) for 2026.01.02.1.
The checkout in ~/dev/tool scores 93% (A), 15 of 16 points.
The two differ: the published version (2026.01.02.1) may be older than the checkout (2026.02.03.1).
LICENSE file included: add a LICENSE file and list it under additionalFiles in manifest.yaml. +1 point, to 100% (A).
```

- **The checkout** is the folder named after the registry's `repository`, in
  `~/dev`. Set another folder with the `checkoutsDir` setting, such as
  `swamp model create @puddleworks/harvester harvester --global-arg checkoutsDir=~/src`.
  It must be a Git checkout of that repository, with the extension's
  `manifest.yaml` at its root. If it isn't there, the answer says where it
  looked and still gives the registry's score. Nothing is cloned or fetched, so
  pull first if your checkout is behind.
- **Your checkout doesn't change.** Its files are copied to a temporary folder,
  uncommitted ones included and ignored ones left out, and the copy is scored
  and removed. A symbolic link that leads out of the checkout is not copied.
- **Points for a verified repository** can only be given by the registry, so a
  local run never earns them. They count as earned here once the registry has
  verified the repository.
- **When nothing is left to earn**, locally and in the registry, `items` is
  empty.
- **It takes 8 seconds at most.** If the local run hasn't finished by then, you
  get the registry's score and are told to run it again.

### Ask for it in Claude Code

The package is also a recipe pack for `@puddleworks/recipes`, so puddlerouter
can answer without a model:

| Phrase                                         | Answer                                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `review extension acme/tool against its score` | The lines above, or "This extension already earns every scored factor." when none is left |

It uses the model named `harvester`. Harvester's other methods write to its
records, so the recipe asks before it runs unless `puddlerouter.yaml` says this
method only reads: `reads: ['@puddleworks/harvester reviewScore']`.

## Is it already in Capture?

A call is a need someone has. Before anyone logs it in [Capture][capture] as a
new request, `checkCapture` asks Capture whether it is already there. If it is,
Harvester adds the call's platform to that request as one more person asking for
it. One request then gathers everyone who wants it, and the most wanted needs
stand out, instead of the same need sitting in Capture several times.

```sh
swamp model method run harvester checkCapture --input call=secrets-in-history
```

For the Desk's weekly check, use read-only mode explicitly:

```sh
swamp model method run harvester checkCapture --input '{"call":"secrets-in-history","readOnly":true}'
```

Read-only mode records what it found in Harvester but never adds a requester in
Capture. Capture's `find_similar` still writes its own `similar-latest` result.
Read-only mode reports even a close match as possible, for a person to decide.
It keeps an earlier confirmed addition or an unconfirmed failed addition, rather
than claiming a failed addition succeeded. Without `readOnly`, the existing
requester-adding behavior below remains the default. Desk #43's workflow test
must assert `readOnly: true`.

It runs Capture's `find_similar` with the call's need, asking for the 20 closest
requests, the most Capture gives, then:

- **A close match** (score at least `minScore`, 0.8 unless you set it): it runs
  Capture's `add_requester` on that request, naming the call's platform, with
  `harvester:<call id>` as the reference and the need as the note.
- **Once added, a call stays with that request.** Running `checkCapture` again
  never adds the call to a second request, even when another one now scores
  higher, and a run where Capture can't be asked keeps the link too. Capture
  itself ignores the same reference on the same request, so a call is counted
  once.
- **If adding fails**, the call remembers the request it tried, and the next run
  tries that same request again, never another. Capture may have saved it
  despite the failure; trying again then changes nothing. If Capture no longer
  lists that request, or lists it with status `duplicate` (Capture won't add to
  a duplicate), it isn't tried again, and the report says a person decides where
  the call belongs. If all 20 places go to other requests, that request may only
  have been cut off, so it is tried again.
- **If someone closes that request as a duplicate** in Capture, the call stays
  with it, and the report keeps showing it as it was last seen, noting that
  Capture no longer lists it. Capture counts the call's platform on the request
  it repeats once it has the change in puddleworks-capture PR #154.
- **A wrong addition stays.** Capture can't yet remove or move a requester, so
  if Harvester added a call to the wrong request, note it on that request in
  Capture rather than adding the platform to another one by hand, which would
  count it twice.
- **A weaker match**: it records the request as a possible match and adds
  nobody. A person decides.
- **No match**: it records that, and a person decides whether to log a new
  request. Harvester never logs one itself.

When a person has decided, record it with `settleCapture` and a note. From then
on `checkCapture` leaves that call alone, and the report shows "Settled by a
person:" with the note. Nothing changes in Capture; make the change there
yourself, such as adding the platform to the request it now belongs to. To have
Harvester check the call again, run `settleCapture` with `reset`, which clears
what it found:

```sh
swamp model method run harvester settleCapture --input call=secrets-in-history --input note="Belongs to #12; added Payments there"
swamp model method run harvester settleCapture --input '{"call":"secrets-in-history","note":"#12 reopened","reset":true}'
```

The report shows what it found on each call, such as "In Capture as #9 …
Payments platform is one of its requesters" or "Not in Capture yet: a person
decides whether to log it."

It needs a Capture behavior in the same swamp repository (`capture=` names it,
`capture` by default) of a version with `find_similar`, and someone acting in it
who is a builder there (`as=`, or Capture's `defaultAs`). If Capture isn't there
or fails, the call records why; a call already added keeps its request, and the
report adds why the last check failed. In addition to the `find_similar` result,
requesters can change when read-only mode is off
([ADR 0008](docs/adr/0008-check-capture-before-a-new-request.md)).

## Reaching an owner

Open an issue on the extension's repository, or post in the Lab. Do not collect
profile emails.

## Limits

The harvest tracker remains a tracker for extensions someone deliberately
tracks, not a registry-wide harvesting programme. Calls need no extension, and
the report lists open calls nobody has answered yet. A call cannot be edited or
reopened: close it with a reason and post a new one. A recorded adoption cannot
be withdrawn, only retired with a reason. Another team's extension is tracked
read-only: Harvester never changes it, opens pull requests on it or contacts its
owners. `discoveryNotes` connects nominations to conferences, communities and
outreach; Harvester does not conduct those activities or automatically enrol
search results. Those discovery and ownership boundaries are implementation
limits, not rules from Skelton. No collective membership or publishing authority
is changed.

The registry keeps only a lifetime `pullCount`, so trends come from the weekly
readings and cannot be backfilled. Every swamp command needs an account.

## Existing records

New evidence fields default to empty on read; existing evidence, readings and
history are preserved. Old free-text decisions and core labels are not converted
into adoption. Old stage-6 records show "Review adoption": review and record the
inspection, agreement and offering evidence, then use `decide outcome=adopted`.
Records from before inspections and the two-step handshake have neither, so a
trial or adoption in progress needs `inspectionNotes` and each party's `agree`
before it can move on. Existing agreement text is kept as the terms; it is not
read as either party's agreement. Records made before teams were named have
neither team and report "Teams not named."; this version has no way to add teams
to them afterwards. Historical cycle numbers remain stored, but stage 6 no
longer increments them or resets evidence. No previously erased cycle evidence
can be reconstructed by this change.

A supply-side assessment stored before 2026.12.04.1 holds drafts in the old
Capture shape, and one stored before 2026.12.18.5 holds Beads task drafts with
the same four fields. The next `assessSupply` run writes GitHub issue drafts.

## Decisions

Significant design decisions are recorded as ADRs in the repository's
[`docs/adr/`](https://github.com/puddle-works/harvester/tree/main/docs/adr)
folder. They are not part of the published extension.

[capture]: https://github.com/puddle-works/puddleworks-capture
[slides]: https://speakerdeck.com/matthewskelton/platform-engineering-done-well-innovation-efficiency-market-advantage-matthew-skelton-producttank-auckland
[talk]: https://www.youtube.com/watch?v=BFCe-198Iig
