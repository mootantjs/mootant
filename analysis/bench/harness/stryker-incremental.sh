#!/usr/bin/env bash
# Run from a fresh experiment worktree at the Mootant baseline.
# Input 1: absolute path to the prepared benchmark (projects/ and runs/).
# Input 2: ms or sprintf. The input is only read.
set -euo pipefail
bench=$(realpath "${1:?prepared benchmark}")
root=$PWD
export BENCH_HOME=$(cd "$(dirname "$0")" && pwd) BENCH_PROJECTS=$root/projects
. "$BENCH_HOME/lib/env.sh"
bench_project "${2:?project name}"
[[ $NAME == ms || $NAME == sprintf ]]
out=$root/runs
src=$bench/projects/$NAME
if [[ -f "$out/fresh.json" && -f "$out/fresh.time" ]]; then
  echo "Already complete, see $out"
  exit 0
fi
test ! -e "$PROJECT_DIR"
mkdir -p "$root/projects" "$out"
git clone --no-hardlinks --quiet --single-branch --branch bench/base "$src" "$PROJECT_DIR"
cd "$PROJECT_DIR"
# Installed packages are read-only. Keep the per-project cache directories private.
if [[ ${BENCH_HARDLINK:-0} == 1 ]]; then
  cp -al "$src/node_modules" .
else
  cp -a "$src/node_modules" .
fi
git diff --quiet
git apply --check "$PROJECT_CONF/edit.patch"
git rev-parse HEAD > "$out/commit"
sha256sum package.json package-lock.json stryker.bench.json > "$out/checksums"
node --version > "$out/node"
for i in 1 2 3; do
  cp "$bench/runs/$NAME.s-cold.$i.json" "$out/cold.$i.json"
  cp "$bench/runs/$NAME.s-cold.$i.time" "$out/cold.$i.time"
done

increment=reports/bench/incremental.json
command=(node node_modules/@stryker-mutator/core/bin/stryker.js run stryker.bench.json)
function measure_point() {
  local point=$1
  local result=$out/$point
  local args=(--incremental --incrementalFile "$increment")
  for dir in node_modules/.cache/mootant node_modules/.vite node_modules/.vitest reports/bench; do
    if [[ -d "$dir" ]]; then
      mv "$dir" "$(mktemp -d "$out/prior-XXXXXX")/previous"
    fi
  done
  case $point in
    seed) ;;
    fresh) args=();;
    warm.*|edit.*)
      mkdir -p reports/bench
      cp "$out/seed.incremental.json" "$increment";;
    *) exit 2;;
  esac
  node "$BENCH_HOME/lib/measure.ts" "$result" "${command[@]}" "${args[@]}"
  mv "$result.partial" "$result.time"
  cp reports/bench/mutation.json "$result.json"
  if [[ $point != fresh ]]; then cp "$increment" "$result.incremental.json"; fi
  if [[ $point == warm.* || $point == edit.* ]]; then
    grep -q 'using incremental report' "$result.out"
    grep -q 'Incremental report:' "$result.out"
  fi
}

date -u
measure_point seed
for i in 1 2 3; do
  measure_point "warm.$i"
done
git apply "$PROJECT_CONF/edit.patch"
trap 'git apply -R "$PROJECT_CONF/edit.patch"' EXIT
for i in 1 2 3; do
  measure_point "edit.$i"
done
measure_point fresh
date -u
