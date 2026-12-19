#!/usr/bin/env bash
# Run from a fresh experiment checkout. No network other than clone and npm ci.
set -euo pipefail
home=$(cd "$(dirname "$0")" && pwd)
out=$PWD/evaluation
mkdir "$out"
for p in classnames sprintf; do
  (
    cd "$out"
    if [[ $p = classnames ]]; then
      remote=JedWatson/classnames
      sha=abd6314010de053a09df5acc53e474ff65cea470
      files=(index.js bind.js dedupe.js)
    else
      remote=alexei/sprintf.js
      sha=3a0d8c26d291b5bd9f1974877ecc50739921d6f5
      files=(src/sprintf.js)
    fi
    git init -q "$p"
    cd "$p"
    git fetch -q --depth 1 "https://github.com/$remote.git" "$sha"
    git checkout -q FETCH_HEAD
    cp "$home/$p/"package*.json .
    npm ci --ignore-scripts --legacy-peer-deps --no-fund --no-audit
    git add -f package.json package-lock.json
    git -c user.email=eval@localhost -c user.name=eval commit -qm 'test: prepare evaluation'
    cp "$home"/{tasks.tsv,record.sh} ..
    if [[ ${1:-} = prepare ]]; then exit; fi
    cli=(node node_modules/mootant/bin/mootant.js run "${files[@]}" --no-fast --no-incremental --no-parallel-units --no-cache)
    while read -r project file id; do
      if [[ "$project" = "$p" ]]; then cli+=(--mutant "$id"); fi
    done < "$home/tasks.tsv"
    for variant in base plain plain2 skill skill2 revised revised2; do
      patch="$home/../../experiments/skill/$variant-$p.diff"
      if [[ $variant != base ]]; then git apply "$patch"; fi
      git diff --name-only | grep -vE '^tests?/' && exit 2
      npm test > "../$variant-$p.test"
      "${cli[@]}" --json --all --verbose > "../$variant-$p.json"
      node "$home/verify.ts" "../$variant-$p.json" "$variant"
      if [[ $variant != base ]]; then git apply -R "$patch"; fi
    done
    if [[ $p = classnames ]]; then
      for format in '--json' '--json --all' '--json --all --verbose' '--format agent' '--format agent --all'; do
        read -ra flags <<< "$format"
        node node_modules/mootant/bin/mootant.js run "${files[@]}" --no-cache "${flags[@]}" > "../full-${format// /_}.txt"
      done
    fi
  )
done
