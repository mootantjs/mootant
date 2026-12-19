#!/usr/bin/env bash
# Follow-up correctness check only, outside timing. Use the complete
# installed dependency tree in the disposable checkout, and restore dist.
set -euo pipefail
root=$PWD
dest=${1:?pass the experiment directory}
shift
here=$(cd "$(dirname "$0")" && pwd)
matrix=$dest/matrix
mkdir -p "$matrix"
source_script=$here/../../architecture/verdicts.sh
# The Jest parallel variants must exercise multiple slots. Keep the other
# three adapters unchanged and compare every build to the same baseline.
sed -e 's/--concurrency 1 >/"${extra[@]}" >/' \
    -e '/^    node "\$root\/bin\/mootant.js" run/i\    extra=(--concurrency 1)\n    if [[ $runner = jest ]]; then extra=(--concurrency 3); if [[ $PARALLEL_JEST = yes ]]; then extra+=(--parallel-units); fi; fi' \
    "$source_script" > "$matrix/check.sh"
grep -q 'PARALLEL_JEST' "$matrix/check.sh"
mv dist "$matrix/original"
trap 'if [[ -d "$root/dist" ]]; then mv "$root/dist" "$matrix/last"; fi; mv "$matrix/original" "$root/dist"' EXIT
for variant in "$@"; do
  cp -a "$dest/$variant-1.build" dist
  export PARALLEL_JEST=no
  case "$variant" in lanes|cache|late|compact|both|ahead|combined) PARALLEL_JEST=yes;; esac
  bash "$matrix/check.sh" "$matrix/$variant" > "$matrix/$variant.log" 2>&1
  mv dist "$matrix/$variant.build"
  for runner in node-test jest mocha vitest; do
    node "$here/../../tools/compare-verdicts.mjs" "$matrix/base/$runner.json" "$matrix/$variant/$runner.json" --strict --json > "$matrix/$variant/$runner.strict" || test "$?" = 1
  done
done
