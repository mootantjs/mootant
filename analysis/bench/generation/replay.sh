#!/usr/bin/env bash
# Full Linux replay, in a disposable clone of the review branch.
# All builds and data stay under the new directory printed below.
set -euo pipefail
lab=$(mktemp -d)
echo "$lab"
analysis=$PWD/analysis
scripts=$analysis/bench/generation
base=219ac2d3c560f8e768cada9262455506baf9ded0
variants=(base walk id raw combo since stmt memo combined guarded)
for mode in "${variants[@]}"; do
  git worktree add --quiet --no-track -b "experiment/${lab##*/}-$mode" "$lab/$mode" "$base"
  case "$mode" in
    base) patches=();;
    combo) patches=(walk id raw);;
    combined) patches=(walk id raw stmt memo);;
    *) patches=("$mode");;
  esac
  for patch in "${patches[@]}"; do
    git -C "$lab/$mode" apply "$analysis/experiments/perf-generation-$patch.diff"
  done
  (
    cd "$lab/$mode"
    SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
    pnpm build
  )
done
cd "$lab/base"
bash "$scripts/profile.sh" "$lab/profiles"
python3 "$scripts/run.py" "$lab/list" base=. walk=../walk id=../id raw=../raw combo=../combo
node --expose-gc "$scripts/phase.mjs" base=. walk=../walk id=../id raw=../raw combo=../combo > "$lab/phase.jsonl"
python3 "$scripts/run.py" "$lab/since-series" base=. since=../since --tasks since,multi,empty --rounds 4
bash "$scripts/check-since.sh" . ../since
python3 "$scripts/run.py" "$lab/statements" base=. stmt=../stmt memo=../memo combined=../combined --rounds 4
node --expose-gc "$scripts/statements.mjs" base=. stmt=../stmt memo=../memo combined=../combined > "$lab/statements.jsonl"
node "$scripts/memory.mjs" base=. stmt=../stmt raw=../raw combined=../combined > "$lab/memory.jsonl"
bash "$scripts/limit.sh" base=. stmt=../stmt > "$lab/limit.log"
bash "$scripts/limit.sh" base=. guarded=../guarded > "$lab/guarded-limit.log"
python3 "$scripts/run.py" "$lab/guarded" base=. guarded=../guarded --rounds 4
# phase.mjs selects the comparison by name, so raw here denotes the guarded build.
node --expose-gc "$scripts/phase.mjs" base=. raw=../guarded > "$lab/guarded-parse.jsonl"
node --expose-gc "$scripts/statements.mjs" base=. guarded=../guarded > "$lab/guarded-statements.jsonl"
for mode in "${variants[@]}"; do
  (cd "$lab/$mode" && bash "$analysis/architecture/verdicts.sh" "$lab/verdicts/$mode")
  if [[ $mode == base ]]; then continue; fi
  for runner in node-test vitest jest mocha; do
    node "$analysis/tools/compare-verdicts.mjs" "$lab/verdicts/base/$runner.json" \
      "$lab/verdicts/$mode/$runner.json" --strict --json > "$lab/verdicts/$mode/$runner.strict.json"
  done
done
python3 "$scripts/verdicts.py" "$lab/verdicts" walk id raw combo since stmt memo combined guarded > "$lab/strict.json"
python3 "$scripts/table.py" "$lab"/{list,since-series,statements,guarded}/list.jsonl "$lab"/{phase,statements,memory,guarded-parse,guarded-statements}.jsonl
