#!/usr/bin/env bash
set -eu
profile=$1
case $profile in
  text) args=(list core);;
  json) args=(list core --json);;
  skipped) args=(list core --json --skipped);;
  git) args=(run core/git --config mootant.git.config.ts --no-cache --json --verbose --all --concurrency 3);;
  terminal) args=(run cli/terminal --config mootant.git.config.ts --no-cache --json --verbose --all --concurrency 3);;
  identity) args=(run core/identity --config mootant.git.config.ts --no-cache --json --verbose --all --concurrency 3);;
esac
for i in 1 2 3; do
  destination=../dog-runs/$profile.$i
  node ../bench/harness/lib/measure.ts "$destination" node bin/mootant.js "${args[@]}"
  mv "$destination.partial" "$destination.time"
done
