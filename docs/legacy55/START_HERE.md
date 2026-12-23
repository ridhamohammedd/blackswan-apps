# BlackSwan Master Developer Package
Private engineering snapshot | 22 December 2026 | Team 5.5

## First ten minutes
1. Extract the entire ZIP into a writable private folder. Keep this original archive unchanged for comparison. Only share it with trusted maintainers. For ordinary staff, send only release/BlackSwan_Team_Setup_5_5.exe and provision their own team account.
2. Read docs/BlackSwan_Developer_Handoff_5.5.pdf. Pages 1-3 explain day-to-day use and access. Pages 4-8 cover infrastructure, updates and recovery. The newer installer instructions below supersede manual setup on fresh PCs. docs/BlackSwan_5_5_Full_Changelog.pdf covers earlier releases.
3. Install Node.js 24 (tested with 24.24.0). Open a terminal in the extracted folder. Run node tests/smoke.mjs and then node tools/dev.mjs. Open the printed 127.0.0.1 URL. Create a disposable local owner. This does not give access to the hosted server. Stop with Ctrl+C.
4. Read docs/DEVELOPMENT.md before building. For an AI, attach the extracted source and AGENTS.md if its environment cannot open ZIP or EXE files. No other chat history is required for the documented baseline.
5. Set up a private Git repository for the team. Keep one authoritative branch, record deployed commit IDs and exchange reviewed commits instead of passing new ZIPs back and forth. A ZIP cannot pick up future changes.

## Prompt for your teammate's ChatGPT
Read START_HERE.md, AGENTS.md, docs/CHANGES.md and docs/DEVELOPMENT.md. Inspect the relevant files before editing. Explain which code controls my request, run the baseline test locally, implement the requested change on a branch and add a regression test. Report the exact changes, any limits, tests and how to roll back. Stay offline from production unless separately authorized. My requested change is [describe it here].

## Access and limits
This package includes proprietary code and private deployment addresses. No private credentials, live databases, owner setup, session files, or signing keys are supplied. The owner must grant repository, application, server, DNS and Meta permissions separately. The client had no confirmed Meta integration at handoff. This is not a disaster recovery backup.

The original Windows 5.5 launcher source, private update tooling, full Git history and a fresh live server export were unavailable. The exact team installer is preserved. The server baseline was reconstructed from its verified 5.5 modules and the documented one-line deployment change. Compare hashes before deployment. See docs/DEVELOPMENT.md for precise build scope.

