#!/usr/bin/env bash
# Use the matching project clone prepared by stryker-incremental.sh.
set -euo pipefail
bench=$(realpath "${1:?prepared benchmark}")
root=$PWD
export BENCH_HOME=$(cd "$(dirname "$0")" && pwd) BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project "${2:?project name}"
[[ $NAME == ms || $NAME == sprintf ]]
out=$root/runs
cd "$PROJECT_DIR"
git diff --quiet
git apply --check "$PROJECT_CONF/edit.patch"
sha256sum --check "$out/checksums"
if [[ ! -s "$out/m-fresh.json" ]]; then
  for dir in node_modules/.cache/mootant node_modules/.vite node_modules/.vitest reports/bench; do
    if [[ -d "$dir" ]]; then
      mv "$dir" "$(mktemp -d "$out/prior-XXXXXX")/previous"
    fi
  done
  git apply "$PROJECT_CONF/edit.patch"
  trap 'git apply -R "$PROJECT_CONF/edit.patch"' EXIT
  node "$BENCH_HOME/lib/measure.ts" "$out/m-fresh" node "$MOOTANT_BIN" run "${MUTATE[@]}" \
    --concurrency 3 --json --all --verbose --no-cache
  mv "$out/m-fresh.partial" "$out/m-fresh.time"
  mv "$out/m-fresh.out" "$out/m-fresh.json"
fi
for point in m-warm m-edit-inc; do
  reference=$out/m-fresh.json
  if [[ $point == m-warm ]]; then reference=$bench/runs/$NAME.m-cold.1.json; fi
  for i in 1 2 3; do
    code=0
    node "$BENCH_HOME/../../tools/compare-verdicts.mjs" "$reference" \
      "$bench/runs/$NAME.$point.$i.json" --strict --json > "$out/$point.$i.strict.json" || code=$?
    echo "$NAME $point.$i compare=$code"
    [[ $code -le 1 ]]
  done
done
