#!/usr/bin/env bash
# Run in a disposable worktree. Both arguments point to built CLI trees.
set -euo pipefail
base=$(realpath "${1:?base tree}")
variant=$(realpath "${2:?variant tree}")
fixture=$(mktemp -d "$PWD/gen-since-XXXXXXXX")
trap 'rm -rf -- "$fixture"' EXIT
cd "$fixture"
git init -q -b main
mkdir src
echo '{"name":"generation-cases","private":true,"type":"module"}' > package.json
echo "export const a = 1 + 3" > src/unchanged.ts
echo "export const bad = ?" > src/unchanged-broken.ts
echo "export const foo = true" > src/old.ts
printf 'export function price(x: number) {\r\n  return x > 0 ? 3 : 4\r\n}\r\n' > src/calc.ts
git add package.json src
git -c user.name=benchmark -c user.email=benchmark@example.invalid \
  -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -q -m initial

compare() {
  local label=$1 expected=$2
  shift 2
  for build in "$base" "$variant"; do
    exit_code=0
    node "$build/bin/mootant.js" list "$@" --since HEAD --skipped --json \
      --verbose >stdout.txt 2>stderr.txt || exit_code=$?
    if [[ $exit_code != "$expected" ]]; then
      head -c 500 stdout.txt
      head -c 500 stderr.txt
      exit 1
    fi
    if [[ $build == "$base" ]]; then
      cp stdout.txt expected.out
      cp stderr.txt expected.err
    else
      cmp expected.out stdout.txt
      cmp expected.err stderr.txt
    fi
  done
  printf '%s exit=%s bytes=%s stderr=%s\n' "$label" "$expected" \
    "$(wc -c < stdout.txt)" "$(wc -c < stderr.txt)"
}
compare empty 0 src
compare missing 1 src missing.ts
printf 'export function price(x: number) {\r\n  return x >= 0 ? 3 : 5\r\n}\r\n' > src/calc.ts
git mv src/old.ts 'src/цена со скидкой.ts'
echo "export const changed = 3 * 2" >> 'src/цена со скидкой.ts'
echo 'export const extra = 2 + 1' > src/extra.ts
ln -s src/extra.ts alias.ts
compare mixed 0 src alias.ts
echo 'export const syntax = ?' > src/broken.ts
compare invalid 1 src
grep -q 'parse-error' stdout.txt
if grep -q 'unchanged-broken.ts' stdout.txt; then exit 1; fi
rm src/broken.ts
cat > mootant.config.mjs <<'JS'
export default {
  mutators: { 'audit/observe': 'on' },
  plugins: {
    audit: {
      mutators: {
        observe: {
          meta: { description: 'Log every file.' },
          create(context) {
            console.error(context.file)
            return {}
          }
        }
      }
    }
  }
}
JS
compare plugin 0 src
grep -q 'src/unchanged.ts' stderr.txt
rm mootant.config.mjs
echo '<script>export const tag = 1 + 2</script>' > src/add.vue
compare component 0 src
