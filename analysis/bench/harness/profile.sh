#!/usr/bin/env bash
# Capture the CLI and its worker processes. This sample is not a wall-time measurement.
set -euo pipefail
root=$PWD
export BENCH_HOME=$(cd "$(dirname "$0")" && pwd) BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project "$1"
out=$root/profiles/$NAME
mkdir -p "$out"/{main,workers}
cd "$PROJECT_DIR"
mapfile -t ids < <(node -p "require('$root/runs/$NAME.list.json').mutants.filter(m=>m.status==='Pending').slice(0,3).map(m=>m.id).join('\n')")
extra=()
for id in "${ids[@]}"; do extra+=(--mutant "$id"); done
export NODE_OPTIONS="--cpu-prof --cpu-prof-dir=$out"
node "$MOOTANT_BIN" run "${MUTATE[@]}" --all --json --verbose --no-cache --concurrency 3 "${extra[@]}" > "$out/run.json" 2> "$out/run.err" &
pid=$!
wait "$pid" || echo "error $NAME $pid"
unset NODE_OPTIONS
for profile in "$out"/CPU.*.cpuprofile; do
  if [[ $profile = *."$pid".0.* ]]; then mv "$profile" "$out/main/"; else mv "$profile" "$out/workers/"; fi
done
for role in main workers; do
  node "$BENCH_HOME/lib/cpuprofile-categories.mjs" "$out/$role" > "$out/$role.txt"
  head -1 "$out/$role.txt"
done
