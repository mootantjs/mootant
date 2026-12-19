#!/usr/bin/env bash
# Compare only Survived. Keep NoCoverage separate from a survived mutation.
# Usage from the built worktree: bash analysis/tools/compare-survivors.sh runs output sprintf ms
set -euo pipefail
runs=$(realpath "$1")
mkdir -p "$2"
export OUT=$(realpath "$2")
shift 2
previous=380804aa3b96bcc3bc01e9851e77b35e185bdc3f
scratch=$(mktemp -d -p "$PWD" .matching.XXXXXXXX)
export BENCH_RESULTS="$scratch/points"
export BENCH_PROJECTS="${BENCH_PROJECTS:-$PWD/projects}"
export OXC_PARSER="${OXC_PARSER:-$PWD/node_modules/oxc-parser/package.json}"
export LISTS="$scratch/lists"
mkdir -p "$LISTS"
git show "$previous:analysis/data/competitors/compare.mjs" | sed \
  -e "s/\['Survived', 'NoCoverage'\]/['Survived']/" \
  -e 's/const SEED = 20261104/const SEED = 20261219/' \
  -e '288i\    if (mutated.startsWith("function ()") && text.slice(chunk.s, chunk.e).startsWith("!function")) mutated = "(" + mutated.replace(/;$/, "") + ")"' \
  -e '436,448d' \
  -e '864c\let skipped = bc.filter(({x}) => x.cls === "b")\nlet rest = bc.filter(({x}) => x.cls === "c")\nlet sampleBC = [...stratified(skipped, ({ x }) => x.skip.rule, 30, SEED), ...stratified(rest, ({ x }) => x.mutator, Math.max(0, 30 - skipped.length), SEED)]' \
  -e 's/, 15, SEED + 1)/, 6, SEED + 1)/' \
  -e '827s/from: OXC_FROM/from: "Mootant"/' \
  -e '/^  let mIndex = index(mEntries)/i\  for (let m of [...mEntries, ...kEntries, ...sEntries]) if (m.parseError) throw Error("Invalid replacement " + m.file + " " + m.id)' \
  -e '/^  let mIndex = index(mEntries)/i\  if (offsetMismatch || listVsRun.listMutants !== listVsRun.runMutants || listVsRun.differentEdit || listVsRun.missingInList) throw Error("list and run differ")' \
  > "$scratch/compare.mjs"
for project in "$@"; do
  test -s "$runs/$project.list-all.json"
  ln -s "$runs/$project.list-all.json" "$LISTS/$project-list.json"
  for point in m-cold s-cold; do
    dir="$BENCH_RESULTS/$project/$point"
    mkdir -p "$dir"
    test -s "$runs/$project.$point.1.json"
    for n in 1 2 3; do
      input="$runs/$project.$point.$n.json"
      if test -s "$input"; then
        ln -s "$input" "$dir/run-$n.json"
      fi
    done
  done
done
node "$scratch/compare.mjs" "$@"
# Independent check without AST normalization. The only accepted spelling
# variant here is using single rather than double quotes for an empty string.
node --input-type=module - "$runs" "$@" > "$OUT/edits.json" <<'JS'
import { readFileSync } from 'node:fs'
import { strictEqual } from 'node:assert'

let [, , , folder, ...projects] = process.argv
let audit = {}
for (let name of projects) {
  let path = folder + '/' + name
  let list = JSON.parse(readFileSync(path + '.list-all.json', 'utf8'))
  let { files } = JSON.parse(readFileSync(path + '.s-cold.1.json', 'utf8'))
  let edits = new Map()
  for (let category of ['skipped', 'mutants']) {
    for (let {file, start, end, replacement} of list[category]) {
      edits.set(JSON.stringify([file, start, end, replacement]), category)
    }
  }
  let results = {}
  for (let [file, { source, mutants }] of Object.entries(files)) {
    let lines = [0]
    for (let i = 0; i < source.length; i++) {
      if (source[i] === '\n') lines.push(i + 1)
    }
    for (let {id, status, location, replacement} of mutants) {
      if (status !== 'Survived') continue
      let [start, end] = [location.start, location.end].map(p => lines[p.line - 1] + p.column - 1)
      let exact = edits.get(JSON.stringify([file, start, end, replacement]))
      let quotes = replacement === '""' && edits.get(JSON.stringify([file, start, end, "''"]))
      let key = exact ? exact + 'Exact' : quotes ? quotes + 'Quotes' : 'other'
      ;(results[key] ??= []).push(id)
    }
  }
  strictEqual(Object.values(results).flat().length, Object.values(files).flatMap(f => f.mutants).filter(m => m.status === 'Survived').length)
  audit[name] = results
}
console.log(JSON.stringify(audit, null, 2))
JS
