# Daily workflow
Both developers enable personal GitHub 2FA and independently authorize only this private repo. Read CURRENT_STATE.md, related issues, open PRs and pending changes. Start with a clean tree. Fetch origin, switch to develop, pull --ff-only and branch from it: feature/app/TASK-ID, feature/server/TASK-ID or fix/app/TASK-ID and fix/server/TASK-ID. Coordinate overlapping functions first.
Review a focused diff, run tests, update docs/CHANGES.md, commit and push only your branch. Open a PR into develop. Shared issues use the contract template. Request the other developer's review. Integration goes through release/VERSION to main after owner approval. No force pushes, direct stable edits, automatic deployment or unattended production actions. Read-only alerts and isolated CI tests may run automatically.
On Free private repos these rules are manual. Where the plan supports protection, require PR review, one independent approval, resolved discussions and block deletion and force pushes for main and develop. Do not upgrade billing automatically.
GitHub issues and PRs replace recurring ZIP exchanges. Use a task-specific plain-text handoff when necessary. Each session must fetch updates from [the shared queue](TASKS.md) and current GitHub branches. Notification delivery was tested in both directions on 23 December 2026. Alerts do not transfer chat history or authorize changes.

## Before review
Link the issue and record the base, latest commit, affected interfaces, tests and next action. Use [TESTING.md](TESTING.md) to reproduce CI failures. Check the latest PR commit for a successful Server and hosted UI run. A missing or cancelled run does not demonstrate a pass. Record Windows or release checks separately when needed. CI has no release authority.

## After integration
Update the linked issue with the accepted commit and any follow-up verification. Refresh [CURRENT_STATE.md](CURRENT_STATE.md) when the baseline, deployment status or next cross-team action changes. Distinguish reported production state from direct verification. Leave the issue open if an acceptance check remains outstanding.
