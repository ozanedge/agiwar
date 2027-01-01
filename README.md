# AGIWAR friends edition

## Choose your army

Pick a card to deploy in solo or multiplayer. The 15-second countdown defaults to Ironclad. Each army starts with its own units and production budget. You can adjust spending during battle without losing the bonus.

| Army | Specialty | Advantage |
| --- | --- | --- |
| Kestrel | Air | Start with a gunship and receive a free one every 90 seconds. At the unit cap, one reinforcement waits for a slot. |
| Ember | Infantry | Infantry cost 20% less to train and move 15% faster. |
| Ironclad | Vehicles | Ground vehicles have 25% more HP. The attack camp trains tanks from the start. |
| Citadel | Buildings | Start with two turrets. HQ and turrets have 25% more HP. Manual and automatic turret builds cost 25% less. |

## Forge ultimates

Each army has 15 artifact combinations. The order of two artifacts doesn't matter. The Artifacts counter shows how many times you can forge with your current stock, including cards on the bench. Each new pair of drops gives you another forge. Select one card to see results on available partners, then select a second to inspect the wave. Only **Forge** spends artifacts. Each pair deploys immediately and repeats every 60 seconds while there is room under the unit cap.

| Army | What the forge deploys | Two Ironcores | Two Sparkcells |
| --- | --- | --- | --- |
| Kestrel | Aircraft | Heavy Gunship | 2 Interceptors |
| Ember | Infantry squads | 5 Shield Guard | 3 Sun Lancers |
| Ironclad | Ground vehicles | Mammoth Tank | 2 light tanks in a Blitz Column |
| Citadel | Stationary defenses | Twin Bunkers | 2 arc towers in a Tesla Rampart |

Citadel builds at the connected outpost closest to the enemy HQ. If the site is full or cut off, the next wave tries another connected outpost, then your HQ. Existing towers stay in place. The other armies deploy at HQ.

Resuming an army battle keeps deployed units and cooldowns. The next wave uses your army's recipes. Battles from before army selection keep their original recipes.

## River campaign

Destroy the enemy HQ to win. You lose if your HQ falls or you surrender. If both are destroyed on the same tick, the match ends in a draw. Territory and supply affect the fighting, and there is no score limit or timer. Each side can field 180 units including buildings. At the cap, production waits for space without charging for skipped units.

Open **Operations** with M. Choose a facility or bridge to focus the camera or give orders. A ground unit captures an uncontested site in 10 seconds, a builder in four. Destroyed sites need 12 seconds to rebuild. Own a continuous path from headquarters to power a site. Oil boosts income, factories improve armor and training, radar provides sight and air defense, and artillery shells visible enemy formations. Losing supply reduces ground movement speed by 26% and damage by 30%. Orange rings identify isolated friendly forces.

A connected bridgehead or nearby ground force lets you spend 110 credits to demolish a bridge for 45 seconds. The central ford remains open for movement. Air raids cost 220 credits and take 55 seconds to rearm. The camera follows a confirmed raid through the bomb drop or interception. Pan or zoom to take control immediately. Enemy radar, rockets and other air defenses can intercept the bomber. Operations and the right-click menu warn when linked enemy radar or a spotted interceptor covers the route. Cut radar supply, disable a ground launcher or select another target. The warning uses current sightings. Hidden or moving defenses can still intercept. Weather is shared by both players. Rain slows ground units and reduces accuracy and visibility. Darkness also shortens sight.

Before sending a combat rally, right-click the destination to check its ground supply. Isolated ground troops lose 26% speed and 30% damage. **Operations** shows the supply situation at the enemy HQ and how many sites are needed to connect it. **View** selects the next site without issuing an order. The preview uses current conditions at the destination. The route there can still cross isolated ground.

Select a bridge in **Operations** or right-click it to preview whose sites would lose supply. A second route can keep every site connected. Select an outpost to see whether taking it would restore supply, or how many other sites depend on it. These estimates use current public ownership and bridge status.

## Unit matchups

Click a unit to see its role, target class and damage against each class. Select two artifacts to see your army’s unit or squad on the forge platform. Click or tap the preview to enlarge it. Drag horizontally or use the arrow keys to turn the model. Low flash and reduced motion stop the automatic rotation. Inspecting a combination costs nothing until you press **Forge**.

