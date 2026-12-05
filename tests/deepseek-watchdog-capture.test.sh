#!/bin/sh
set -eu
script="$(pwd)/tests/deepseek-watchdog-capture.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
for expected in 0 1 2 127; do
  status=0
  sh -e "$script" sh -c "printf 'diagnostic-%s\\n' '$expected'; exit '$expected'" > observed.log || status=$?
  test "$status" -eq "$expected"
  grep -Fx "diagnostic-$expected" watchdog-evidence/result.log
  cmp observed.log watchdog-evidence/result.log
  printf 'PASS: exit %s preserved, diagnostic archived\n' "$expected"
done
