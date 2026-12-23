# Engineering guide | Team 5.6.1

## Architecture

The installed WinForms application uses WebView2 and a local Node process. An owner-prepared setup installs BlackSwanTeam.exe under %LOCALAPPDATA%\Programs\BlackSwan Team. State stays in %LOCALAPPDATA%\BlackSwan\WhatsAppCampaigns, including desktop-webview, the saved server address, credential.key, preferences and databases. The launcher extracts each build under runtime-team-MAJOR-MINOR-PATCH. The known legacy 5.5 installation is preserved. Existing matching old shortcuts are relinked. Do not open the old binary manually. No Windows admin permission is normally necessary.

The new build uses the supplied adapted C# launcher. The original 5.5 C# source remains unavailable. The original 5.5 installer is retained for its pinned Windows Node, Node license and WebView2 loader resources. It is not the current release. The recovered third-party binaries are dependencies, not editable BlackSwan source.

| Component | Scope |
| --- | --- |
| server/app.mjs | Team permissions, session and CSRF verification, workflow dispatch, signed update checks, splash, progress, webhook and existing account UI |
| server/dashboard.mjs | Existing client-specific data, campaign waves, inbox and outbound jobs. Exposes activity so local handoff can refuse while busy. |
| server/updates.mjs | Hosted Update Center, validated release storage, policy, history, device reports and live feed |
| server/trust.mjs | Shared version rules, executable identity, checksum, Ed25519 and rollback verification |
| server/client.mjs | Check-in, download and verification, detached Windows replacement, readiness and recovery |
| server/restore.mjs and brand.png | Original offline restoration and server brand |
| desktop/ and installer/ | Launcher, WebView2 lifecycle, restart acknowledgment, setup wrapper, connection and shortcuts |
| tools/ | Windows build, owner preparation, developer signing and isolated local runner |

The private Windows build templates contain no owner keys. Signing fills fixed-length slots in a versioned PE resource. The signature covers the product, version, size and SHA-256 computed with only the signature slot normalized. The signer verifies the final file, then updates the setup wrapper's pinned application hash. The hosted server verifies the x64 PE identity, version fields, embedded key and signature. The client verifies the offer and matches the exact final SHA-256, size, normalized hash and embedded signature before handing off. Release notes, announcement mode and publication timing are administrator-controlled server metadata carried over HTTPS. They are not authored by the offline signer. No uploaded program is executed on the host.

## Hosted service and state

Use the existing authenticated HTTPS origin https://app.blackswansystem.tech. The documented host runs Caddy forwarding to 127.0.0.1:8788 and systemd under the blackswan account. The working directory is /var/lib/blackswan. The Node entry point lives in /opt/blackswan. Preserve the actual environment, data key, service identity, DNS, certificate configuration and existing routes. deploy/ contains references only.

The three new SQLite tables in data/profiles.db are desktop_builds, desktop_events and desktop_fleet. The explicit updates grant lives in the existing users.cap array. No existing grant automatically enables this for admins. Upload, publish, withdrawal, rollback and rejected management actions are audited. Hosted release files are private to the service in releases/team-v1, outside the public root. Back up this separate directory and the public verification key along with existing database snapshots. The database snapshots do not contain the EXE files. No automatic release pruning is performed.

- GET /updates and /updates.js require owner or explicitly granted admin access. Temporary accounts are excluded.
- POST /updates/upload uses a length-prefixed JSON header plus a binary body. It requires the exact session origin, CSRF header, current permission after receiving the body, valid signed desktop identity and a unique version and checksum. There is one upload at a time per process. The server buffers up to 160 MiB plus metadata in memory and verifies bytes before publication. Budget sufficient RAM and disk space. Set proxy limits above the expected application size.
- POST /updates/publish, /updates/withdraw and /updates/rollback require the same access, an unused authenticator code and a current release revision. The highest publication cannot be displaced by an older unsigned decision. Rollback requires a separate signed authorization.
- GET /desktop-release/v2 and its checksum-named EXE route are available before login for startup. Only the active release is served. Do not put secrets in the EXE or notes. The legacy endpoint returns 204 so 5.5 machines need a one-time new setup.
- POST /desktop-report accepts self-signed installation reports. Each client creates a local reporting identity distinct from release signing. A PC name, installation ID, versions, stage and timestamps are recorded. Devices are self-enrolled and self-reported, not independently attested. Reports cannot authorize publication. Never-connected, 5.5 and offline devices may be missing or stale. Protect the dashboard as internal inventory.

## Approved deployment plan

