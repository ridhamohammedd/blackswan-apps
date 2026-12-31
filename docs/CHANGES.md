# Changes since the standard 5.5 release
See BlackSwan_5_5_Full_Changelog.pdf for the 5.2-5.5 history. The adjacent README.md is the original runtime manual. Some references there are to an earlier kit, not files included here.

## 22 December 2026
- Deployed the 5.5 Node backend on Hostinger with Caddy and systemd. Migrated only the existing owner, with a new server-side data key. No old admin or client data migrated. Removed the line below from server/dashboard.mjs to prevent an automatic sample client. This is the only recorded production module patch.
  INSERT OR IGNORE INTO profiles(id,name) VALUES ('default','Default');
- Confirmed sign-in and Windows/browser synchronization by adding a client and observing its card in the browser. Observed a first server backup. No live sends or Meta integration verified.
- Packaged standard 5.5 in a per-user installer with the team URL preset. The production server and original client EXE were unchanged by this installer.
- For this developer snapshot only, added build and local test tooling, adapted the available 5.4 launcher to a separate development profile and added operations references. No deployment.

## Record future work here
Date / author / issue / commit / affected layer / schema impact / test evidence / approved deployment / rollback revision. Keep credentials and customer details out.


## 22 December 2026 | Team 5.6 update release candidate
- Started from private baseline 9dfc0b2. New hosted Update Center, explicit admin grant, manual publication, upload validation, release history, device check-ins and signed rollback. Added desktop_builds, desktop_events and desktop_fleet. Existing account and client tables are preserved.
- Added an offline key and template utility, versioned launcher, Windows setup and restart helper. Retained the company address, legacy state directory, original dependency bundle, startup styling and empty client grid. The original security pilot is a separate branch.
- New documentation, isolated test fixtures and tests. See TESTS.md and ROLLBACK.md. No deployment, real account edits or production signing. Use the original 5.5 branch for a source rollback. Plan compatibility for any 5.6 PCs first.

## 22 December 2026 | Team 5.6.1 integrated release candidate
- Based on 60d70ed and the earlier 5.6 security pilot. Integrated hosted authenticator enrollment, encrypted factors, single-use recovery, device and session controls, owner-only Security Center, alerts, approvals, quotas, budgets, emergency controls, chat label masking and backup health. Retained Team account grants, empty clients, server address, assignments, wave deduplication and existing rollout protocol.
- Added sessions.device plus devices, factors, recovery, controls, charges and permits as needed. Retained desktop_builds, desktop_events and desktop_fleet. Pre-MFA hosted sessions must sign in once. Hosted dispatch starts blocked until a positive attempt rate is set. No user creation or production data edits performed.
- Kept the Team release signer and Update Center. Added fresh TOTP for release decisions, approved-browser checks and shared audit alerts. Bumped app, setup and build defaults to 5.6.1. No release key shipped. Template and pilot rebuilt. Updated guidance, screenshots and tests.
- Added optional systemd hardening, Caddy IP allowlist, monitoring and restic helpers adapted to the existing host. Included catalogued EXEs in restore checks. Preserved 30-minute snapshots. Local seven-day cleanup requires operator opt-in.
- See TESTS.md and ROLLBACK.md. No deployment or owner signing. Source rollback base is 60d70ed. Restrict prior hosts lacking MFA to recovery isolation.

## 22 December 2026 | 5.6.1 owner rollout tooling
- Added rollout/ for offline Windows preparation, staged Hostinger upgrade, synthetic rehearsal and instructions. No modification to the 5.6.1 app, desktop, signer, database schema or server source. Baseline 77b71c4. Export only the allowlisted private owner kit.
- check, backup, apply and verify are separate operator actions. The helper keeps the prior code, checks the recovery copy and original key, adds a public-key systemd drop-in and compares business tables in the first new snapshot. No service stop, start or restore is implicit. See the rollout walkthrough for authorization, cold backup, recovery and client checks.
- Synthetic 5.5 and 5.6.0 migrations compared 14 and 16 business tables respectively. Rejected changed source and wrong key. Tested first signing and same-key export, the packaged output manifest and portable installer logic. Service management and privileged paths were simulated. Native Windows, the existing host, encrypted offsite transfer and production publication remain unverified.

