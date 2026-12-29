# Password-protected matches on Render

This runs the web build, matchmaking and simulation in one Node process. Render provides HTTPS and secure WebSockets on one domain. No separate AWS or Vercel service is needed.

## First deployment

1. Open [Render](https://dashboard.render.com/), choose **New → Blueprint**, and connect `ozanedge/agiwar`. If prompted, grant Render access to this repository.
2. Select the Blueprint branch **deploy/render-invite** and the root `render.yaml`. Give the Blueprint a name such as `agiwar-invites`.
3. Enter a unique random `GAME_PASSWORD` of at least 16 characters in Render. Keep it out of source control, builds, URLs and logs. Confirm the plan is **Free** and deploy.
4. Wait until the service is live. Open the HTTPS URL shown on the service page in a private browser window. Check that the invite screen appears, then sign in and select **Play against a bot**.
5. Share the same HTTPS address with players. Send the password privately. Two players can select **Find another player** at about the same time. All invited players share one queue. A player waiting alone gets a bot after 60 seconds.

For a returning signed-in player, open the root path for matchmaking or append `/?solo` for a bot. On the invitation screen the selected button determines the mode.

## Connect OpenAI

In the Render service, open **Environment**, add `OPENAI_API_KEY` with a dedicated
[OpenAI project key](https://platform.openai.com/api-keys), then save and redeploy.
Keep the key server-side. Never put it in a `VITE_` variable or send it to players.
ChatGPT and Codex sign-ins do not cover API billing. The key is optional for offline play.

With a key, the game sends player orders and game summaries to the Responses API with
`store: false`. The default model is `gpt-4.1-mini`. One broadcast may trigger four camp
compilations plus an advisor and field decision. `OPENAI_MAX_RPM` defaults to 20 requests
per minute across the instance. API costs depend on usage. Configure project limits and
alerts separately. On failure, the game uses local keyword orders and skips field overrides.

Relay an order and look for **retrained via openai** in the game. **retrained via stub**
indicates the keyword fallback. Check the service logs and API project if fallback persists.

## Operation

- Use one instance. Free instances can sleep when idle and take time to wake up. Rooms and browser sessions live in memory, so sleep, a restart or a deployment resets them.
- To revoke access, change `GAME_PASSWORD` in the Render service environment and redeploy. This signs everyone out. Anyone with the current password can join.
- The Blueprint disables automatic code deployments. Use **Manual Deploy** on the service to release an updated branch. Keep the Blueprint and service on the same branch.
- The health check at `/healthz` is intentionally public. Game assets and WebSocket upgrades require a valid session. Production requires HTTPS. The local test uses the browser's localhost exception.

## Local verification

From the repository root with Node 24, run these commands before deploying.

```sh
npm ci --include=dev
npm run typecheck
node_modules/.bin/tsc -p apps/web/tsconfig.json
VITE_WS_URL=/ws npm --workspace @agiwar/web run build
node --import tsx --test server/test/*.mjs
```

The test uses a temporary password on port 19787. The Vite build must use the relative WebSocket path so a visitor connects to the host serving the page. Running the usual development scripts without `INVITE_HOST=on` keeps the separate local services.
