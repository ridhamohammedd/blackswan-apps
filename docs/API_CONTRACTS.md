# Shared contracts
Preserve cookies, CSRF, origin, role checks, client assignment and profile_id validation. Do not rely on hidden controls. /login and /factor protect owner MFA. Staff approval is per device. /clients, /switch-client and /add-client serve selection and creation.
GET /blackswan-team-status returns BlackSwan-Team/5.6 (compatibility marker). /startup-info and /desktop-entry coordinate launch. /resume?afterUpdate=1 requires valid authorization. Preserve BS_NEW and BS_BOOT_ID.
GET /desktop-release/v2 and /desktop-release/v2/<sha256>.exe require device proofs. POST /desktop-report carries payload and signature. /updates actions require server authorization and fresh owner TOTP or authorized admin password. Never weaken rollback approvals.
For changes, agree method, fields, example synthetic request and response, errors, auth, permissions, backwards compatibility and tests in a shared issue before integration.
