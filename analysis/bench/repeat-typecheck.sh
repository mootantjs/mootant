#!/usr/bin/env bash
set -euo pipefail
cd ts-speed
pnpm build
pnpm exec vitest run test/core/typecheck/create-type-checker.test.ts
cd ../base
for i in 1 2 3 4 5; do
  order=(base ts-speed)
  if (( i % 2 == 0 ));then order=(ts-speed base);fi
  for p in "${order[@]}";do
    sed "s@from '../dist/@from '../../$p/dist/@" ../ts-speed/review/time.mjs > ../ts-speed/review/time-current.mjs
    node ../ts-speed/review/time-current.mjs ../dog-runs/git.1.out "$p" "$i" |tee -a ../type-speed.jsonl
  done
done
