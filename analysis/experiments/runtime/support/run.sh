#!/usr/bin/env bash
# Adapted from analysis/2026-11 analysis/tools/cli/node-matrix.sh.
# Call in a fresh built worktree. Smoke cases exercise math only (no busy loop).
set -eu
root=$PWD
out=$(mktemp -d "$root/matrix-XXXXXX")
echo "Raw reports in $out" >&2
function review_compat {
  local label=$1 runner=$2 dir=$3 exe=$4
  shift 4
  local version exit file
  version=$("$exe" --version)
  file="$out/$label-$version.json"
  exit=0
  (
    cd "$dir"
    PATH="$(dirname "$exe"):$PATH" timeout 90 "$exe" "$root/bin/mootant.js" run "$@" --concurrency 1 --json --verbose --all --no-cache
  ) > "$file" 2> "$file.err" || exit=$?
  node support/inspect.mjs "$label" "$version" "$exit" "$file"
}
if [ "$1" = components ]; then
  for project in vue svelte projects;do
    dir="$out/$project"
    cp -r "test/fixtures/equivalence/$project" "$dir"
    cp test/fixtures/smoke/vitest/package.json "$dir"
    case "$project" in
      vue) paths=(src/toggle.vue) ;;
      svelte) paths=(src/greeting.svelte) ;;
      projects) paths=(packages/a/src packages/b/src shared/src rooted/src plugged/src) ;;
    esac
    review_compat "$project" vitest "$dir" "$(command -v node)" "${paths[@]}"
  done
  exit
fi
for major in "$@"; do
  if [ "$major" = local ];then
    exe=$(command -v node)
  else
    exe="$root/support/bin/node_modules/node$major/bin/node"
  fi
  for project in node-test jest mocha vitest;do
    if [ "$major" = 20 ] && [ "$project" = vitest ]; then continue; fi
    review_compat "$project" "$project" "$root/test/fixtures/smoke/$project" "$exe" src/math.js
  done
done
