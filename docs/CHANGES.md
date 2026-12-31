# 31 December 2026 · Hosted R4 employee audience review

Employees with send access can queue a positive count only. Monitoring grants no sending permission. Keep owner and admin list selection, manual send confirmation and Windows 5.6.5 compatibility. See EMPLOYEE_AUDIENCE.txt for checks and rollback.

# Hosted R3.1 · Mark as read

Use displayed arrival sequence for read state. Keep later messages unread. See READ_ME_FIRST.txt at the archive root for reproduction and review.

# Changes since the standard 5.5 release
## 26 December 2026 · Hosted PR8 R3 candidate

- Replaced staff filename controls with scoped list identifiers and aliases. Validate inclusions and exclusions, show unique totals and shield historical sources. Preserve owner names and exports.
- Remove numeric fragments from staff contact names, mask separated Iraqi numbers and matching four-digit chat suffixes, and withhold chat media from non-owners.
- Mount the first inbox pane without navigating. Isolate drafts when filters change. Return changed bubbles and sequence order for recent polling cursors.
- Commit workspace claims before spend, link both databases by dispatch reference and require owner review after interrupted or uncertain dispatches. Apply to batches, tests and replies.
- Add dispatch_log and its state index in the registry, plus dispatch_claim and wave_labels in each opened workspace. No destructive migration or desktop changes.
- Extend regression fixtures for privacy, commit interruptions, owner acknowledgment, inbox continuity, payload size and handle cleanup. The separate operator kit adds a pinned digest check, ingress checks and a standalone encrypted callback queue adapter.

## 26 December 2026 · BLACKSWAN-SERVER · hosted PR8 R2

- Restrict imports, import comparisons, directory search, tagging, contacts CSV and individual campaign reports to the owner. Previously authorized admins retain aggregate reports and branding.
- Use thread IDs and names in non-owner chats and polling. Ignore the old mask toggle. Filter common Iraqi mobile text in shared fields. Omit phone-like list names from staff selectors. Use neutral list names and check audience counts before queueing. Selecting no lists still means all eligible lists.
- Keep recipient selection on the server. Authenticate audience previews with a process-local key. Refresh the preview after restart. Stored credentials, permissions, contacts, drafts and schema are unchanged by this privacy patch.
- Add HTTP regression checks for the owner, admin and employee with the old masking policy off. Require separate approval for production. Keep staff offline on rollback to older code.


## 24 December 2026 · BLACKSWAN-APP independent Patch 05 proposal

- Reserve campaign spend after recipient and schedule writes succeed. A denied quota or failed ledger insert rolls back those client writes before dispatch. A process crash or failed client COMMIT after a separate registry write still requires manual reconciliation.
- Prevent pause or cancellation of the last in-flight slot. Send a depleted eligible queue to review instead of repeatedly offering to resume it. Retain explicit resume for interrupted work with eligible pending recipients.
- Reject empty and schema-less SQLite snapshots at creation and verification. Compare the restored file set with the manifest, reject duplicate entries and check staged copies before replacing the active directory.
- Exercise the actual estimate ledger under forced failure, multi-list selection, overlapping scheduler calls, exhausted audiences, offline restore and the packaged 5.5 default profile. Tests use disposable data.
- No schema, identity, trust, signing, service configuration, native code or version changes. Keep a single service process. See the outer report for outstanding recovery, infrastructure and Windows checks.

## 24 December 2026 · Server review 04, unreleased

Based on the independent review through patch 03. No Windows, version, schema or trust changes.
A scheduled recipient and its remaining slot now commit in one client transaction.
A restart with no slots left requires review. A partial interruption remains paused.
Do not infer delivery from schedule state. Check uncertain jobs manually and do not retry them.
Spending reservations remain in the separate registry. Reconcile them after a crash.
Restic verification now targets this run's snapshot ID. Explicit pruning follows any due verification.
Added restart, race, failed slot, encrypted recovery and current multi-list browser tests.
Run python tests/lab/review.py, bash tests/lab/check.sh and python tests/test_linux.py
with isolated fixtures, plus tests/clients.py, tests/suite.py and tests/test_waves.py.

## 24 December 2026 · Independent integration review, unreleased

Changes relative to the server's full review ZIP. Version identifiers remain unchanged. No additional database migration, Windows shell change, signing or deployment.

- Added a client readiness checklist, a rehearsal that only previews the audience, budget warnings and schedule confirmation using server time. Added an explicit confirmation for immediate batches and test messages.
- Refreshed the session revision when returning to the client cards. Fixed the busy check for active workspaces. Enforced selected client and current action access on quota checks.
- Suppressed explicit English and Arabic opt-out commands in the existing inbound webhook transaction. Removed the reply box on blocked conversations. Reimport retains suppression. An already-dispatched message cannot be recalled.
- Bound reply attempts to workspace revisions. Reserved keyed test and reply operations before dispatch and added per-user receipt lookup. Preserved assignment filters, added schedule history navigation and improved contact paging.
- Checked draft revisions on save and submission, guarded against an approval changing during a provider refresh and surfaced rejection reasons. Hardened variable, footer and international prefix validation.
- Fixed Windows fixture cleanup, synchronized the spend-limit test with batch completion and separated eligible and opted-out inbox fixtures. Added live loopback browser coverage and a portable offline test runner. See the package-level test record and handoff.

