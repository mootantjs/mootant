#!/usr/bin/env bash
# Run from a clean, built worktree of Mootant with dependencies installed.
# STRYKER_ROOT points at a fixture containing @stryker-mutator/instrumenter.
set -euo pipefail
: "${STRYKER_ROOT:?Set STRYKER_ROOT to the absolute Stryker fixture root}"
work=$(mktemp -d -p "$PWD" .static.XXXXXXXX)
previous=380804aa3b96bcc3bc01e9851e77b35e185bdc3f
git show "$previous:analysis/03-competitors.md" > "$work/nov.md"
awk '/<summary><code>stryker-list.mjs/{file=1} file&&/^```$/{exit} file&&copy{print} file&&/^```js$/{copy=1}' "$work/nov.md" > "$work/instrument.mjs"
awk '/<summary><code>overlap.py/{file=1} file&&/^```$/{exit} file&&copy{print} file&&/^```python$/{copy=1}' "$work/nov.md" > "$work/overlap.py"
# The historical fixture expected the IR and npm dependencies in sibling dirs.
sed -i "s#path.join(projectDir, '..', 'package.json')#path.join(process.env.STRYKER_ROOT, 'package.json')#" "$work/instrument.mjs"
dirs=(core/text core/regex core/git core/cache core/run)
node bin/mootant.js list "${dirs[@]}" --json --verbose --skipped > "$work/list.json"
node bin/mootant.js list "${dirs[@]}" --json --verbose --preset strict > "$work/strict.json"
node "$work/instrument.mjs" "$PWD" "$work/stryker.json" "${dirs[@]}" > "$work/raw.log"
node -e 'let {mutants,skipped,files,diagnostics}=require(process.argv[1]); console.log({files:files.length,mutants:mutants.length,skipped:skipped.length,heuristic:skipped.filter(item=>item.heuristic).length,diagnostics}); console.log("strict",require(process.argv[2]).mutants.length);console.log("instrumenter",require(process.env.STRYKER_ROOT+"/node_modules/@stryker-mutator/instrumenter/package.json").version)' "$work/list.json" "$work/strict.json"
python3 -I "$work/overlap.py" "$work/list.json" "$work/stryker.json"
