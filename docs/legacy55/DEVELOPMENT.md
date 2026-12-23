# Engineering guide

## Local workflow
Use Node 24.24.0 or a compatible current 24.x with node:sqlite. Only Node built-ins are needed. Run from the extracted root.
    node --check server/app.mjs
    node --check server/dashboard.mjs
    node --check server/restore.mjs
    node tests/smoke.mjs
    node tools/dev.mjs

The smoke test uses a unique temporary directory and a random loopback port. It checks the status marker, owner creation, login, empty grid, creation of a synthetic client and restoring the initial backup in a second empty directory. It does not test delivery, production recovery, Windows GUI or every role. The dev runner persists local data and its own key in scratch/. Stop before renaming scratch/ for a fresh start. No live credentials or real sends. Run tests only on reviewed source.

## Source map
- server/app.mjs defines the Node HTTP server, inline HTML and styling, client cards, access checks, SQLite users/sessions and audit, encrypted sender storage, snapshots, release routes and webhook entry. Start with /login, /clients, /add-client, /switch-client and /settings. The status endpoint returns BlackSwan-Team/5.5. An account with a single assigned client may open that client directly.
- server/dashboard.mjs contains openDashboards, per-client SQLite workspaces, dashboard UI and scripts, inbox, contacts, templates, campaigns and delivery jobs. Keep client context and sender IDs separate across requests. Test permissions on the server even when buttons are hidden.
- server/restore.mjs restores relative to its working directory. Only use offline on the intended data root. Follow the handoff PDF page 7. server/brand.png is the server image.
- Hosted changes normally require only a server rollout. The Windows desktop displays the hosted UI. Local-only users need new embedded resources for those same changes. Preserve the existing compatibility marker or coordinate a client upgrade before changing it.

## Windows rebuild
Use x64 Windows, PowerShell 7, .NET Framework 4.x csc.exe, Windows Script Host shortcut support and Edge WebView2. Review scripts and follow organizational policy for downloaded files. From an approved PowerShell 7 session run
    ./tools/build.ps1
For just the setup wrapper use ./tools/build.ps1 -SkipDesktop. Output goes in a fresh build/<id> folder. The build hash-checks the supplied installer, reads its standard55 resource, verifies the standard EXE and compiles the wrapper. The installer test invokes Install on a disposable folder and does not launch the real app. Unsigned outputs can differ byte-for-byte between builds.

- BlackSwanTeam.exe is the original standard 5.5 payload. SHA-256 0856AF4F2552C4833F81DBCA314BFB5E097637ACCAB67DBADEA1018A2933B7F0.
- TeamSetup.exe is a fresh build of installer/Setup.cs around that unchanged payload. Edit Origin there for a planned domain change. Use tests/Verify.cs to check the intended address. Changes to server/ are not included in this original payload. Alter the digest only after reviewing and approving a replacement binary. Build tooling pins both originals.
- BlackSwanDev.exe is a separate experimental launcher using desktop/ and the edited server/ files. Its embedded Node, license and WebView2 loader come from the verified original. It was compiled and resource-checked, not GUI-qualified. It is not the original 5.5 C# implementation. The adapted launcher uses a separate WhatsAppCampaigns-Dev55 folder, startup artwork and a distinct mutex. It delegates host discovery to the 5.5 Node startup flow. Do not ship it or use its server mode against production. For repeat builds use a fresh Windows test profile or new runtime cache suffix in both C# files because extraction skips existing files. Use a test VM for GUI testing.
- To reproduce the complete original desktop release pipeline, obtain the original 5.5 C# project, release.mjs and signing workflow from the original builder. Windows update signing and application publisher signing are separate. Do not replace missing signing keys with an arbitrary new pair.

## Installer behavior
The released setup installs under %LOCALAPPDATA%\Programs\BlackSwan Team 5.5 and writes https://app.blackswansystem.tech into %LOCALAPPDATA%\BlackSwan\WhatsAppCampaigns\team-server-address.txt for a clean profile. It creates Start menu and desktop links where permitted, then starts the app. Users enter their own credentials. Close running copies before installing. Different saved servers, local workspaces or mismatched installed builds require owner review. Do not discard data to force setup. There is no automated uninstaller. Preserve the shared state folder if removing only the launcher.

## Pre-deployment checklist
1. Compare SHA256SUMS.txt server entries with sha256sum output from /opt/blackswan. Stop and reconcile any drift. Keep original bytes and line endings. This is a reconstruction, not a live server pull. deploy/blackswan.service reproduces the observed unit. deploy/Caddyfile.example is only a minimal routing example. Preserve the actual live Caddy configuration and any fallback pages.
2. Test two synthetic clients, an employee assigned to just one and an admin without Add clients. Verify hidden and denied operations, per-client social links, card counts, sign-out, local reload, backup and restore. Verify no messages go out.
3. Obtain owner approval, pause activity, verify a recoverable snapshot and matching server key, then follow PDF pages 6-7. Stage only four server files. Never upload this archive, Windows binaries, scratch, environment or development tools into the public web root. Keep Node bound to loopback.
4. Validate public HTTPS and /blackswan-team-status, client isolation, login, backups and the Windows connection. Document the deployed revision. If schema changed, rolling code back alone may be unsafe.

## Git and integrity
Use git init in the extracted root if needed, review git status and stage only intended files. Keep release/ available privately for reproducible builds. SHA256SUMS.txt records the original packaged files except itself. It detects accidental changes, not malicious replacement. On Linux run sha256sum -c SHA256SUMS.txt before editing. Do not publish this archive or the infrastructure PDF.

