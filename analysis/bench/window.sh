#!/bin/bash
set -eu
touch ../TIMING
trap 'unlink ../TIMING' EXIT
for spec in "$@"; do
  project=${spec%:*}
  point=${spec#*:}
  [[ -s "runs/$project.list.json" ]] || continue
  echo "$(date -u) $spec"
  flock ../heavy.lock bash harness/point.sh "$project" "$point" || echo "Failed $spec"
done
