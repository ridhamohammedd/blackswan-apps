# BlackSwan contributor instructions
Read START_HERE.md and docs/DEVELOPMENT.md before editing. Treat 5.5 as a dated baseline. Ask the project owner for a newer commit or server hashes if drift is possible. This folder gives no authority to access accounts, deploy, send messages or change production data.

1. Identify the requested change and layer. The live UI and API come from server/. The original Windows desktop is a compiled binary inside release/. The installer is installer/Setup.cs. desktop/ is an adapted development launcher.
2. Work on a private branch. Never read production keys, browser sessions or customer databases for tests. Use synthetic records and a disposable local account. Do not send WhatsApp messages or import real contacts.
3. Preserve server-side authorization, client assignments, profile_id checks, session and CSRF checks, consent, opt-outs, duplicate prevention and webhook signature verification. Keep startup free of demo clients. Never publish secrets in logs, releases or test data.
4. Run node tests/smoke.mjs from the root. Add relevant regression tests. For Windows changes run tools/build.ps1 on an approved Windows machine. Test the UI separately. Record which checks were actually run.
5. Summarize changes, unresolved issues, rollback steps, affected files and tests. Update docs/CHANGES.md. Produce a patch or commit for owner review. Reconcile concurrent edits before any deployment. A signed update, changes to roles and live sends all need separate authorization.

