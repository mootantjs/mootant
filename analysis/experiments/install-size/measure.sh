#!/usr/bin/env bash
# Compare the occupied blocks and dependency counts of fresh Linux npm installs.
set -eu
export npm_config_audit=false npm_config_fund=false
for install in vitest mootant stryker; do
  mkdir -p "$install"
  (
    cd "$install"
    if ! test -f package-lock.json; then
      case $install in
        vitest) tools=() ;;
        mootant) tools=(mootant@0.5.0) ;;
        stryker) tools=(@stryker-mutator/core@10.2.0 @stryker-mutator/vitest-runner@10.2.0) ;;
      esac
      printf '{"name":"measure-%s","version":"0.0.0","private":true}\n' "$install" > package.json
      npm install --save-exact --package-lock-only --ignore-scripts vitest@5.1.2 "${tools[@]}"
    fi
    npm ci --ignore-scripts
    printf '%s\n' "$install"
    du -s --block-size=1 node_modules
    du -sb node_modules
    node --print 'Object.keys(require("./node_modules/.package-lock.json").packages).filter(p => p !== "").length'
  )
done