- Anti-infantry weapons deal **2×** base damage to infantry and swarms. Anti-armor weapons deal **1.6×** to vehicles, mechs, turrets, sites and HQs.
- Only air defenses can attack aircraft. Direct rocket and missile hits always bring them down. Other anti-air weapons use the multiplier shown in the inspector.
- Specialists cover two classes with reduced multipliers. Off-role ground fire deals **0.1×** damage. Unarmed scouts provide vision.
- Protect powerful guns behind tougher escorts. A Railgun Walker has 36 HP before bonuses, a Medium Tank has 160 and a Mammoth Tank has 240. Units prioritize aircraft they can hit, then targets they counter within range.
- All four armies start with rocket troops. Ask for “rocket troops” in Orders to train more.

## Research

Select a project under **Research** in the budget panel (B). Each level takes **60 seconds of battle time** after payment. You can research one level at a time. The bar and countdown show progress. Normal production continues during research. The bonus applies when the countdown finishes.

If credits are short, automatic production pauses while you save. Select the same project again to cancel saving, or choose another project. Once funded, research runs to completion. Reloading a solo battle restores the project with its remaining time.

## Leaving a battle

Select **Leave** (the flag in the top bar) or the × on the army picker. **Keep playing** dismisses the dialog. **Surrender** concedes the match and shows the results and replay. **Quit to menu** ends the match and returns to the invite screen. Both choices clear the solo save or award your online opponent a win. The battle continues while the dialog is open. Leaving the matchmaking queue before pairing is free.

## Staging a flank

Right-click or hold on an outpost and choose **Combat rally** to concentrate forces there for 30 seconds while engineers keep capturing neutral sites. Pick a lightly defended approach, then use **Push enemy HQ** in Operations when ready. The existing **Secure site** and **Defend site** orders still use your field commander.

## Fire support

Right-click or hold near a group of enemies. Hover or focus a weapon to preview its footprint. Each order needs at least one spotted ground enemy or enemy outpost inside the circle. Select the weapon to commit at that location. Lead moving targets. Both sides see the incoming fire on the field and map.

| Weapon | Credits | Radius | Impact times | Best against |
| --- | ---: | ---: | --- | --- |
| Cluster barrage | 300 | 64 cells | 2.5s, 3.3s, 4.1s | Packed infantry |
| Siege missile | 380 | 44 cells | 3.5s | Tanks, towers and outposts |

The field menu counts all visible enemy ground targets and hostile outposts within each blast radius. It also shows how many match the weapon’s specialty and when the first wave will land. An outpost on its own takes damage only.

These two weapons share a 60-second reload per player. Each wave checks current positions, deals full damage near the center and tapers to 35% at the edge. Friendly forces, aircraft and headquarters are safe from fire support. The existing air raid has a separate cooldown.

Surviving enemy ground units and turrets are disabled for **15 seconds after the last hit**. Each barrage wave refreshes the timer. While the countdown runs, they cannot move, fire, intercept bombers, capture or contest outposts, or provide bridge demolition control. Send in reinforcements before they recover. Fixed map facilities still take normal strike damage.

Forged Wraiths and stealth bombers, flamethrower squads, artillery crawlers and siege batteries also deal splash damage on direct ground hits. Nearby enemies take up to 65% of the weapon's damage, adjusted for each target's class. Direct rocket hits on aircraft still down one aircraft.

## Battlefield controls

Ground troops and hovering aircraft automatically look for a way around a blocked approach. They can back out of a pocket, pass an ally, then resume the original order. When a lane is completely sealed, units wait and try again. Fixed-wing aircraft keep their banking and separation behavior.

- **Right-click the battlefield** or press and hold on a touchscreen for orders. Choose a 30-second rally or build a turret near HQ. Right-click a unit to inspect it, or select a facility, bridge or HQ for orders specific to that location. The menu shows costs before you commit. Escape or a click outside dismisses it.
- **Combat rally** (double-click) sends fighters to the flag for 30 seconds while engineers secure neutral sites. They favor sites that can connect to HQ and rejoin the rally when no neutral sites remain. Choose **Rally everyone** or Shift-double-click to bring engineers as well, for instance to defend HQ.
- **Operations → Combat rally** gives two 30-second orders. **Guard our HQ** brings combat units home during a raid. Switch to **Push enemy HQ** to counterattack. Engineers keep securing neutral sites. The gold ring shows your current rally target. Cancel ends the rally and resumes field orders.

