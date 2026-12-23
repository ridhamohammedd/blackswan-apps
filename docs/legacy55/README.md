# BlackSwan WhatsApp Marketing 5.5

## Open on Windows

1. In 5.4, use History → Back up now with the owner account. Keep the backup and the original credential.key separately. Close all previous versions before starting 5.5. Run this build from a permanent folder where your Windows account can write files.
2. Run Blackswan_WhatsApp_Marketing_5_5.exe on 64-bit Windows with Microsoft Edge WebView2 Runtime installed. The app uses the same Windows user data folder, %LOCALAPPDATA%\BlackSwan\WhatsAppCampaigns. It extracts the new app into its own runtime-5-5-unified folder. The Windows build is unsigned.
3. Sign in with the existing account. On a new local installation choose the first owner's username and a password of at least 12 characters. A user with a temporary password must change it first. Choose Remember this PC to stay signed in for up to 30 days. Leave it clear on shared PCs. Sign out to erase this session. The swan animation appears each time you start the desktop app.
4. One assigned client opens automatically. With multiple clients, choose a card. The Clients tab reopens the grid when granted. The top right shows name, role and assignments. Hover over a shortened list to see all names. If this PC connects to a shared team server, upgrade the host too. Only a signed-in owner can change the team server. See below for setup.

## Campaign settings and follow-up waves

1. Open Campaigns and choose **Campaign settings** beside a live campaign. Existing recipients from earlier releases are grouped into Wave 1. The campaign keeps the same WhatsApp template, client, sender and reporting history.
2. Under New wave, select **All sources** or a specific contact source. The source is the consent source saved when the admin first imported a phone number. Importing an existing number again keeps its original source. Select Oldest first or Newest first and set a limit. Zero selects every eligible number in that source.
3. Check the audience preview. Contacts already in a queue are excluded by default. If the first campaign queued the entire list but sent only part of it, select **Include pending contacts from earlier waves** to transfer untouched numbers. The original queue no longer contains those numbers. If the entire list was already attempted, an admin needs to import additional opted-in contacts before another wave can be sent.
4. Choose **Queue wave 2**. No messages go out yet. In Wave history, open **Send batch** beside Wave 2, check the batch size and type SEND to confirm. Each batch draws only from its own wave. Repeat for further waves. Admins can see the wave number in the campaign CSV.

For example, if you queue 200 out of 1,000 contacts in the first wave, choosing All sources and a limit of 200 in the next wave picks up to 200 other numbers. If you queued all 1,000 but sent only 200, enable the pending option to move up to 200 untouched numbers. A number already attempted, even if rejected or uncertain, is excluded. Opted-out numbers are always excluded. This protection applies to the same campaign and client. A separate campaign, test send or manual chat reply is independent.

## Owner-only server connection

Start BlackSwan on the workstation and sign in as its local owner. On a new PC, the owner should complete the initial setup before handing the PC to a teammate. Open Settings → Team server. Enter the HTTPS origin and save. The local session closes when switching to a hosted server. Use the team account to sign in there.

On a connected desktop, the hosted owner can open Settings → Team server → Sign in on this PC. Enter the local owner's credentials before changing the address. If the server is unreachable, choose Sign in on this PC after the connection failure. Saving a blank address returns to local data. Administrators and employees cannot change the workstation address, even if their Settings tab is enabled. A previously connected PC with no local owner must be provisioned with its private owner setup file by the owner before local access is available.

## Desktop updates for the future team server

Install manually if your team has no update feed. A 5.4 desktop can also receive this release through a configured feed. Once the HTTPS server is connected, each 5.5 desktop checks for a published release at startup. A newer signed version appears under the swan. Choose Download & install for a progress bar, verification, automatic installation and restart. Later continues to the current version. The original file path and shortcuts stay the same even if the filename includes an older version number. A valid remembered session resumes after restart. Otherwise sign in again.

### One-time owner setup

