# AGIWAR friends edition

This is a standalone Sites port of AGIWAR. Run `npm ci`, `npm run check`, `npm run build`, `npm test`, then `npm run dev` with Node 24. The local test passphrase appears in scripts/dev.mjs. The production Worker has no password fallback. Configure GAME_PASSWORD as a Sites secret (at least 16 characters), and redeploy after rotating it. That invalidates previous sessions.

The landing page is accessible without a ChatGPT account. All game code, art and match operations require a signed 24-hour invite cookie. The two oldest available players share a match. Each tab gets its own random seat ID. The database assigns the common map, time and order sequence. Browsers run the same rules in dedicated workers. This is designed for friends who trust each other. Browsers receive both players' orders to simulate the same battle, so keep private data out of orders. The server prunes inactive matches and their orders after ten minutes on subsequent joins. Bot matches and keyword processing are entirely local.

This branch contains the standalone Sites edition. The original WebSocket and Render deployment remains on `deploy/render-invite`. The local build works without a Sites account. For a hosted build, use the target project's own `.openai/hosting.json` with the D1 binding named `DB`. Keep that file and production credentials out of Git.