See BlackSwan_5_5_Full_Changelog.pdf for the 5.2-5.5 history. The adjacent README.md is the original runtime manual. Some references there are to an earlier kit, not files included here.

## 24 December 2026 • Private review on 5.6.5

No published build, new version, database change or deployment.

- **Update Center and startup (1)** separate upload draft and current release, clarify pilot selection and global rollback, clear dialog credentials and guard against duplicate attempts. The Windows startup script change requires a separate build review.
- **Developer lab (12)** adds deterministic offline campaign, delivery, role and collaboration fixtures, browser regression tests and hosted login checks. Exclude tests/lab from application packaging.
- **Security and recovery (2, 3)** add device filtering, confirmation, rejected-session handling and owner snapshot health from the recent audit window.
- **Contacts and campaigns (4, 5)** add import diagnostics, masked contact comparison, list search, queue confirmation, combined-cap explanation and duplicate guards.
- **Inbox and reporting (6, 7)** add visit-only drafts and reusable replies, overdue alerts, guarded thread changes, UTC campaign comparisons, reply rates, CSV and printable summaries.
- **Clients, Team and navigation (8, 9, 10)** add client search, safer empty and stale views, access preview, keyboard controls, optional dark mode and reconnect notices.
- **Template builder (11)** improves preview, samples, validation and approval freshness. New variable and footer previews cannot be submitted through the current contract.

See HANDOFF.txt, TEST_RESULTS.md, SERVER_REQUESTS.md and docs/DESKTOP_CHECKLIST.md. Scheduling, staff collaboration and performance examples remain isolated in tests.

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


## 24 December 2026 • Issue 6 isolated integration

The hosted server adds actor-bound release outcomes, session revocation and access revisions, checked snapshots, opt-in remote pruning and owner alerts. Client workspaces add consent confirmation, duplicate import guards, column selection, tags, previews, exclusions, scheduled batches, separate one-time reminders, team chat controls, encrypted drafts, workload metrics, private summaries and template parameters. The hosted interface exposes these capabilities through existing navigation. No change to the Windows shell, updater trust code, production version, infrastructure or deployed data. See the review package API_CONTRACTS.md and IMPLEMENTATION_STATUS.md for restrictions and test boundaries. The original desktop handoff files in this tree describe the incoming revision.

## Shared review #7 — hosted campaign and inbox changes
- CSV, pasted rows and Sheet1 A/B import optional names. Nonblank names update by normalized phone. Contact CSV includes name as column B. Chat labels prefer imported names.
- Default ar for manual campaigns and new templates. Saved template languages preserved.
- Named batches reuse waves. Preview exclusions before limits. Keep campaign uniqueness and suppression. Cross-campaign exclusion defaults on for new UI forms and covers saved non-demo campaigns for the same sender, including reserved and uncertain jobs. Existing jobs unchanged.
- Campaigns now shows batch history with creator, current membership, acceptance and delivery. Legacy creator unavailable.
- Visible inbox polls for changes every five seconds. Pending template checks now also run on entry and focus with bounded waits. Preserve drafts.
- Employee presets use existing permissions. Samer employee targets the accessible workspace named samer. See docs/SERVER_HANDOFF_7.txt.

## 26 December 2026 · Server reconciliation for PR #8, review only

Applied on issue #6 through Patch 05. Shared routes retain form context, permissions,
consent, operation IDs and preview fingerprints. For CSV and XLSX, select the phone
column and opt into names from B, or A when phones are elsewhere. Pasted rows accept
phone first or a name-first header. A fresh incoming message keeps typed reply text and
requires an edit before sending. Reminders require an explicit choice to clear the
other-campaign exclusion. See the outer review handoff for tests and remaining gates.

## R4 combined integration proposal

Includes R3.1 read boundaries, R3 review amendments, Windows fixtures and campaign button actions through the shared dispatch ledger. No deployment.

## Hosted R4 review follow-up
Restrict undated approvals to pending submissions without a clock and invalidate in-flight polls on repeated accepted webhook
events, including on legacy drafts. Block automatic replies on undated taps. Test
Graph v24.0 mock routes and ordering. Wait for background counts before intercepting
campaign preview requests in the browser test. No Windows or trust changes.

## 31 December 2026 | Security Center notifications
Owner alerts now open in a compact, scrollable disclosure. The badge counts
unread items in the latest 30 non-dismissed entries. Read and dismiss actions
return to the expanded panel. No changes to permissions or stored alert state.
