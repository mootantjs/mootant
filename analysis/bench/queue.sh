#!/bin/bash
set -u
export STRYKER_TELEMETRY_DISABLE=true
for group in 'sprintf ms' 'path-to-regexp cheerio fast-json-stringify perfectionist'; do
  for point in s-cold m-cold m-warm m-since m-one m-edit-inc m-fast test list m-parallel; do
    for p in $group; do
      [[ $point != m-fast || $p = path-to-regexp || $p = cheerio || $p = perfectionist ]] || continue
      [[ $point != m-parallel || $p = path-to-regexp || $p = cheerio ]] || continue
      if [[ ! -s runs/$p.list.json ]]; then echo "unavailable $p:$point"; continue; fi
      bash window.sh "$p:$point"
    done
  done
done
