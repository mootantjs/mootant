#!/usr/bin/env bash
set -eu
for runner in vitest jest; do
  mkdir -p "$runner/src" "$runner/test"
  (
    cd "$runner"
    git init -q
    printf 'node_modules/\n' > .gitignore
    npm init -y >/dev/null
    if [[ "$runner" = jest ]]; then
      npm pkg set scripts.test='jest --runInBand'
      echo "let { getDiscount } = require('../src/discount.js')" > test/discount.test.js
      echo 'exports.getDiscount = function getDiscount(total, member) {' > src/discount.js
      npm install -D jest@30.5.2
    else
      npm pkg set type=module scripts.test='vitest run'
      echo "import { expect, it } from 'vitest'" > test/discount.test.js
      echo "import { getDiscount } from '../src/discount.js'" >> test/discount.test.js
      echo 'export function getDiscount(total, member) {' > src/discount.js
      npm install -D vitest@5.1.2
    fi
    cat >> src/discount.js <<'SRC'
  return total >= 100 || member ? 10 : 0
}
SRC
    cat >> test/discount.test.js <<'TEST'
it('discounts large orders', () => {
  expect(getDiscount(150, false)).toBe(10)
})
it('keeps small orders at full price', () => {
  expect(getDiscount(80, false)).toBe(0)
})
TEST
    npm test
    npm install -D mootant
    npx mootant --version
    git add package*.json src test .gitignore
    git -c user.name=review -c user.email=review@localhost commit -qm 'test: start with orders across the threshold'
  )
done
