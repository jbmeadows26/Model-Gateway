#!/bin/sh
set -eu
mkdir -p watchdog-evidence
status=0
"$@" > watchdog-evidence/result.log 2>&1 || status=$?
cat watchdog-evidence/result.log
exit "$status"
