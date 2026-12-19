#!/usr/bin/env bash
# Audit BUG-907 using the selected concurrency. Use a copy of the original oracle script
# and compare each warm, cached, isolated and fresh outcome with plain Jest.
set -euo pipefail
dest=${1:?pass an empty absolute directory for the controls}
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$dest"
cp -r "$here/../../tools/adapter-oracle" "$dest/probe"
case "${2:-2}" in
  1) :;;
  2|3) sed -i "s/--concurrency 1/--concurrency ${2:-2} --parallel-units/" "$dest/probe/workers.sh";;
  *) exit 2;;
esac
for kind in kill mask; do
  bash "$dest/probe/workers.sh" "$kind" > "$dest/$kind.log"
  dir=$(head -1 "$dest/$kind.log")
  mv "$dir" "$dest/$kind"
done
