# Shared work queue

GitHub Issues holds the current owner, status and next action. These links query the live repository. They work across sessions without copying a board into chat.

| Queue | Use it to |
| --- | --- |
| [All open tasks](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aopen+sort%3Aupdated-desc) | Check active work before starting a new task. |
| [APP](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aopen+assignee%3Aridha-blackswan-app) · [SERVER](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aopen+assignee%3Aridhamohammedd) | Find work by responsible developer. |
| [Shared](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aopen+label%3Ashared) · [Unassigned](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aopen+no%3Aassignee) | Agree on the interface or choose an owner. |
| [Blocked](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aopen+label%3Ablocked) · [Ready for review](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aopen+label%3Aready-for-review) | Clear a dependency or review a linked PR. |
| [Open PRs](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/pulls) · [Completed tasks](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues?q=is%3Aissue+is%3Aclosed+reason%3Acompleted) | Check integration evidence and past decisions. |

## Daily use

1. [Choose a template](https://github.com/ridhamohammedd/blackswan-whatsapp-marketing/issues/new/choose). Use one issue per outcome. Record the acceptance checks, owner, baseline and dependencies. Label the scope `app`, `server` or `shared`. Use `testing`, `release` or `priority-high` when applicable.
2. Claim the issue before starting. Add a branch link and the next step. For shared work, agree on [the API contract](API_CONTRACTS.md) before implementation and link both PRs to the same issue.
3. Mark a blocker with `blocked` and name who can clear it. Remove that label once resolved. When ready, apply `ready-for-review`, link the PR with `Refs #N` and request the other developer's review. These labels are maintained manually.
4. Record test results and open risks. Close the issue after the acceptance checks pass and any required changes are integrated. Track production verification separately. Pull requests into develop may require manual issue closure.

## Handoff format

Copy this into the task when the next person or session needs to take over. Include only sanitized evidence.

    Task and owner
    Branch, base and latest commit
    Completed work and linked PRs
    Tests passed, failed or skipped
    API, schema, desktop and deployment impact
    Remaining blocker, next owner and action
    Rollback or recovery if applicable
