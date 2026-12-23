# 5.6.1 integrated test record | 22 December 2026

Tests were local, using synthetic clients and disposable signing identities. No public server, real credential or Meta campaign was used. The screenshots show test releases, not live activity.

## Passed

| Evidence | Scope |
| --- | --- |
| Original checksums and baseline smoke | The Team 5.6.0 manifest matched before integration. Prior Windows payload matched the original 5.5 digest. |
| Node.js 24.24.0 | Syntax checks and smoke tests for setup, sign-in, empty startup, client creation, snapshot and offline restore. |
| tests/migration.py | Synthetic Team 5.5 and 5.6.0 migrations. Preserved users, permissions, client, sender credentials, opt-outs, messages, campaign jobs and prior Update Center grant, event and device. Legacy hosted session expired, new enrolled remembered session survived restart. |
| tests/clients.py | Two-client owner, single-client employee, restricted admin, hidden and denied actions, password change and sign-out. |
| tests/Portable.cs | Built Windows PE installer under Mono 6.12. Ran its installation method in temporary directories. Checked fresh and repeat installation, preset team address, existing 5.5 file, preserved fixture and rejection of an alternate address. Windows COM and UI omitted. |
| tools/prepare.mjs | Created a separate disposable owner key pair, embedded the public key, signed the desktop and built the matching setup. Verified the new signed file and reran the portable setup checks. |
| tests/updates.mjs | Two upgrade pairs using disposable keys (5.6.0 to 5.6.1 and 5.6.1 to 5.6.2), matching setup checksum, uploads and roles, CSRF, approved browser binding, publisher revocation, missing and reused TOTP, corruption, version mismatch, duplicate and premature publication checks, active-only downloads, device status, audit, signed rollback and withdrawal. Used real temporary EXE files and a simulated process-launch callback to test successful replacement and startup failure recovery. |
| tests/center.py | Chromium over a temporary loopback Caddy TLS proxy. Owner enrollment and Security Center, file picker, progress/validation workflow, two publish policies, withdrawal and narrow layout. Second EXE supplied by a simulated browser drag-and-drop event. |
| tests/startup.py | Browser splash, optional postponement, mandatory auto-start and progress with signed test EXE and simulated network. Unsupported OS stopped before Windows handoff. |
| Application signing | Internal Ed25519 verification using disposable keys. No Authenticode signature or publisher reputation test. |
| tests/test_security.py | Fresh fixtures and migration from the earlier security pilot. Encrypted factors, approved sessions, device approval, temporary password, roles, chat masking, account suspension, single-use recovery, revocation, logout, maintenance, campaign approval, pause and spending caps. |
| tests/test_waves.py | Browser test of previous jobs, overlaps, pending transfers, duplicate prevention, stale requests, independent waves, interrupted attempts, opt-outs, reporting, restart and mobile layout. |
| tests/integration.py | Simulated templates, buttons, approval, signed callbacks, encrypted sender, imports, receipts, duplicate events, reply, media, CSV, deletion and persistence. All provider calls intercepted locally. |
| tests/test_linux.py | Synthetic server, encrypted local restic repository, scratch restore, SQLite checks, matching release bytes and session removal. |
| Deployment references | Bash syntax, Caddy validation with sample addresses and systemd-analyze verify using temporary local executable paths. |

## Reproduce with disposable data

Use an isolated folder. Run node tests/smoke.mjs. Run python tests/migration.py PATH_TO_VERIFIED_TEAM_55_SERVER with the earlier unmodified server directory. Build 5.6.1 and 5.6.2 as instructed in DEVELOPMENT.md. In a separate empty test signing folder use tools/sign.mjs init, prepare with the first pair of templates and sign with the 5.6.2 Desktop.template. Supply the absolute test signing folder as the final argument to each command below. Never use production signing material for these tests.

    python tests/test_security.py
    python tests/clients.py
    python tests/test_waves.py PATH_TO_VERIFIED_TEAM_55_SERVER
    python tests/integration.py
    python tests/test_linux.py
    node tests/updates.mjs TEST_SIGNING_FOLDER
    python tests/center.py TEST_SIGNING_FOLDER
    python tests/startup.py TEST_SIGNING_FOLDER

For the older upgrade pair also prepare the original Team 5.6.0 templates with that test key and run node tests/updates.mjs TEST_SIGNING_FOLDER 5.6.0 5.6.1. For further migration tests pass the Team 5.6.0 server folder to tests/migration.py and the security pilot src folder to tests/test_security.py. tests/test_linux.py needs restic and Python 3.11+. The browser tests require Python Playwright with Chromium and Caddy on PATH. Set CHROME_BIN if needed. The HTTPS browser test trusts a temporary isolated certificate only in its test context. The Node suite temporarily binds loopback. Use an isolated Linux test environment with Python 3 and Node 24. Test Windows-specific integration separately.

## Still required before approval

1. Run tools/build.ps1 in an approved Windows VM, including tests/Verify.cs. Validate Windows shortcut creation, setup GUI, permissions and the installed app's publisher warnings. This Linux environment could not run Windows, Edge WebView2, PowerShell 7 or the native shortcut APIs.
2. On a private staging host with synthetic data, test fresh Windows setup and an upgrade from a real 5.5 installation. Verify login, remembered session, correct domain and no unwanted client. Exercise ordinary and restricted accounts.
3. Publish a signed 5.6.2 test EXE, verify the actual 5.6.1 desktop replaces itself and restarts on Windows, then test optional deferral, a disconnect, locked files, startup failure, rollback and device reports. Verify no loss of state. Do not assume automatic recovery from power interruption.
4. Compare the current host with the archive, verify available memory and upload limits, review the release trust process, and obtain owner authorization before deployment. No privileged installation, real alert delivery, cloud bucket, production, active campaign, real Meta, scale, independent security or live recovery tests were performed.
