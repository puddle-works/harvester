# 0007. Keep the published version's review until a newer version is published

## Status

Accepted, 4 December 2026 (Mark's decision HRK, option a).

## Context

Each release of Harvester is reviewed, and the review report is committed in
`swamp-extension-review/`, in a file named after the content hash it reviewed.
Until now every release pull request replaced the one report there with its
own.

Merging a release and publishing it are separate steps, and Mark does the
publishing. Between the two, the registry still serves the older version, but
the repository no longer holds that version's review.

Harvester's supply-side assessment (ADR 0002) reads the registry's published
version and the review files on the repository's default branch. On 4 December
2026 the registry had 2026.11.13.1 and the repository's only review covered
2026.12.02.1. So Harvester reported its own published version as unreviewed
and drafted a task against itself. The review of 2026.11.13.1 had existed; it
was deleted on 1 December by the next release's commit (`28abf48`).

## Decision

- A release adds the new version's review and keeps the published version's
  review beside it.
- A review may be deleted only when it covers neither the version the registry
  has published nor the version being released. In practice that is after the
  newer version is published, or when the review is of a version that was
  merged but never published.
- A new check, `make review-check`, enforces this. It reads the manifest, asks
  the registry which version is published, and reads the review files with the
  same code Harvester's assessment uses. It fails when no valid review of the
  published version is in the folder. It also lists the reviews that may now
  be deleted. It deletes nothing itself.
- The check is part of publishing. `make publish` and its dry run run it after
  the tests, and so does the publish job in CI, on every pull request and on
  main. A pull request that removes the published version's review fails CI.
- When the registry can't be read, the check fails. Not knowing what is
  published is not a pass.
- The review of 2026.11.13.1 is restored from git history, unchanged, as it was
  before `28abf48`.
- The check lives in `tools/`, outside the published extension. Its tests run
  with the others in `make test`.

## Consequences

- Between a merge and the next publish the folder holds two reviews: the
  published version's and the new one's. swamp's publish dry run accepts that;
  it looks only for the report named after the current content hash.
- Harvester finds a review of its own published version again once this
  reaches the default branch, which is where it reads review files from.
- Old reviews are removed by hand, in the first release after a publish.
  `make review-check` names the files that may go.
- The check needs `swamp` installed and signed in, so in CI it runs in the
  publish job, not the test job. It makes one registry read.
- If a published version's review was never committed and can't be recovered,
  the check can't pass until a newer version is published. That one release
  then has to be published with the check left out
  (`make publish PUBLISH_TESTS="make test"`), which is a deliberate and visible
  step.
- Only the registry's latest version counts. Beta and release-candidate
  versions are not considered.
- Adding or removing a review file does not change the extension's content
  hash, so it never forces a new review.
- This changes Harvester's repository only. Other puddles release the same way
  and are not changed here.
