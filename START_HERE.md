# 5.6.5 candidate | Read docs/565.txt first for current instructions. Older release procedures below are historical.

# Management Suite | Hosted 5.6.3 and Windows 5.6.3 to 5.6.4

Read AGENTS.md and docs/SUITE.txt first. Use rollout/suite/test.sh and the versioned Windows packers. The sections below, root Prepare-Installer.cmd, templates and rollout/host describe the old release only. Never ship those old templates.

# BlackSwan Team 5.6.1 | Security Center and central desktop updates

Private developer release candidate · 22 December 2026

This build merges the earlier 5.6 security pilot into the Team 5.6 Update Center while preserving the Team 5.5 handoff and empty client list. Read deploy/SECURITY.md before staging. No live Hostinger changes or Meta messages were made.

## What to do first

1. Keep this archive private. Read AGENTS.md, docs/DEVELOPMENT.md and docs/TESTS.md. The older PDFs and docs/legacy55 describe the original snapshot. Use this guide for 5.6.1. The file in release/ is the original 5.5 installer used as a build dependency.
2. The separate Pilot Setup EXE was made with a disposable test key. Use only on an isolated Windows VM with an isolated test server. It defaults to the company domain, so isolate DNS and networking before starting it. It cannot receive updates signed with your future key. Do not distribute that pilot to employees.
3. Prepare the owner-keyed installer using the steps below. Keep signing and server administration separate. Use a different key and domain environment for staging. If testing the company hostname, use isolated DNS and a trusted staging certificate confined to a VM. Never route test traffic to production.
4. Validate the Windows test checklist and reconcile the source with the actual VPS. Deployment requires separate owner authorization. Only the owner-prepared installer is for staff after approval.

## One-time offline signing setup

On a trusted offline Windows signing PC, install Node.js 24 beforehand, verify the private archive against the retained checksum and extract it. Use an encrypted non-synced drive with access restricted to the release signer. Double-click Prepare-Installer.cmd and enter an absolute folder outside this kit, for example D:\BlackSwanSigning. Alternatively, from the root run

    node tools/prepare.mjs "D:\BlackSwanSigning"

If a Team 5.6.0 release key already exists, select its original private signing directory. Creating a different key would strand previously enrolled PCs. For a new signing identity, the first run creates an Ed25519 pair and prepares the signed 5.6.1 desktop and installer from the supplied build template. No compiler or Internet access is needed for this step. It will not overwrite existing outputs or intentionally replace an existing key pair. Reuse this pair for all future releases. The private PEM is unencrypted at file level. Protect the drive, restrict its ACL and maintain a second encrypted offline backup. Never upload this folder or the private PEM to the server, chat, email, repository or employee desktops. Losing the key requires a new trust enrollment.

| From your signing folder | Destination |
| --- | --- |
| update-private.pem | Offline signer only |
| update-public.pem | Approved host operator. The same public verification key is already embedded in the desktop. |
| out/BlackSwan-Team-Setup-5.6.1.exe | One-time Windows installer for new PCs and 5.5 upgrades after the pilot |
| out/BlackSwanTeam-5.6.1.exe | Initial desktop release for the Update Center. Keep a secure copy for rollback. |

The package uses application-level Ed25519 signatures. It does not include a Microsoft Authenticode certificate. Applying Authenticode to a desktop after signing it here will change the signed bytes. For a publisher signature on the outer installer, sign that finished wrapper separately with your organization’s certificate and run the installer tests again.

## First deployment

Use deploy/SECURITY.md and docs/DEVELOPMENT.md. Restrict access during initial owner enrollment. Pre-MFA sessions require sign-in and enrollment once. Approved staff need a browser approval and an authenticator. Before sending, the owner must set a positive estimated message cost in Security Center. The operator deploys the seven server files only and provisions the public key. Verify the server reports BlackSwan-Team/5.6. Do not deploy by running the older Linux pilot installer. The server change and installing a desktop are separate operations.

Enroll the owner authenticator first, save the eight recovery codes offline and verify Security Center access. Under Team, edit an administrator and enable Manage desktop releases. The owner already has access. Employee roles never get publishing rights. Use Update Center to upload and publish the initial signed desktop 5.6.1 first. This records a rollback target and establishes the current version. Only then roll out the matching owner-prepared setup to pilot PCs. Close 5.5 first. Use a writable per-user installation, WebView2 Runtime, .NET Framework 4.8 and 64-bit Windows. The existing team address is preserved or provisioned on clean profiles. Conflicting addresses or local-only workspaces stop installation for owner review.

## Future publishing

1. For a hosted UI, server rule or API-only change, test and deploy the server code through the normal review process. Skip the Windows build unless local or desktop behavior is affected.
2. For a Windows change, build a strictly higher version using tools/build.ps1 on an approved Windows build PC. Transfer the reviewed Desktop.template to the offline signer. From the signing folder run the following with your own paths.

       node "C:\Kit\tools\sign.mjs" sign "D:\ReviewedBuild\Desktop.template"
       node "C:\Kit\tools\sign.mjs" verify "out\BlackSwanTeam-5.6.2.exe"

3. Transfer just the verified signed application EXE to the authorized administrator. In Update Center select or drop it, enter the exact version, release notes and changelog, and select Optional or Mandatory. Click Upload and validate. Review the version, SHA-256 and policy. Upload alone does not offer it to employees.
4. Enter a fresh six-digit authenticator code, click Publish Update and confirm. Connected 5.6 desktops check on their next launch. Mandatory downloads begin automatically. Optional ones can be postponed. Refresh Device status to review reports. An offline PC cannot report or install until it reconnects.
5. Use a fresh code for each withdrawal or rollback. Withdraw Update stops new offers. To restore an earlier published build for already upgraded PCs, follow docs/ROLLBACK.md. Only use a previous signed release and a specific offline rollback approval.

See docs/TESTS.md for actual evidence and remaining limits. The original teammate handoff is separate from the staff installer.
