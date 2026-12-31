#!/bin/sh
# The definition-of-done scenario through the real swamp CLI, in a throwaway
# swamp repository, with this checkout as Harvester's source. Only the
# registry is recorded (registry/before and registry/after), so every run
# gives the same answer. Exits non-zero if any step doesn't.
#
#   sh examples/scenario/run.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
HARVESTER_REAL_SWAMP=$(command -v swamp) || { echo "swamp is not on PATH" >&2; exit 1; }
export HARVESTER_REAL_SWAMP
export PATH="$here/bin:$PATH"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
q() { "$HARVESTER_REAL_SWAMP" "$@" >/dev/null; }
fail() { echo "FAILED: $*" >&2; exit 1; }
reconciliation() {
  "$HARVESTER_REAL_SWAMP" data get harvester current --json |
    jq -c "$1"
}
need=renew-our-tls-certificates-before-they-expire

q repo init . --tool none --no-vault --json
q extension source add "$repo" --json
q model create @puddleworks/harvester harvester --json
# A local source loads the model; the workflow is the repository's own copy.
mkdir -p workflows
cp "$repo/workflows/workflow-reconcile.yaml" workflows/

echo "1. A need is captured."
q model method run harvester need --json \
  --input 'statement=Renew our TLS certificates before they expire' \
  --input 'criteria=tls certificate|cert, renew|rotate, expire|expiry' \
  --input 'by=Payments team'

echo "2. Harvester searches the registry and assesses what it finds."
export HARVESTER_SCENARIO_REGISTRY="$here/registry/before"
q workflow run @puddleworks/harvester-reconcile --json

echo "3. No sufficient match:"
first=$(reconciliation ".content.needs[] | select(.id == \"$need\") | [.action, .coverage]")
echo "   $first"
[ "$first" = '["build",0.33]' ] || fail "expected build at 33%, got $first"

echo "4. The need stays tracked as open."
open=$(reconciliation ".content.needs[] | select(.id == \"$need\") | .status")
[ "$open" = '"open"' ] || fail "expected open, got $open"

echo "5. A new extension, @acme/cert-rotator, is published."
export HARVESTER_SCENARIO_REGISTRY="$here/registry/after"

echo "6. Harvester discovers it (force stands in for a day passing)."
q workflow run @puddleworks/harvester-reconcile --json --input force=true
seen=$(reconciliation '[.content.events[] | select(.change == "new") | .capability]')
echo "   new: $seen"
[ "$seen" = '["@acme/cert-rotator"]' ] || fail "expected the new extension, got $seen"

echo "7. The need is reassessed:"
newly=$(reconciliation '.content.newlySatisfiable')
echo "   newly satisfiable: $newly"
[ "$newly" = "[\"$need\"]" ] || fail "expected $need to become satisfiable"

echo "8. Recommendation:"
rec=$(reconciliation ".content.needs[] | select(.id == \"$need\") | [.action, .capabilities, .reason]")
echo "   $rec"
case "$rec" in '["reuse",["@acme/cert-rotator"],'*) ;; *) fail "expected reuse of @acme/cert-rotator";; esac

echo
"$HARVESTER_REAL_SWAMP" data get harvester demand-md --json | jq -r '.content // empty' | sed -n '1,/^## Needs/p'
echo "Scenario passed."