1. Configure the team host as described under Live WhatsApp chats and receipts. Windows clients need WebView2, Windows PowerShell and write access to the folder holding the executable. This updater targets workstations. Upgrade the host separately.
2. On a trusted signing computer with Node.js 24, copy release.mjs from this kit to a private folder. Open a terminal there and run `node release.mjs init` once. Back up update-private.pem securely offline. Never put that file on the server or team PCs. Restrict access to the signing account.
3. Copy **only update-public.pem** through a trusted channel to the host's working directory and to the BlackSwan data folder on each workstation, next to team-server-address.txt. The Windows data folder is %LOCALAPPDATA%\BlackSwan\WhatsAppCampaigns. If absent, the public key must be installed before the first update can be verified. The server uses the same public key.
4. Keep the same key pair for future releases. The published binary and release notes are available to anyone who can reach the update endpoints. Do not include account data, secrets or confidential notes. Keep the signing directory separate from the host.

### Publish each new release

1. Build and test a higher version as described in DEVELOPMENT.md. The following example assumes a future 5.6.0 Windows build. In the signing folder run `node release.mjs stage "C:\Builds\Blackswan_WhatsApp_Marketing_5_6.exe" 5.6.0 "Inbox and campaign improvements"`.
2. Transfer the new checksum-named .exe first, then release.json from releases into the server's releases folder under its working directory. Keep the currently published package until the new version has been published. Allow the HTTPS proxy to serve the package without changing its contents.
3. Sign in to the hosted app as owner, select Settings → Desktop updates, check the version and notes, then choose Publish update. The app verifies the staged release. Withdraw update stops future checks from offering that version. No deployment happens in the middle of a session.
4. Pilot on one Windows workstation before broad rollout. Check remembered and ordinary login. Desktop installation verifies the signed release, SHA-256 checksum and Windows version metadata. It closes the existing window, replaces the executable with a backup and waits for the new backend to start. If startup fails it attempts to restore the old executable. Keep a separate backup. This process cannot automatically reverse database migrations.
5. For a failed update check write access, connectivity, version numbers and the installed public key. Look in the data folder for update-error.txt or last-update-error.txt. Windows application control may require your IT administrator to approve the release. Use a verified manual upgrade when automatic installation is unavailable.

## Try the demo without sending messages

Open Default, or the original default client if renamed. In Campaigns open Weekend coffee offer. Its eight fictional recipients show 8 sent, 7 received, 5 read and 3 answered. Select a name in WhatsApp chats. You can mark inbound messages as read and try a local reply in any demo chat that has a customer response.

Choose Delete and then Confirm delete in Campaigns. Deleting the demo removes its chats. Use Add demo campaign to restore it or add a demo to another client. Demo recipients are separate from contacts, sending and card totals. Deleting a live campaign removes its queue and campaign record while retaining the conversation history. It cannot retract a sent message. The demo is available to everyone who can monitor that client.

## Clients and permissions

- Use Team → Create team account or Edit access → Top navigation. Check Clients, Settings, Team, History and Profile separately. New accounts start with these five tabs off. The owner retains full access. Review employee grants after upgrading. Existing admins retain their previous tabs and access to all clients. New admins can be limited to specific clients or given all current and future clients.
- Employees granted Team see a directory of teammates who share a client. Granting History to a non-owner shows only that person's recent activity. Full audit history, backups and publishing remain owner functions. Admins with Team can manage employees within their scope. Required first-login password changes remain available even when Profile is hidden.
- Only admins and the owner can import or export contacts or download recipient CSVs. Export contacts includes phone number, consent source and opt-out status. Import expects one phone column. Never reimport opted-out contacts as eligible recipients. The employee opt-out permission only allows blocking future sends.
- In WhatsApp chats, use All, Read, Unread or Unanswered. The newest activity appears first. Read includes threads with no unread inbound messages. Unanswered means an incoming message still needs a direct team response. Marking it read leaves it unanswered. A later campaign broadcast also leaves it unanswered. Filters work within an open campaign too.
- Campaign history and the template list have separate name searches and show newest first. Older records without a saved creation date are marked Earlier version and ordered by creation ID.

- The owner can add clients. In Team → Edit access the owner can grant Add clients to specific accounts, including administrators. A permitted user can use the plus card or Settings → Add client. Enable Settings as well as Add clients. An employee who creates a client gets access to it automatically.
- The owner and admins can edit a client's name, contact details and Instagram and Facebook page addresses in Settings. Use full HTTPS page links. Everyone assigned to the client can open saved links from its header. Clear the fields to remove them.
- Admins and the owner can delete campaigns. Employees need Delete campaigns and dashboard access. Grant Create campaigns and send messages to allow replies and sending. Staff only see clients assigned to them.
- The owner can filter History by user and action, separately or together. Reset clears filters. Times use UTC.
- The interface stays English. Customer messages, client names and the language code of an existing WhatsApp template stay as entered. New templates default to en.

