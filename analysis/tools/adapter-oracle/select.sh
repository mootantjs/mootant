#!/usr/bin/env bash
# Files selected by node --test versus files used for verdicts.
set -euo pipefail
root=$PWD
here=$(cd "$(dirname "$0")" && pwd)
kind=${1:-extglob}
dir=$(mktemp -d "$root/select-$kind-XXXXXX")
echo "$dir"
mkdir -p "$dir/project/"{src,test/sub} "$dir/tmp"
export TMPDIR="$dir/tmp"
cd "$dir/project"
case $kind in
  extglob) pattern="test/sub/weak.js 'test/@(strong|other).js'";;
  braces) pattern="test/sub/weak.js 'test/{strong,other}.js'";;
  hidden) pattern="test/sub/weak.js 'test/.s*.js'";;
  unquoted) pattern='test/**/*.js';;
  quoted) pattern="'test/**/*.js'";;
  range) pattern="test/sub/weak.js 'test/strong{1..3}.js'";;
  *) exit 2;;
esac
command="node --test $pattern"
cat > package.json <<EOF
{"name":"test-files","private":true,"type":"module","scripts":{"test":"$command"}}
EOF
cat > src/add.js <<'EOF'
/** Adds two quantities. */
export function add(left, right) {
  return left + right
}
EOF
cat > test/sub/weak.js <<'EOF'
import { strictEqual } from 'node:assert'
import { test } from 'node:test'
import { add } from '../../src/add.js'

test('zeros', () => strictEqual(add(0, 0), 0))
EOF
cat > test/strong.js <<'EOF'
import { strictEqual } from 'node:assert'
import { test } from 'node:test'
import { add } from '../src/add.js'

test('positive', () => strictEqual(add(2, 3), 5))
EOF
if [ "$kind" = hidden ]; then mv test/{strong,.strong}.js; fi
if [ "$kind" = range ]; then mv test/{strong,strong2}.js; fi
sh -c "$command" > ../plain.txt
node "$root/bin/mootant.js" run src --json --verbose --all --no-cache --concurrency 1 > ../single.json
node "$here/oracle.mjs" --project . --report ../single.json --out ../oracle.jsonl --cmd "$command" --workers 1
node "$here/compare.mjs" --oracle ../oracle.jsonl --report ../single.json --md --label "$kind" > ../single.md
cat ../plain.txt ../single.md
