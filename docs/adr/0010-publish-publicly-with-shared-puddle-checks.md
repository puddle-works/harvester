# 0010. Publish publicly under MIT, through the shared puddle-tooling checks

## Status

Accepted. Public and MIT since `c0360da`; repository linked in `9d0784d`
(2026-11-06); puddle-tooling pinned to v0.2.3 in `416e269` (2026-11-10).

## Context

`c0360da` set `visibility: public` in the manifest and CI and declared
`license: MIT` to match `LICENSE`. `9d0784d` added `repository:` "so the
registry can verify it". `416e269` pinned puddle-tooling v0.2.3, whose publish
dry run "fails unless every client quality factor is earned"; `79a08b2` split
the README's commands into two fenced blocks for the same check. `CLAUDE.md`
says never to push with `--yes`, that `VISIBILITY` must equal the manifest,
and that review reports are committed with the version they review.

Why harvester is public rather than private (Mark, 2026-11-29): harvester is a
proof of concept based on someone else's work, Matthew Skelton's harvesting
diagram. Dredge, by contrast, is a product, so it is published privately.

## Decision

- The extension is public, MIT-licensed, and links
  `https://github.com/puddle-works/harvester`.
- CI runs the tests and the shared contracts, guardrails and publish dry-run
  workflows from puddle-tooling v0.2.3, with `dry-run: true`.
- Each release's adversarial review report is committed in
  `swamp-extension-review/`, and each version bump has an upgrade entry that
  keeps the arguments.

## Consequences

- Anyone can pull it. Changing visibility or licence later affects existing
  users.
- The README ships with the extension (`additionalFiles`) and must keep
  passing the quality checks, including the test that it pulls the extension
  before creating the model (`d180217`).
- Changes to shipped files change the content hash, so a release needs a
  fresh review report.
- `4d25216` says release 2026.11.13.1 was "not published"; whether it has
  been published since is not recorded.
