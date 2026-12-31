#!/bin/bash
set -euo pipefail
export PYTHONDONTWRITEBYTECODE=1
for file in server/*.mjs tests/*.mjs tests/lab/*.mjs; do node --check "$file"; done
bash -n deploy/security/backup.sh
bash tests/lab/backup-policy.sh
node tests/smoke.mjs
node tests/lab/model.test.mjs
node tests/lab/import.mjs
node tests/lab/backend.mjs
node tests/lab/restart.mjs
python3 tests/lab/security.py
python3 tests/lab/compat.py integration
python3 tests/lab/compat.py migration563 rollout/suite/prior/server
python3 tests/lab/compat.py test_security
