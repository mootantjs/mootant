#!/usr/bin/env bash
set -euo pipefail
root=$(pwd)
export BENCH_HOME=$(cd "$(dirname "$0")" && pwd) BENCH_PROJECTS=$root/projects MOOTANT_TGZ=$root/mootant-0.5.0.tgz
. "$BENCH_HOME/lib/env.sh"
bench_project "$1"
mkdir -p "$root/runs"
mkdir -p "$PROJECT_DIR"
cd "$PROJECT_DIR"
if git rev-parse -q --verify bench/base > /dev/null 2>&1 && [[ -s "$root/runs/$NAME.list.json" ]]; then exit 0; fi
if [[ ! -d .git ]]; then
  git init -q
  git fetch -q --depth=1 "$REPO" "$SHA"
  git checkout -q FETCH_HEAD
fi
if [[ -e "$root/runs/$NAME.preparing" ]]; then exit 0; fi
touch "$root/runs/$NAME.preparing"
trap 'unlink "$root/runs/$NAME.preparing"' EXIT
test "$(git rev-parse HEAD)" = "$SHA"
git diff --quiet
if [[ -f "$BENCH_HOME/../../experiments/bench/$NAME/package.json" ]]; then
  cp "$BENCH_HOME/../../experiments/bench/$NAME/"package*.json .
  if [[ $PM = pnpm ]]; then cp "$BENCH_HOME/../../experiments/bench/$NAME/"pnpm-*.yaml .; fi
  if [[ $NAME = fast-json-stringify ]]; then export npm_config_min_release_age=0; fi
  if [[ $PM = npm ]]; then npm ci --ignore-scripts --legacy-peer-deps --package-lock=true; else pnpm install --ignore-scripts --frozen-lockfile; fi
  [[ $NAME != ms ]] || sed -i 's/collectCoverage: true/collectCoverage: false/' jest.config.ts
else
  install_deps
  add_tools
fi
if [[ -f "$PROJECT_CONF/patch.sh" ]]; then . "$PROJECT_CONF/patch.sh"; fi
echo -e 'node_modules\n.mootant\nreports\n.stryker-tmp' >>.git/info/exclude
node "$BENCH_HOME/lib/make-stryker-config.mjs" "$PROJECT_CONF/stryker.json" . 3 "${MUTATE[@]}"
git checkout -qb bench/base
git add -A
git -c user.name=bench -c user.email=bench@localhost commit -qm 'bench: isolate comparison'
git apply --check "$PROJECT_CONF/edit.patch"
node node_modules/mootant/bin/mootant.js list "${MUTATE[@]}" --json > "$root/runs/$NAME.list.json"
node -p "require('$root/runs/$NAME.list.json').mutants.length"
