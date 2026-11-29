# harvester

> **Which branch this describes.** This README describes `main` at commit
> `810a719` (extension version `2026.11.13.1`). The plain-language guide comes
> first; the full reference that ships with the extension follows under
> [Reference](#reference). Design decisions are in [docs/adr/](docs/adr/).

## In plain words

Harvester is a record-keeper for Swamp extensions that might deserve to become
shared, supported tools. It's a proof of concept built on someone else's work,
which is why it's published publicly.

The idea comes from Matthew Skelton's "harvesting" diagram (Team Topologies).
A team builds something useful for itself. Other teams notice it. A platform
team agrees to look after it and offer it to everyone. Skelton's diagram shows
that journey as a loop of stages, from "someone asks for a capability" through
"a platform agrees to steward it" to "it's shared and people choose to use it".

Harvester lets you put your own extensions on that loop and keep the evidence
for each step: who found it, what it saves, who showed interest, what the
platform and the original team agreed, and whether it was adopted, deferred or
declined. Once a week it also notes how many times each extension has been
pulled from the registry, and writes a report showing where everything stands.

What it does **not** do: it never decides anything, never moves ownership,
never publishes, deprecates or contacts anyone, and never forces a team to use
anything. A person makes every move; Harvester only checks that the records
exist and reports on them.

**Current state (from the portfolio registry):** the weekly reading is working
and 6 extensions are tracked. The registry hasn't recorded an intended outcome
for the project yet.

## How to use it, step by step

You need `swamp` installed and signed in. You can only track extensions in the
Swamp collectives you belong to.

1. **Install it once.** Pull the extension, then create its model (called
   `harvester`). The pull must come first, or the create step fails.
2. **Start tracking an extension** with `track`, for example
   `--input extension=@acme/tool --input stage=0`. Tracking starts at stage 0
   or 1 (1 if you don't say).
3. **Record evidence as it happens** with `record`: discovery notes, what it
   improved, interest from others, the steward, the agreements. The table under
   [Stages](#stages) says what each stage needs.
4. **Move it on** with `advance`, one stage at a time, when a stage's evidence
   is in place. Harvester refuses if something is missing and lists what.
5. **Record a decision** with `decide`: `deferred` or `declined` (with a
   reason) at any point before adoption, `active` to resume, or `adopted` once
   both sides have agreed and the shared offering exists. Adoption can't be
   withdrawn.
6. **Run the weekly workflow**, `swamp workflow run @puddleworks/harvester-weekly`.
   It takes this week's pull counts and writes two reports: a markdown file
   and an HTML page that redraws Skelton's loop with your extensions on it.
   Running it twice on the same day is safe.
7. **Stop tracking** with `untrack`. Older stored versions keep the history.

Platforms can also post a **call for capabilities** (`call`) before any
extension exists; an extension then `answer`s it. Close a call with
`closeCall`; a closed call can't be reopened.

The exact commands are under [Use](#use). To see the HTML report without
touching real data, run the preview under
[Preview with synthetic data](#preview-with-synthetic-data).

### For maintainers

- `make test` runs the tests. CI also runs the shared puddle-tooling contract,
  guardrail and publish dry-run checks, pinned to v0.2.3.
- `make publish VISIBILITY=public DRY_RUN=1` is the publish dry run. Never
  push with `--yes`.
- The extension is published publicly under the MIT licence. Each release's
  review report is committed in `swamp-extension-review/`. This README ships
  with the extension, so editing it changes the content that review covers.

## Reference

A swamp extension implementing the activities in Matthew Skelton's harvesting
diagram (Team Topologies, Conflux 2024). It records evidence of useful work,
buyer interest, negotiation and collaboration, with explicit decisions to defer,
decline or adopt. A person decides every move: Harvester never deprecates,
transfers, publishes, contacts anyone or requires teams to use an offering.

The source is the harvesting diagram on printed page 69 of the
[ProductTank Auckland slides][slides]. The [talk][talk] describes negotiation
and "shaking hands" at 54:22, the platform's choice to adopt at 56:03, consumers'
independent choice to use it at 56:36, and active knowledge diffusion at 1:00:55.
The evidence fields below are this implementation's way of recording those
activities, not a checklist prescribed by Skelton.

### Stages

| Stage | Name | Evidence |
| --- | --- | --- |
| 0 | Call for capabilities | A platform posts a call with `call`, before any extension exists. A tracked extension moves on once it `answer`s an open call, or links an outside request in `requestRef`. |
| 1 | Candidate | `discoveryNotes`: source team, how it was found, follow-up owner/action. `flowEvidence`: a demonstrated improvement to flow or reduced effort. |
| 2 | Value proposition | `valueStatement`: wider value, beneficiaries, incentives to share, stewardship costs and how to assess benefit. |
| 3 | Showcase | A `showcase` record and `interest` from prospective consumers or platforms, with their feedback. A steward need not be agreed yet. |
| 4 | Negotiate stewardship | Named `platform` and `steward`, `negotiationNotes`, and `collaborationAgreement` recording both parties' agreement to scope and care responsibilities during a trial. |
| 5 | Collaboration and possible adoption | `collaborationNotes` covering trial feedback and the originating team's needs. Adoption additionally requires `adoptionAgreement` from both parties, agreed stewardship, `credit`, and `offeringRef` linking a usable offering, documentation and support. |
| 6 | Re-commoned (local interpretation) | An explicit adoption decision has been recorded. Use `reuseNotes` to review voluntary uptake, feedback and outcomes, including no uptake. |

The diagram does not define node 6. This implementation uses it to record an
agreed adoption and shared offering; it does not claim that Skelton defined
"re-commoned" as stage 6. The innovation cycle leads to new calls and candidates,
not to erasing an adopted capability's agreement, attribution and history.

These are evidence records, not electronic signatures. Harvester checks that
the records exist; a person must verify their content and both parties' consent.

### Decisions and optional use

Stage describes the activity; `outcome` is `active`, `deferred`, `declined` or
`adopted`. Use `decide` with a reason to defer or decline at any pre-adoption
stage. These are legitimate outcomes, not missing evidence. The current owner
retains care. Resume with `outcome=active` and a reason; earlier evidence and the
decision history remain available.

Use `decide` with `outcome=adopted` at stage 5 once the agreement and offering
evidence are present. It records stage 6. Neither `record decision=...` nor a
registry label constitutes an adoption decision. `advance` handles activities
0–5 only; it cannot adopt or reset stage 6.

Platform adoption does not mandate consumer uptake. Record consumer experience
separately in `reuseNotes`; a download count does not establish voluntary use or
value. A narrow mandatory-use exception, such as security, needs its own
justification and usability review. Adoption may mean supporting an integration
while upstream maintenance stays with the source team; spell this out in the
agreement. No automatic ownership transfer occurs.

### Core

`harvest-core` is optional published classification, not a harvesting gate.
Harvester flags the label if no explicit adoption is recorded. No new label or
collective is needed to nominate, defer, decline or adopt a capability. The
`platform` field identifies which platform is adopting it; core is not
necessarily organization-wide.

Licence, repository verification and a quality score of 80 are retained as local
readiness guidance, separate from Skelton's stages. Missing checks are reported
for human review, not used as proof of value or automatic harvesting blockers.
Review legal and operational readiness before a trial or adoption. Pull readings
remain supporting context; growth is never required to move on.

### Use

Only extensions in your own collectives can be tracked (checked against
`swamp auth whoami`). Only the username and collectives are read from your
account; no email or name is stored. A collective token works too: it has no
username, so its own collective is used.

Harvester reads the registry by running `swamp auth whoami` and
`swamp extension info` as subprocesses, so `swamp` must be on your `PATH`.
`report` also runs `swamp extension search --collective <own-collective>`:
one listing per collective, with pages of 100 when needed, not an info request
per untracked extension. Those are the only commands it runs. Tracked extension
names must match `@collective/name` before they are passed to one.

Pull the extension and create its model once:

```sh
swamp extension pull @puddleworks/harvester
swamp model create @puddleworks/harvester harvester
```

Then track extensions, record evidence and move them on:

```sh
swamp model method run harvester call --input id=fast-onboarding --input need="Onboard a new team in a day" --input platform="Developer platform"
swamp model method run harvester track --input extension=@acme/tool --input stage=0
swamp model method run harvester answer --input extension=@acme/tool --input call=fast-onboarding
swamp model method run harvester record --input extension=@acme/tool --input steward=platform-team
swamp model method run harvester advance --input extension=@acme/tool --input to=2 --input note="why"
swamp model method run harvester decide --input extension=@acme/tool --input outcome=deferred --input note="No support capacity yet"
swamp model method run harvester decide --input extension=@acme/tool --input outcome=active --input note="Capacity now available"
swamp model method run harvester decide --input extension=@acme/tool --input outcome=adopted --input note="Both teams approved the supported offering"
swamp model method run harvester closeCall --input id=fast-onboarding --input note="Met by @acme/tool"
swamp model method run harvester untrack --input extension=@acme/tool   # older stored versions keep its history
swamp workflow run @puddleworks/harvester-weekly   # weekly: refresh, then report
```

The commands illustrate separate actions, not a complete walkthrough: record
the table's evidence before advancing or adopting. The steward has no default;
it must be agreed before leaving stage 4.

`report` writes two files: markdown (`report`, instance `weekly`) and HTML
(`reportHtml`, instance `weekly-html`). The distinct names avoid a data-instance
collision in current Swamp; consumers of the old HTML instance `weekly` should
switch to `weekly-html`.

The HTML report redraws Skelton's diagram: his legend on the left, and the
loop from 0 at the bottom left, up to 1 and 2, down through 3 to 5 on the right,
and back along the bottom through 6 to 0. Each stage lists its tracked extensions
by name, with a coloured edge and a status word. Open calls sit at stage 0.
Deferred and declined extensions remain at their stage with explicit labels;
stage 6 is labelled as the local interpretation. A stage with more than five
names folds the rest into "+N more". The team and platform bands are the
diagram's context only; Harvester does not record which team or platform an
extension belongs to. Select a name to jump to its evidence or decision notes.
Screens narrower than 1280 px use a vertical stage list with the legend text
under each stage.

All other extensions in your own collectives appear under **Not yet tracked**,
outside the wave, without an inferred stage. No registry result is automatically
tracked. Totals include the union of registry listings and tracked records,
including tracked extensions no longer listed. Membership is checked on each
report; tracked records outside current collectives are omitted, not deleted.
If a listing fails, the report shows scoped tracked records with an explicit
unknown inventory count. If identity cannot be verified, reporting fails without
writing new reports. Calls are local records, not a collective registry search.

Ready means the evidence supports the next activity or decision, not an obligation
to adopt. Registry pull counts remain supporting context only.

A second `refresh` on the same UTC day adds no reading, so a rerun is safe.

#### Preview with synthetic data

`examples/preview.ts` serves the real HTML renderer with 19 fictional extensions
across two fictional collectives. It never reads the registry or writes tracking
data. Its scenario links cover every stage and outcome, four tracked extensions,
no tracked extensions, inventory failure and a crowded stage.

```sh
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
"$DENO" run --allow-env=PORT --allow-net examples/preview.ts
```

The server listens on port 8000 by default; set `PORT` to change it.

### Reaching an owner

Open an issue on the extension's repository, or post in the Lab. Do not collect
profile emails.

### Limits

This remains a tracker for nominated extensions in your own collectives, not a
registry-wide harvesting programme. Calls need no extension, and the report
lists open calls nobody has answered yet. A call cannot be edited or reopened:
close it with a reason and post a new one. A recorded adoption cannot be
withdrawn. Leads in other collectives are not tracked; record them in a call or
in the Lab.
`discoveryNotes` connects nominations to conferences, communities and outreach;
Harvester does not conduct those activities or automatically enrol search results.
Those discovery and ownership boundaries are implementation limits, not rules
from Skelton. No collective membership or publishing authority is changed.

The registry keeps only a lifetime `pullCount`, so trends come from the weekly
readings and cannot be backfilled. Every swamp command needs an account.

### Existing records

New evidence fields default to empty on read; existing evidence, readings and
history are preserved. Old free-text decisions and core labels are not converted
into adoption. Old stage-6 records show "Review adoption": review and record the
agreement and offering evidence, then use `decide outcome=adopted`. Historical
cycle numbers remain stored, but stage 6 no longer increments them or resets
evidence. No previously erased cycle evidence can be reconstructed by this change.

[slides]: https://speakerdeck.com/matthewskelton/platform-engineering-done-well-innovation-efficiency-market-advantage-matthew-skelton-producttank-auckland
[talk]: https://www.youtube.com/watch?v=BFCe-198Iig
