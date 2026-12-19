#!/bin/bash
function run_timed {
  date -u +%FT%T
  time "$@"
  echo "EXIT $? $*"
  date -u +%FT%T
}
exec >> ../stages.log 2>&1
for n in 1 2 3; do
  for stage in css format js packages spelling types usage unit; do
    (
      flock -x 9
      echo "ROUND $n STAGE $stage"
      if [[ $stage = unit ]]; then
        run_timed pnpm test:unit --reporter=default --reporter=json --outputFile.json=../unit-$n.json
      else
        run_timed pnpm "test:$stage"
      fi
    ) 9> ../heavy.lock
  done
done
