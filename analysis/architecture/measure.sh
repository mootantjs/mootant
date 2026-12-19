#!/usr/bin/env bash
# Run at the review baseline in a separate worktree with frozen dependencies.
set -euo pipefail

target=${1:-analysis/architecture/out}
scripts="$target/scripts"
mkdir -p "$scripts"
revision=380804aa3b96bcc3bc01e9851e77b35e185bdc3f
for script in depcruise.config.cjs analyze-graph.mjs code-style-metrics.mjs mermaid-views.mjs simulate-grouping.mjs madge-tsconfig.json; do
  git show "$revision:analysis/architecture/scripts/$script" > "$scripts/$script"
done

sed -i 's/vitest|node-test/vitest|node-test|jest|mocha/g' "$scripts/depcruise.config.cjs"
sed -i 's#^let require = .*#let require = createRequire(path.resolve("package.json"))#' "$scripts/code-style-metrics.mjs"
sed -i '/let entries = \[/a\  "adapters/jest/index.ts", "adapters/mocha/index.ts", "core/testing/index.ts", "adapters/shared/preload/hooks.ts", "adapters/mocha/preload/preload.ts", "cli/get-built-in-adapters.ts",' "$scripts/analyze-graph.mjs"
sed -i '/let group = area => {/a\  if (area.startsWith("adapters/")) return area.split("/").slice(0,2).join("/")' "$scripts/mermaid-views.mjs"

# Three private preload key constants moved to shared. Keep worker boundaries apart.
sed -i 's#adapters/node-test/preload/#adapters/shared/preload/#g' "$scripts/simulate-grouping.mjs"
sed -i '/let isEntry = file =>/a\  /^(adapters\\/[^/]+\\/(preload\\/(hooks|preload|reporter)|runner|worker)|cli\\/get-built-in-adapters)\\.ts$/u.test(file) ||' "$scripts/simulate-grouping.mjs"

npm exec --yes --package=dependency-cruiser@18.7.2 --package=typescript@5.9.3 -- \
  depcruise --config "$scripts/depcruise.config.cjs" --output-type json \
  core adapters cli types > "$target/depcruise.json" || test -s "$target/depcruise.json"
node "$scripts/analyze-graph.mjs" "$target/depcruise.json" "$target"
node "$scripts/code-style-metrics.mjs" "$target"
node "$scripts/mermaid-views.mjs" "$target"
node "$scripts/simulate-grouping.mjs" "$target"
npm exec --yes --package=madge@8.0.0 --package=typescript@5.9.3 -- \
  madge --circular --extensions ts --ts-config "$scripts/madge-tsconfig.json" \
  --warning --no-spinner --no-color core adapters cli types > "$target/madge.txt" 2>&1 || grep 'circular' "$target/madge.txt"

for file in grouping-map.tsv depcruise.json.gz; do
  git show "$revision:analysis/architecture/data/$file" > "$target/november-$file"
done
node analysis/architecture/compare.ts "$target"
