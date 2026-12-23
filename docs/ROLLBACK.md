# Recovery | Team 5.6.1

## Stop offering an update

Enter a fresh authenticator code, select Withdraw Update and confirm. This removes the active offer, preserves its history and file, and leaves installed copies alone. A download is checked again before handoff. A previously verified installation already handed to the local helper may complete.

## Roll back installed desktops

The original version must have been published through this Update Center. Keep the corresponding signed desktop file. From the private signing directory, approve one exact version pair and target checksum. For example, to recover from 5.6.2 to 5.6.1, run

    node "C:\Kit\tools\sign.mjs" rollback 5.6.2 "out\BlackSwanTeam-5.6.1.exe"

Give the resulting approval string to the authorized release manager privately. In Update Center choose the archived 5.6.1 release, expand Roll back to this release, paste the approval, provide a fresh authenticator code and confirm. Verify both versions first. The rollback is mandatory on the next matching launch. A token is reusable for that exact version pair and target digest, so restrict its distribution. Other newer versions will not downgrade using this authorization. Clients below the restored version may receive it as a normal upgrade. Use a higher signed repair release when multiple newer versions need the fix. Never rename a prior EXE and claim it is newer.

## Local installation failures

The client uses a random temporary download, rejects incomplete or changed bytes and validates the active offer again. Failed downloads are discarded. Retry starts from zero. A separate helper verifies the installed app, waits for its window to exit, copies and checks the replacement beside the existing executable and retains the previous verified EXE before switching. The new launcher acknowledges initial successful WebView navigation. A launch failure or readiness timeout triggers an attempt to restore and restart the previous application. This checks initial startup, not the health of every hosted feature. Check update-error.txt in the local app state directory and the device dashboard. Sudden power loss, locked files, security software or a full disk may require operator recovery. Keep regular backups. Do not delete local app state, browser storage or a queued campaign database.

Do not run a different signing key against a working fleet. For a pilot-key installation, use a separate Windows profile or clean VM for production enrollment. If the release key is lost or compromised, withdraw publication and arrange an out-of-band, owner-approved installer after validating the replacement key.

## Server rollback

During a separately authorized quiet window, halt new sends, wait for active batches, preserve the current database and release store and stop the service. Keep access restricted to trusted operators. Returning to an older server without MFA disables device checks, release step-up and quota enforcement. Do not expose that version to employees. Invalidate sessions during an approved emergency recovery and prioritize a forward fix. Restore the former code directory and its service configuration only in isolation. The new tables are additive. Rehearse the reverse change on an isolated copy first. An original 5.5 host cannot provide the 5.6 update protocol. Keep 5.5 desktop access available for emergencies or restore a known good 5.6 host. Recheck login, client scope, opt-outs and pending jobs before reopening.

A desktop rollback does not restore databases. Restore data only with separate authorization after assessing lost writes, checking the correct snapshot and matching data key, and reconciling Meta delivery records. The offline restore utility takes a snapshot path and --server-stopped in the intended state directory. This flag does not stop a running service. Restore the matching releases directory independently. Keep production credentials, signing secrets and customer records out of reports.