## Templates and campaign results

In Templates, enter the name, language and message. Optionally select an image, then choose Add button for each quick reply or static HTTPS website. Use distinct labels. Keep the two types grouped. This editor allows up to ten actions with up to two website links. Choose Submit to Meta once to create and submit the template. Configure the client’s Meta credentials first, including WhatsApp Business Account ID and a token with template management access. Image headers also require the Meta app ID. A pending submission is labeled Under review. Approved templates show Accepted. Rejected, disabled and paused states remain visible. The open list checks pending reviews in small groups. Use Refresh status for a specific template. A failed submission keeps an editable local copy. If confirmation was lost, check WhatsApp Manager before retrying to avoid duplicates. Actual template acceptance depends on Meta. Use an approved template when sending.

Import only opted-in contacts. Creating a campaign queues its contacts. Sending requires a separate batch confirmation. Each live campaign row counts distinct recipients. Sent uses the sent, delivered or read receipt. Received means delivered or read. Read requires the read receipt. Answered counts recipients whose incoming message references the campaign or is attributed to it through their most recent outgoing thread. Without a quoted message, attribution is approximate. API acceptance alone is shown as awaiting a receipt. Select CSV for recipient-level results.

Client cards count campaigns with pending or sending jobs, incoming messages not marked read, incoming messages without a later team reply from this app, and all confirmed live outbound messages. Refresh to see updated activity. Mark as read updates the team's local inbox. It does not send a read receipt to the customer.

## Live WhatsApp chats and receipts

Incoming messages and delivery updates require a public HTTPS team host and Meta webhooks. Keep the host running. Version 5.2 only recorded campaign send attempts and message IDs. This update cannot import past WhatsApp conversations or receipts that were never recorded. It shows messages sent through this app and messages received through the webhook. The campaign filter selects recipients and displays their full recorded threads. An external template may show its name when its original text is unavailable. Media is retrieved on demand when Meta still serves it, up to 20 MB per item. For other content, configure the client's External inbox URL.

1. Set up the owner locally on the host and close the desktop app. Keep the original data folder and credential.key under the same Windows account. Configure an HTTPS reverse proxy for the public origin, preserving the Host header and forwarding to 127.0.0.1 on port 8788. Keep that local port private.
2. In the host process environment, set BLACKSWAN_PUBLIC_URL to the HTTPS origin. Set BLACKSWAN_DATA_KEY to the Base64 encoding of the existing 32-byte credential.key. Optionally set BLACKSWAN_BACKUP_DIR to a protected backup location. Do not include credentials in shared files.
3. Set BLACKSWAN_WEBHOOK_VERIFY_TOKEN to a private verification value you choose and BLACKSWAN_META_APP_SECRET to the Meta app secret. This release uses one Meta app per server. Client phone number IDs must be unique.
4. Run Blackswan_WhatsApp_Marketing_5_5.exe --server under the host account. The host must remain running. As local owner, save the same HTTPS address under Settings → Team server on each workstation. Use a separate workstation or browser to access the hosted dashboard.
5. In each client's Settings, enter the Graph API version, Phone number ID, WhatsApp Business Account ID and access token. Supply the Meta app ID for template images. Use a supported version for your Meta app.
6. In Meta configure the callback to your HTTPS origin followed by /webhook, use the same verification token and subscribe the business accounts to messages and message_template_status_update. The server checks notification signatures and routes events by Phone number ID. Test with an opted-in contact before sending a campaign. The app allows a free-text response for 24 hours after the latest incoming message.

## Restore

Stop BlackSwan and its server first. Keep a separate backup of credential.key. From the folder containing the executable run the following command with the actual snapshot directory.

    Blackswan_WhatsApp_Marketing_5_5.exe --restore "C:\path\to\snapshot-folder" --server-stopped

The previous data folder is preserved under a separate name. Sign in again after a restore.
