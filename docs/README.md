# BlackSwan Team 5.6.1

## Windows setup and connection

Use the owner-prepared Team Setup on 64-bit Windows with Microsoft Edge WebView2. Close the existing app first. Clean profiles receive the company server address. Existing connections must match. An existing local-only profile stays untouched until its local owner selects the team address in Settings. The connected app uses the hosted accounts and client workspaces. Local mode remains separate.

The original per-user data and WebView directories are retained. Remember this PC is for trusted personal workstations. Expired or revoked sessions still require login. A single assigned client can open directly. Multiple assignments show the client grid.

## Campaign settings and follow-up waves

1. Open Campaigns and choose **Campaign settings** beside a live campaign. Existing recipients from earlier releases are grouped into Wave 1. The campaign keeps the same WhatsApp template, client, sender and reporting history.
2. Under New wave, select **All sources** or a specific contact source. The source is the consent source saved when the admin first imported a phone number. Importing an existing number again keeps its original source. Select Oldest first or Newest first and set a limit. Zero selects every eligible number in that source.
3. Check the audience preview. Contacts already in a queue are excluded by default. If the first campaign queued the entire list but sent only part of it, select **Include pending contacts from earlier waves** to transfer untouched numbers. The original queue no longer contains those numbers. If the entire list was already attempted, an admin needs to import additional opted-in contacts before another wave can be sent.
4. Choose **Queue wave 2**. No messages go out yet. In Wave history, open **Send batch** beside Wave 2, check the batch size and type SEND to confirm. Each batch draws only from its own wave. Repeat for further waves. Admins can see the wave number in the campaign CSV.

For example, if you queue 200 out of 1,000 contacts in the first wave, choosing All sources and a limit of 200 in the next wave picks up to 200 other numbers. If you queued all 1,000 but sent only 200, enable the pending option to move up to 200 untouched numbers. A number already attempted, even if rejected or uncertain, is excluded. Opted-out numbers are always excluded. This protection applies to the same campaign and client. A separate campaign, test send or manual chat reply is independent.

## Owner-only server connection

Start BlackSwan on the workstation and sign in as its local owner. On a new PC, the owner should complete the initial setup before handing the PC to a teammate. Open Settings → Team server. Enter the HTTPS origin and save. The local session closes when switching to a hosted server. Use the team account to sign in there.

On a connected desktop, the hosted owner can open Settings → Team server → Sign in on this PC. Enter the local owner's credentials before changing the address. If the server is unreachable, choose Sign in on this PC after the connection failure. Saving a blank address returns to local data. Administrators and employees cannot change the workstation address, even if their Settings tab is enabled. A previously connected PC with no local owner must be provisioned with its private owner setup file by the owner before local access is available.

## Automatic updates

At launch the connected desktop checks the company server. A required update downloads automatically. Optional releases offer Later. After validation the desktop restarts. Never manually replace runtime files or move the installed EXE away from its installation directory. If a download fails, check the connection and use Try again. After a failed installation the client attempts to restore the prior version. Report recurring errors to the owner.

The team receives the PC name, a per-installation identifier, installed and target versions, rollout state and the last report time. The Update Center is available only to the owner and administrators with an explicit grant. See the developer kit for offline signing and publishing.

## Try the demo without sending messages

For a synthetic test workspace only, use Add demo campaign if the demo is absent. No client is generated automatically. In Campaigns open Weekend coffee offer. Its eight fictional recipients show 8 sent, 7 received, 5 read and 3 answered. Select a name in WhatsApp chats. You can mark inbound messages as read and try a local reply in any demo chat that has a customer response.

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

The shared Hostinger service is maintained separately. See the private developer guide before changes. Use the existing team address on connected workstations. One Meta app per host and unique sender IDs per client are required.

1. In each client's Settings, enter the Graph API version, Phone number ID, WhatsApp Business Account ID and access token. Supply the Meta app ID for template images. Use a supported version for your Meta app.
2. In Meta configure the callback to your HTTPS origin followed by /webhook, use the same verification token and subscribe the business accounts to messages and message_template_status_update. The server checks notification signatures and routes events by Phone number ID. Test with an opted-in contact before sending a campaign. The app allows a free-text response for 24 hours after the latest incoming message.

## Restore

Stop BlackSwan and its server first. Keep a separate backup of credential.key. From the folder containing the executable run the following command with the actual snapshot directory.

    BlackSwanTeam.exe --restore "C:\path\to\snapshot-folder" --server-stopped

The previous data folder is preserved under a separate name. Sign in again after a restore.

## Hosted security in 5.6.1

After the server upgrade, sign in once with your existing password. Staff should name the browser and confirm the displayed reference with the owner through a separate trusted channel. After approval, sign in again in the same browser. Add the private setup key to a time-based authenticator, enter six digits and store your eight recovery codes offline. Never send a code or setup key to support. An unused recovery code can replace the authenticator at sign-in. A remembered session needs the approved browser cookie. A new browser or cleared cookies require a new approval.

The owner can use Security Center to approve or revoke browsers, reset staff factors after verifying identity, end sessions, suspend staff, pause sends, review alerts and approve large campaigns. The owner must set a positive estimated US cents per attempt before hosted sending. A failed dispatch can consume budget. The figures are estimates, independent of provider invoices. A queued wave awaiting approval needs a manual retry after approval. Stopping sends cannot recall a request already accepted by the provider.

The owner and administrators expressly granted Manage desktop releases can use Update Center. Publishing, withdrawing and rolling back each need an unused six-digit code. Wait for the next code if you just signed in. Installation reports are separate from approved browser sessions.

## Bundled authentication notices

BlackSwan 5.6 bundled authentication components
OTPAuth 9.6.0 (https://github.com/hectorm/otpauth)
# The MIT License (MIT)

Copyright © Héctor Molinero Fernández

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

@noble/hashes
The MIT License (MIT)

Copyright (c) 2022 Paul Miller (https://paulmillr.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.