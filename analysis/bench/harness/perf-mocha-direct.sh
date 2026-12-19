#!/usr/bin/env bash
set -euo pipefail
out=$PWD/mocha-fast
mkdir -p "$out"
root=$PWD
# The original setup copied these files from the prepared base revision.
# Keep source, tests and dependency revisions fixed. All outputs stay here.
for variant in plain direct; do
  target="$root/mocha-$variant/fixture"
  test ! -e "$target"
  mkdir "$target"
  cp -a --reflink=auto "$root/bench/projects/sprintf/"{src,test,node_modules,package.json,package-lock.json} "$target/"
done
here=$(cd "$(dirname "$0")" && pwd)
for variant in plain direct;do
  (
    cd mocha-$variant/fixture
    if [[ $variant = direct ]];then (cd ..; node_modules/.bin/vite build > "$out/build.log" 2>&1);fi
    id=$(node -p "require('$root/bench/runs/sprintf.list.json').mutants[0].id")
    node ../bin/mootant.js run src/sprintf.js --concurrency 3 --json --all --verbose --mutant "$id" --no-cache > "$out/$variant-smoke.json" 2> "$out/$variant-smoke.err"
  )
done
measure="$here/lib/measure.ts"
compare="$here/../../tools/compare-verdicts.mjs"
export CI=1 NO_COLOR=1 FORCE_COLOR=0
for i in 1 2 3; do
  order=(direct joint parallel plain)
  if (( i == 2 ));then order=(parallel plain joint direct);fi
  if (( i == 3 ));then order=(plain joint direct parallel);fi
  for profile in "${order[@]}"; do
    (
      variant=plain
      args=()
      case "$profile" in
        direct) variant=direct;;
        joint) variant=direct; args+=(--parallel-units);;
        parallel) args+=(--parallel-units);;
      esac
      cd mocha-$variant/fixture
      dest="$out/$profile-$i"
      if [[ -s $dest.partial ]];then exit 2;fi
      if [[ -d node_modules/.cache ]]; then mv node_modules/.cache "$(mktemp -d "$out/old-XXXXXX")/prior";fi
      node "$measure" "$dest" node ../bin/mootant.js run src/sprintf.js --concurrency 3 --json --all --verbose "${args[@]}"
      node "$compare" "$root/bench/runs/sprintf.m-cold.1.json" "$dest.out" --strict > "$dest.strict" || echo "different $dest"
    )
  done
done
