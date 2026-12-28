# 0011. Make weekly checks safe and resumable

## Status

Accepted, 28 December 2026 (Harvester issue 25).

## Context

The Desk needs a weekly Capture check that reports existing requests without
changing their requesters. Existing callers also use `checkCapture` to add a
requester, so changing its default would change their behavior.

Review reads can fail because of rate limits, timeouts, or other errors. A
report that omits these reads can look complete, and retrying in the same
alphabetical order can leave the same extensions unchecked again. The Desk also
needs a reproducible dependency lock for offline resolution.

## Decision

- `checkCapture` accepts `readOnly: true` to report matches without requester
  writes. The Desk selects it explicitly. The default retains existing behavior.
- An earlier confirmed or failed requester addition keeps its request and
  outcome. A read-only check cannot confirm that a failed addition succeeded.
- The supply resource and report count extensions with incomplete reads and mark
  coverage partial. The next assessment reads those extensions first; it clears
  them only when their reads complete or they leave the assessed collective. An
  unchecked review is not an adoption barrier.
- Ship `deno.json` and `deno.lock` with the extension so its dependencies use
  the recorded resolutions rather than whatever versions happen to be current.
- Keep explicit dependency specifiers in source, as the Swamp extension rules
  require. The Deno configuration excludes `no-import-prefix`, which otherwise
  objects to that existing convention when a configuration file is present.

## Consequences

- Read-only mode still writes Harvester's own call record. It does not change
  Capture or create an issue.
- Callers that omit `readOnly` can still add requesters; automation that must
  avoid that write must set it on every call.
- Old supply records need no migration. They gain the coverage summary when
  assessed again, and their existing unchecked list supplies retry priority.
- A full offline run still needs the locked dependency contents in its cache;
  the lockfile alone does not download them.
