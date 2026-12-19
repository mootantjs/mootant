#!/usr/bin/env bash
set -eu
runner=$1
cd "$runner"
out=$(cd ../../logs && pwd)/$runner
npx mootant list src --json >"$out.list.json"
npx mootant run src >"$out.first"
npx mootant run src --json --all --html --sarif report.sarif >"$out.before.json"
id=$(node -p "require('$out.before.json').mutants.find(m=>m.status==='Survived'&&m.after?.join(' ').includes('total > 100')).id")
cat >> test/discount.test.js <<'TEST'
it('discounts orders of exactly 100', () => {
  expect(getDiscount(100, false)).toBe(10)
})
TEST
npx mootant run src --mutant "$id" >"$out.recheck"
npx mootant run src --json --all >"$out.after.json"
npx mootant run src --since HEAD --json --threshold 100 >"$out.test-only.json"