## 23 December 2026 | Desktop 5.6.2 only
- Fixed installer TrimEnd and two launcher Split calls by selecting char[] explicitly for Windows .NET Framework compatibility. Kept hosted server 5.6.1, signed feed, database and existing key. Leave the faulty desktop 5.6.1 unpublished.
- Added compiled-member regression gate to tools/build.ps1. New standalone offline repair builder under rollout/windows562 checks the original VPS public file digest before reusing keys. Use the new Windows kit instead of historical 5.6.1 templates.
- Mono installation and prior-state checks, compiled member scan, temporary signing and upgrade tests, browser startup simulation and server smoke passed. Windows-native validation is still pending. Preserve old files for diagnosis, stop publication on failure and avoid downgrade to the affected 5.6.1 desktop.

## Windows 5.6.3 pilot
Desktop title includes assembly version. Updated setup, build defaults and owner export. Startup test accepts target version as second argument. No hosted or data changes. Offline checks passed. Real Windows replacement and restart pending.

## Management Suite pilot
See docs/SUITE.txt for complete changes. Hosted 5.6.3 adds targeted publishing, light styling, client navigation, per-tab access, list imports and combined audiences. Windows 5.6.3 and 5.6.4 sign device feed requests. Added isolated build, migration rehearsal and browser tests.

## 23 December 2026 | 5.6.5 candidate
Hosted changes | server/app.mjs and server/updates.mjs
* The hosted owner still uses password and Google Authenticator. Employees and admins enter credentials and request approval on each new browser or desktop profile. The owner checks the reference in Security Center and approves it. Staff sign in again after approval. Approved devices remain approved until revoked. This deliberately removes the staff TOTP layer. A compromised password on an approved PC therefore presents more risk. Revoke lost devices promptly. Existing staff factor records stay dormant. Do not reset existing approvals during deployment.
* One dialog opens after Publish, Withdraw or Rollback. It summarizes the action and clears the field on close. The owner enters a fresh code. An explicitly authorized admin re-enters their password with throttling and permission recheck. Ordinary admins and employees cannot publish. Offline rollback authorization still applies. This supersedes earlier instructions for staff MFA and admin release codes.
* Login text, caret and autofill are black. Fixed new device report throttling to count unknown device IDs. No schema, data migration, public key or rate setting changes.
* Earlier issues included stale or reused codes and duplicate visible fields. The old code rejection cause was never established. Owner time-based checks still reject expired or previously used codes. Wait for a new code before retrying. Never send codes or private keys in chat.

Windows changes | embedded server/app.mjs, desktop/Desktop.cs and installer/Setup.cs
* The 5.6.5 desktop recognizes the updater's existing BS_NEW and BS_BOOT_ID restart signal. The hosted bridge separates the local port from the routing hint. /resume?afterUpdate=1 accepts an existing valid cookie and approved device, keeping current client access if still permitted. This marker authenticates nobody. No new password storage, session expiry extension or automatic login after revocation. Ordinary reopen with Remember this PC off still signs out. If the WebView discarded the temporary cookie when the process closed, reauthentication is necessary. Enable Remember this PC on trusted employee PCs before the pilot for durable sessions. Already signed-out users must log in once.
* Deploy hosted code first. Hosted UI and access policy apply after refresh. Publish the signed Windows payload separately for the startup behavior. No future EXE needed for purely hosted changes.


## Shared review #7 — hosted campaign and inbox changes
- CSV, pasted rows and Sheet1 A/B import optional names. Nonblank names update by normalized phone. Contact CSV includes name as column B. Chat labels prefer imported names.
- Default ar for manual campaigns and new templates. Saved template languages preserved.
- Named batches reuse waves. Preview exclusions before limits. Keep campaign uniqueness and suppression. Cross-campaign exclusion defaults on for new UI forms and covers saved non-demo campaigns for the same sender, including reserved and uncertain jobs. Existing jobs unchanged.
- Campaigns now shows batch history with creator, current membership, acceptance and delivery. Legacy creator unavailable.
- Visible inbox polls for changes every five seconds. Pending template checks now also run on entry and focus with bounded waits. Preserve drafts.
- Employee presets use existing permissions. Samer employee targets the accessible workspace named samer. See docs/SERVER_HANDOFF_7.txt.

## 31 December 2026 | Employee audience privacy (review only)
Only admins and owners can select lists or view source data and audience previews.
Employees with sending permission enter a positive count for new campaigns and waves.
The server enforces the count and prior exclusions. See docs/EMPLOYEE_AUDIENCE.txt.