- Budget and research stay on the left, artifacts and the forge on the right, and orders and generals along the bottom. Press **O** to type orders, **B** for budget or **A** for artifacts. On narrow or short screens these controls open one panel at a time. The commander's portrait opens Operations (M).
- Press **F** or select **Low flash** in the top bar for softer beams, fewer sparks and reduced impact glare. This follows the system reduced-motion preference until you make a choice. The browser remembers your choice where local storage is available.
- Press **I** to hide the controls for an immersive view. Press I or Escape to restore them. The battle keeps running while the controls are hidden. Press C to follow the action automatically.
- A cyan beacon marks a friendly unit and red marks an enemy. Damaged units show health bars. Hover over or pin a unit to inspect it at full health.
- Wide grass fields and sandbars cover the valley floor. The renderer and movement grid share the same seeded elevation and crossing coordinates. New terrain materials, structure and portrait sprites are bundled in the invite-protected WebP atlases. The art and weather effects are visual only.

## Direct your generals

**Move forces** sends a map maneuver to the field commander. For example, “Flank west with tanks and attack HQ” uses your current forces and keeps the budget and training mix intact. **Relay order** sends a directive to the whole staff. When you type “Train more tanks”, the button changes to **Train in all camps**. This replaces training for scouts, defenders and builders too. Feint & flank and Cut supply in Operations always preserve production.

For a narrower change, open **Attack training** under Budget flow. Select units to split Attack spending evenly or choose **Army default** to restore your starting mix. **Apply to Attack** leaves the other three camps and their budgets alone. The battle keeps running. Later staff decisions can change training.

Type an order to preview it, then press Enter to send it. Open **Operations** to see supply lines and routes. White dashes show the main advance and violet dashes show a diversion. Try these orders.

- Distract east, then flank west with tanks and attack HQ
- Secure west factory then take east radar then attack HQ
- Attack HQ and fall back if 3 units die

**Draft plan** suggests editable orders. When a compatible browser already has an available on-device language model, it can translate free text into a selection of legal moves. No model download or external API is required. The built-in planner works in every browser and scores connectivity, sightings, travel and defense. Mercer balances objectives, Reyes retains a reserve and Vance commits faster. Generals can divert around broken crossings or heavy resistance. Use Auto to release a manual operation.

## Local self-play

Run `node scripts/selfplay.mjs 782612 kestrel:supply ember:rush 480` to replay a matchup from both starts. The arguments are a seed, two army and strategy pairs, and a limit in seconds. Each JSON line records a separate game. Only HQ destruction counts as a win. A timeout means the game was still in progress.

The two controllers send normal orders every two seconds in a local multiplayer session. They see their own resources, visible units and public objectives. `auto` leaves the generals alone. `rush` rallies immediately without research. `push` orders a staged breach. `barrage` adds targeted fire support to a direct attack. `react` falls back when it spots ground threats near home. `supply` uses the same tactics with Combat rally. `fortify` holds for two minutes, `economy` starts with income research and `air` adds air raids. Compare both sides on several seeds before drawing conclusions.

## Watch the battle

Press C to follow engagements or H to return to HQ. Dragging or scrolling releases the camera. After the match, watch a replay, scrub the timeline, jump to a highlight or change playback speed. Replay frames are limited to your side's view and stay in memory. Reloading starts a new recording. Long matches sample older frames more sparsely.

Use **Tactical view** in the top bar for a lightweight map of live positions and shots. **Battle view** switches back. The game switches automatically if the graphics context is lost or multiple frames fail.

Solo battles save in this tab's session storage every five game seconds when storage is available. Reloading the same tab resumes the latest save. Starting a new match clears it. Camera position, explored terrain and pending choice prompts reset on reload. Multiplayer battles use the existing matchmaking rules and do not resume from a local save.

This is a standalone Sites port of AGIWAR. Run `npm ci`, `npm run check`, `npm run build`, `npm test`, then `npm run dev` with Node 24. The local test passphrase appears in scripts/dev.mjs. The production Worker has no password fallback. Configure GAME_PASSWORD as a Sites secret (at least 16 characters), and redeploy after rotating it. That invalidates previous sessions.

The landing page is accessible without a ChatGPT account. All game code, art and match operations require a signed 24-hour invite cookie. The two oldest available players share a match. Each tab gets its own random seat ID. The database assigns the common map, time and order sequence. Browsers run the same rules in dedicated workers. This is designed for friends who trust each other. Browsers receive both players' orders to simulate the same battle, so keep private data out of orders. The server prunes inactive matches and their orders after ten minutes on subsequent joins. Bot matches and order processing run locally.

This branch contains the standalone Sites edition. The original WebSocket and Render deployment remains on `deploy/render-invite`. The local build works without a Sites account. For a hosted build, use the target project's own `.openai/hosting.json` with the D1 binding named `DB`. Keep that file and production credentials out of Git.
