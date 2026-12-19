#!/usr/bin/env bash
# Linux. Constrain address space only in disposable child processes.
# Usage: bash limit.sh base=. trial=../gen-stmt
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
for i in 1 2 3; do
  for arg in "$@"; do
    name=${arg%%=*}
    rc=0
    (ulimit -c 0 && ulimit -v 3145728 && node "$scripts/memory.mjs" --one "$arg") \
      > "$tmp/out" 2> "$tmp/err" || rc=$?
    echo "attempt=$i label=$name RLIMIT_AS_KiB=3145728 exit=$rc"
    if [[ $rc != 0 ]]; then
      grep -m1 -Ei '^(error|rangeerror|thread|fatal)|memory|allocat' "$tmp/err" || true
    fi
  done
done
