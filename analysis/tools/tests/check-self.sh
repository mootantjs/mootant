#!/usr/bin/env bash
# A clean disposable worktree must have the corresponding test patch applied.
set -euo pipefail
report=$1
case $2 in
  git)
    suite=test/core/git/review.test.ts
    ids=(svz85n38dq0r m5mgp0np8yrx)
    files=(core/git/find-git-root.ts core/git/read-changed-lines.ts)
    ;;
  terminal)
    suite=test/cli/terminal/review.test.ts
    ids=(4qdezrgmdjy4 k505g2gnhapp)
    files=(cli/terminal/wrap-text.ts cli/terminal/wrap-text.ts)
    ;;
  *) exit 2;;
esac
test -f "$suite"
pnpm exec vitest run "$suite"
for index in 0 1; do
  file=${files[$index]}
  id=${ids[$index]}
  git diff --quiet HEAD -- "$file" || exit 2
  before=$(mktemp)
  cp "$file" "$before"
  trap 'cp "$before" "$file"; rm -f "$before"' EXIT
  node --input-type=module - "$id" "$report" "$file" <<'JS'
import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'

let [, , id, report, file] = process.argv
let mutant = JSON.parse(readFileSync(report, 'utf8')).mutants.find(row => row.id === id)
let text = readFileSync(file, 'utf8')
assert.equal(mutant.file, file)
assert.equal(mutant.status, 'Survived')
assert.equal(text.slice(mutant.start, mutant.end), mutant.original)
writeFileSync(file, text.slice(0, mutant.start) + mutant.replacement + text.slice(mutant.end))
JS
  status=0
  pnpm exec vitest run "$suite" || status=$?
  cp "$before" "$file"
  rm -f "$before"
  trap - EXIT
  echo "$id exit=$status"
  test "$status" = 1
done
