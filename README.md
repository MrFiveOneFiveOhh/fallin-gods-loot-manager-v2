# FallinGods Loot Manager 2.3.4 — officer self-service + public results

This combines the original 2.3.1 program with selected improvements proposed by Roberty-Silva in PR #1. Install on the ORIGINAL repository, MrFiveOneFiveOhh/fallin-gods-loot-manager-v2, never the friend's fork. No database migration, new account or changes to Vercel environment variables are required. Preserve existing assets, sessions, officer accounts, corrections, alt registry, signed history, exact screenshot claims and database prefix.

## Officer workflow
1. Sign in with your individual officer account. Leave Event round on **New event — no authorization needed** to start a draw directly; optional pre-created slots remain available.
2. Select the event, upload screenshots and scan with Gemini, or select previous players or enter names manually. Review before confirming. The original rules, abbreviations, scan cache, fallbacks, image handling and Castle Siege membership checks are preserved. Manual selections are trusted and now marked in the result and administrative audit.
3. Click Confirm names & run draw. The server uses the unchanged Fisher–Yates shuffle with Node crypto.randomInt(). The first committed result for a named slot or repeated automatic draft request is returned. New draw begins a fresh request. Exact reused screenshot evidence blocks a draw, while distinct events with matching participants are allowed and flagged for review.
4. Copy numbered messages using the game chat limit (default 200), or create, download and share the original video. Use Open and copy saved draw to apply the same chat controls to past results.
5. Copy the public result link or visit /results. No login is needed for this page. It lists the latest 100 committed draws; the public fields are ID, event, date, round, officer display name saved at draw time, and numbered order. Officer names are also shown in shared draw history for all signed-in officers and administrators. Records without a saved officer display “Not recorded”; historical records and signatures are not modified. New draw links keep working beyond 100 results because a public ID-to-slot index is committed with each draw. Old draws have no index and are directly linkable while in the recent 100. Public results do not independently prove which attendees were eligible or how the server chose the order.

All signed-in officers can view built-in and registered excluded secondary characters; only administrators can add/remove registered alts. If the server's alt registry changes between roster validation and atomic commit, the draw is rejected without claiming a slot or evidence; refresh and review.

## Limits and compatibility
- New draws require the manual-selection field for auditing. An already-open, out-of-date 2.3.1 client should refresh before drawing; saved results and previous signatures remain readable.
- HMAC-SHA256 signatures cover manual-selection data in addition to the existing draw and evidence fields when DRAW_SIGNING_KEY is configured. Older records without manual data retain the previous signing payload.
- Exact screenshot reuse is checked using SHA-256 of uploaded or scanned bytes. Cropped, re-encoded or retaken images may evade that guard. A modified client can misreport manual additions or omit/fabricate evidence; neither the audit nor the signature establishes proof of attendance or independent public fairness.
- No raw image is stored by the draw guard. Free Gemini/Redis limits still apply. The public results route performs read-only Redis requests and uses no new paid service.
- Production database failures still fail closed. No admin cancellation or override introduced. A preview can share production Redis if configured that way; do not run test draws against production.

## Install
Deploy the updated files on the original repository main branch in one commit. All other files remain unchanged. Wait for Vercel Ready. If validation fails, roll back to the previous production deployment. Existing database keys and data are not replaced.

## Tests
Run npm test on Node 22 (50 tests passed locally using Node 24). Lua scripts also passed syntax compilation and local HTTP routes and DOM ID references were checked. A full real-browser smoke test was blocked by the missing Chromium executable. Automated tests use Redis and Gemini contract substitutes, not the live services. Verify the production website sign-in, officer self-service, public results and links with an authorized real event before relying on the release.