1. Follow deploy/SECURITY.md for operations, enrollment, backups, network restrictions and secrets. Confirm the actual deployed source hashes against the 5.5 handoff in docs/legacy55/SHA256SUMS.txt. Reconcile changes in private Git. Record the current live revision, unit, environment location, public key path, backups and rollback directory. Do not print credentials. Use a separate staging host with synthetic users and no real WhatsApp tokens.
2. Run the automated tests and native Windows checklist. Have the owner authorize deployment separately. Arrange a maintenance window with no active campaign batches, pending writes or operator changes. A server restart during a batch can interrupt it. Publishing a desktop release requires no service restart.
3. Secure an independently tested snapshot and matching data key. Retain a copy of the prior code, update feed and existing service configuration. Stage exactly the seven files under server/ together in a new root-controlled directory. Check hashes, Node 24 syntax and service readability. Do not deploy the entire ZIP, legacy installer or dev launcher into a web root.
4. Install only the verified public PEM at /etc/blackswan/update-public.pem, root controlled and readable by the service. Add BLACKSWAN_UPDATE_PUBLIC_KEY=/etc/blackswan/update-public.pem to the existing service environment. Keep the rest of the existing settings. The fallback public key path is update-public.pem in the working directory. No private release signing key belongs on the host.
5. During the approved pause, stop the service, preserve the existing code directory, switch the complete staged code directory into place and start the service. Reload systemd if the unit changed. Keep Caddy forwarding to the private listener. Confirm HTTPS, status marker BlackSwan-Team/5.6, no sample client, first enrollment and subsequent remembered account access, client isolation, backups, authorized Update Center access and a clean log.
6. Register and publish the signed initial 5.6.1 desktop before distributing the matching setup. Confirm one connected test workstation checks in before increasing scope. Prefer a separate staging origin for pilot versions because this release does not target subsets of employees. There is no automatic VPS deployment.

## Building and reviewing

Install Node 24, PowerShell 7, x64 .NET Framework 4.8 with its C# compiler, Windows Script Host and WebView2 on a Windows test VM. Run from the package root

    node tests/smoke.mjs
    ./tools/build.ps1 -Version 5.6.2

The script verifies both 5.5 dependency hashes, creates an isolated build folder, generates a new versioned app and installer template, compiles and checks shortcuts with disposable paths. Use the Desktop.template file as input to tools/sign.mjs. Never distribute a build template. For a future replacement installer the signer can run node PATH_TO_SIGN_MJS prepare PATH_TO_DESKTOP_TEMPLATE PATH_TO_SETUP_TEMPLATE from the private signer directory. Use fresh version numbers for changed bytes. Reusing a version can leave a stale runtime cache. Keep signing output separate from source. Server-only changes should be deployed on the server, without rebuilding desktops.

## Security merge

server/app.mjs handles cookie-bound sessions, TOTP enrollment, recovery codes, scoped device management, policy, audit, monitoring and owner actions. server/dashboard.mjs invokes the shared checks before live dispatch, including batch iterations, replies and test sends. Existing campaign uniqueness, opt-outs, queue claims, client selection and busy checks remain active. The approval threshold is cumulative over the campaign and keyed to the latest audience revision. The owner approves the audience and staff retries sending. Charging counts attempts, including failed provider calls. Phone masking affects chat labels only. It is separate from contact export permission.

The hosted migration adds sessions.device, devices, factors, recovery, controls, permits and charges to profiles.db as needed. It discards legacy unbound sessions. It leaves previously enrolled sessions subject to cookie, approval, account, maintenance and expiry checks. Device cookies are secure, host-only and browser-specific. TOTP secrets use AES-GCM with per-user associated data under the existing server data key. Recovery secrets are stored as hashes. Owner sign-in enrollment must occur under controlled access before broad availability. Local PC owner authentication stays separate.

The owner-only Security Center has no delegated admin grant. Update Center uses users.cap updates for expressly authorized admins plus owner access. It checks the current session and grant again after uploads. Publish, withdraw and rollback require TOTP and send audit notifications through the common event path. Rollback also requires offline authorization. Installation reporting and authenticated device approval are independent. The startup feed stays accessible before login on the permitted network. The legacy pilot publisher and feed were excluded.

OTPAuth 9.6.0 is bundled in server/app.mjs. Pinned build inputs and notices are under tools/otp. For an approved dependency refresh in that folder use npm ci and run

    node_modules/.bin/esbuild entry.js --platform=node --format=iife --global-name=OTP --bundle --minify --outfile=otp.inc

Replace the bundled var OTP block including the generated license comment. Retain createRequire, update notices and repeat the full suite. The server requires no npm installation. tests/clock.mjs advances the isolated test process clock only. Never preload test helpers in deployment.
