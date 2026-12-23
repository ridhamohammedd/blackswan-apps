# 5.6.5 ownership map
Caddy forwards HTTPS to Node 24 on loopback. The hosted UI is rendered inside server modules. SQLite state is external. Never commit state or secrets.
- server/app.mjs: APP owns layout, login presentation, navigation, cards, splash and launch. SERVER owns sessions, routes, authorization, storage and webhooks.
- server/dashboard.mjs: APP owns page, dashboardScript, tabs and pickers. SERVER owns queries, send, queueWave, ingest and consent.
- server/updates.mjs: APP owns page and updateUI. SERVER owns center, validation, publication, targeting and reporting.
- server/client.mjs: APP maintains update flow. Coordinate offer, receive, handoff, report, trust.mjs and tools/sign.mjs with SERVER. No unilateral protocol or signature changes.
- desktop/Desktop.cs hosts WebView2 and starts the backend. installer/Setup.cs installs the signed payload. rollout/suite/prior is a regression fixture only.
