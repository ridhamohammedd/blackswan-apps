# Development and Codex environment
Use a private branch without production access or secrets. Node 24.24.0, built-ins. Run node tests/smoke.mjs from root with synthetic fixtures. Check role boundaries, client isolation, session and stale form rejection for UI changes.
## Pull request checks

[BlackSwan checks](../.github/workflows/ci.yml) runs on new, reopened, updated and ready-for-review pull requests, and pushes to develop and main where this workflow is present. The job has read-only repository access, uses no production secrets and does not sign, publish, migrate live data or deploy. Superseded runs on a PR are cancelled. Use the latest commit's result in [Actions](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/actions).

Run these commands in a clean disposable Linux checkout with Node 24.24.0, Python 3.12 and GNU timeout. Use one run per machine because some tests bind fixed loopback ports. The server group uses built-ins only. The browser setup downloads test dependencies.

```bash
bash tools/ci.sh server
python3 -m venv /tmp/bs-ci-venv
source /tmp/bs-ci-venv/bin/activate
python -m pip install playwright==1.62.0
python -m playwright install --only-shell chromium
bash tools/ci.sh browser
```

With dependencies available, run both groups with `bash tools/ci.sh all`. Set `CHROME_BIN` only to use an existing compatible executable. Keep private inputs, live credentials and old builds outside the checkout.

| Suite | Coverage |
| --- | --- |
| smoke.mjs | Setup, login, contact lists, deduplication, roles, snapshots and offline restore |
| integration.py | Simulated messaging, signed webhooks, receipt ordering, replies and persistence |
| migration563.py | Bundled prior database fixture, campaigns, opt-outs, access and release records |
| test_security.py | Owner MFA, staff approval, isolation, limits, session restart, revocation and recovery |
| suite.py | Spreadsheet import, navigation and default permissions |
| clients.py | Assignment routing, temporary passwords, client restrictions and logout |
| test_waves.py | Audience filtering, overlap, opt-outs, stale requests, retries, CSV and mobile width |

## Separate release checks

For the full suite use Linux with Python 3, Playwright Chromium, Mono, mcs, and CHROME_BIN pointing at Chromium. Run bash rollout/suite/test.sh in an isolated disposable clone. For Windows use x64 VM, .NET Framework 4.x, WebView2, PowerShell 7 and Node 24. pwsh -File tools/build.ps1 -Version 5.6.5 builds baseline templates only. Do not publish them.
Before full builds run node tools/restore-inputs.mjs PATH_TO_EXTRACTED_PRIVATE_MASTER_565. Obtain inputs via owner-controlled private storage. Hashes come from docs/ORIGINAL_565_SHA256.txt, which describes the original package only. No LFS required. Keep the old release EXE for tests only. Legacy Prepare-Installer and templates intentionally excluded. Never import the Owner kit.

Record results and limitations in the PR. No live integrations are run by CI.
