#!/usr/bin/env bash
# Run from a disposable checkout. Use the existing synthetic, loopback-only fixtures.
set -euo pipefail
cd "$(dirname "$0")/.."
unset PYTHONOPTIMIZE TEST_SCREENSHOTS
export PYTHONDONTWRITEBYTECODE=1
case "${1:-all}" in
  server|browser|all) group=${1:-all} ;;
  *) echo "Usage: bash tools/ci.sh [server|browser|all]" >&2; exit 2 ;;
esac

check() {
  printf '\n>>> %s\n' "$*"
  timeout --kill-after=10s 150s "$@"
}

if [[ "$group" != browser ]]; then
  # integration.py can otherwise use an untracked historical build.
  if [[ -e orig ]]; then
    echo 'Use a clean checkout without an orig directory.' >&2
    exit 1
  fi
  for file in server/*.mjs tests/*.mjs tools/*.mjs; do
    node --check "$file"
  done
  check node tests/smoke.mjs
  check python3 tests/integration.py
  check python3 tests/migration563.py rollout/suite/prior/server
  check python3 tests/test_security.py
fi

if [[ "$group" != server ]]; then
  check python3 tests/suite.py
  check python3 tests/clients.py
  check python3 tests/test_waves.py
fi
