#!/usr/bin/env bash
# Run one cell in a disposable bench checkout.
set -euo pipefail
root=$(pwd)
export BENCH_HOME=$(cd "$(dirname "$0")" && pwd) BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project "$1"
point=$2
out=$root/runs/$NAME
cd "$PROJECT_DIR"
test "$(git branch --show-current)" = bench/base
git diff --quiet
extra=()
cli=(node "$MOOTANT_BIN")
node "$MOOTANT_BIN" list "${MUTATE[@]}" --json --skipped --verbose > "$out.list-all.json"
if [[ ! -s "$out.list-skipped.json" ]]; then node "$MOOTANT_BIN" list "${MUTATE[@]}" --json --skipped > "$out.list-skipped.json"; fi
snapshot=$out.snapshot
cache=node_modules/.cache/mootant
case "$point" in
  m-warm|m-edit-inc) test -d "$snapshot";;
  m-one) extra+=(--no-cache --mutant "$(node -p "require('$out.list.json').mutants[0].id")");;
  m-fast) extra+=(--fast);;
  m-since) extra+=(--since bench/base);;
  m-parallel) extra+=(--parallel-units);;
  m-cold|s-cold|test|list) ;;
  *) exit 2 ;;
esac
if [[ $point = m-since ]]; then
  if git show-ref --verify --quiet refs/heads/bench/since; then
    git switch -q bench/since
  else
    git switch -qc bench/since
    git apply --index "$PROJECT_CONF/edit.patch"
    git -c user.name=bench -c user.email=bench@localhost commit -qm 'bench: select a committed change'
  fi
  trap 'git switch -q bench/base' EXIT
  git apply -R --check "$PROJECT_CONF/edit.patch"
elif [[ $point = m-edit-inc ]]; then
  git apply "$PROJECT_CONF/edit.patch"
  trap 'git apply -R "$PROJECT_CONF/edit.patch"' EXIT
  extra+=(--incremental)
fi
cmd=("${cli[@]}" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose "${extra[@]}")
case "$point" in
  s-cold) cmd=(node node_modules/@stryker-mutator/core/bin/stryker.js run stryker.bench.json);;
  test) cmd=("${TEST_CMD[@]}");;
  list) cmd=("${cli[@]}" list "${MUTATE[@]}" --json);;
esac
for i in 1 2 3; do
  dest=$out.$point.$i
  if [[ -s $dest.time ]]; then continue; fi
  for dir in "$cache" node_modules/.vite node_modules/.vitest reports/bench; do
    if [[ -d $dir ]]; then mv "$dir" "$(mktemp -d "$root/runs/old-XXXXXX")/prior"; fi
  done
  if [[ $point = m-warm || $point = m-edit-inc ]]; then
    mkdir -p node_modules/.cache
    cp -a "$snapshot" "$cache"
  fi
  node "$BENCH_HOME/lib/measure.ts" "$dest" "${cmd[@]}"
  if [[ $point = s-cold ]]; then cp reports/bench/mutation.json "$dest.json"
  elif [[ $point != test ]]; then mv "$dest.out" "$dest.json"; fi
  if [[ $point = m-cold && -d $cache && ! -d $dest.cache ]]; then cp -a "$cache" "$dest.cache"; fi
  if [[ $point = m-cold && $i = 1 && -d $cache && ! -d $snapshot ]]; then cp -a "$cache" "$snapshot"; fi
  mv "$dest.partial" "$dest.time"
done
