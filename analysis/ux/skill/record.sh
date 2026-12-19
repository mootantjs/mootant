#!/usr/bin/env bash
# Invoke from one evaluation checkout. Keep the full output outside the tested project.
set -u
project=$(basename "$PWD")
log=../records
mkdir -p "$log"
trial=$(mktemp -d "$log/$project.XXXXXXXX")
printf '%s\n' "$@" > "$trial/args"
date -u +%FT%T > "$trial/utc"
status=0
node node_modules/mootant/bin/mootant.js "$@" > "$trial/out" 2> "$trial/err" || status=$?
cat "$trial/out"
cat "$trial/err" >&2
echo "$status" > "$trial/status"
exit "$status"
