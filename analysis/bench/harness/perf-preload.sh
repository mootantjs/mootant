#!/usr/bin/env bash
# One run from a disposable worktree with PERF-22 applied and built.
set -euo pipefail
root=$PWD
bench=$(cd "${1:?pass the prepared benchmark root}" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
export BENCH_HOME="$bench/harness" BENCH_PROJECTS="$bench/projects"
. "$BENCH_HOME/lib/env.sh"
for name in sprintf fast-json-stringify; do
  bench_project "$name"
  dest="$root/perf-$name"
  test ! -e "$dest"
  mkdir -p "$dest"
  cp -a --reflink=auto "$PROJECT_DIR" "$dest/project"
  cd "$dest/project"
  preload=node_modules/mootant/dist/adapters/$RUNNER/preload
  cp -a "$preload" "$dest/base"
  test ! -e "$preload/hooks.js"
  extra=()
  if [[ $name = fast-json-stringify ]]; then
    extra+=(--no-cache)
    mapfile -t ids < <(node -p "require('$bench/runs/$name.list.json').mutants.filter(m=>m.status==='Pending').slice(0,3).map(m=>m.id).join('\n')")
    for id in "${ids[@]}"; do extra+=(--mutant "$id"); done
  fi
  echo "$name start $(date -u +%FT%TZ)"
  for round in 1 2 3 4; do
    order=(base bundle)
    if [[ "$round" = 2 || "$round" = 3 ]]; then order=(bundle base); fi
    for variant in "${order[@]}"; do
      trial="$dest/$variant-$round"
      if [[ $variant = base ]]; then
        mv "$preload" "$trial.prior-entry"
        cp -a "$dest/base" "$preload"
      else
        cp "$root/bundled/$RUNNER/"* "$preload/"
      fi
      if test -d node_modules/.cache; then
        mv node_modules/.cache "$trial.prior"
      fi
      mkdir "$trial.tmp"
      export TMPDIR="$trial.tmp"
      node "$BENCH_HOME/lib/measure.ts" "$trial" node "$MOOTANT_BIN" run "${MUTATE[@]}" --concurrency 3 --json --all --verbose "${extra[@]}"
      mv "$trial.partial" "$trial.time"
      mv "$trial.out" "$trial.json"
    done
  done
  echo "$name end $(date -u +%FT%TZ)"
  for file in "$dest"/{base,bundle}-?.json; do
    node "$here/../../tools/compare-verdicts.mjs" "$dest/base-1.json" "$file" --strict --json > "${file%.json}.strict" || test "$?" = 1
  done
done
