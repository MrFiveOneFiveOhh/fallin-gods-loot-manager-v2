# FallinGods Loot Manager 2.3.2

The app draws the order in which eligible players pick loot. It reads screenshots with Gemini and stores official results in Redis.

## Official draws

1. An administrator registers each occurrence under **Register official event**. Use a consistent label for the occurrence. The same event type, title, and label cannot be registered twice on the same Pacific date.
2. An officer selects the registered occurrence, reviews the screenshot entries or adds players manually, and confirms the draw. The first committed result is returned to all officers, including on simultaneous requests or retries.
3. The saved result and administrator audit log include the eligible players added manually. Older records may have no manual-selection data.
4. Set **Game chat limit per message** to the game's limit. Copy each numbered part in order. The list uses as many messages as needed and keeps each numbered name intact. Saved results use the same copy controls.

Administrators can register and remove secondary characters under **Excluded secondary characters**. All officers can see the list. The server excludes built-in and registered alts from new results. Saved results preserve the original order for audit.

Exact screenshot reuse across draws is blocked when matching evidence fingerprints are provided. The same roster can participate in separate registered occurrences. The app flags a repeated roster for review.

Players can open **View official loot results** at /results without signing in. It shows the latest 100 committed draws, with the event date, round, and pick order. Each draw has a direct link while it remains in this list.

## Local use

Use Node.js 22. Run `npm start` and open http://127.0.0.1:3000. The server uses `ADMIN_CODE` and `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (or the corresponding `KV_REST_API_*` settings). Screenshot scanning uses `GEMINI_API_KEY` and optionally `GEMINI_MODEL`. Set `DRAW_SIGNING_KEY` to sign new draws. Existing Redis data remains readable without a migration.

Run `npm test` to check draw rules, concurrent submissions, numbered copying, and record compatibility. The suite uses substitutes for Redis and Gemini.
