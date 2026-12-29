# agiwar — design decisions (locked)

## Control hierarchy (4 generals)

| Role | Count | Cadence | Output | LLM |
|---|---|---|---|---|
| Camp generals | 3 | On edit, **3-min cooldown** | Compiled `BehaviorSpec` → native doctrine for all troops in that camp | Rare (compile-on-edit) |
| Field general | 1 | **Event-gated, 30 s floor** | Time-boxed override orders | OpenAI, only on material change |
| Tactical sim | — | Every tick (server) | Actual movement & targeting | None (deterministic) |

## Two-layer control

1. **Strategic (LLM, infrequent):** prompt → `BehaviorSpec` (the *policy compiler*). Never per-tick.
2. **Tactical (deterministic, every tick):** rule/utility layer consumes the spec. Server-authoritative,
   seeded — no `Math.random`/`Date.now` in the tick, so matches are reproducible/replayable.

## Override vs. native doctrine (decision: time-boxed overrides — option 1)

- A unit's **native doctrine** = the compiled spec of the camp that trained it. It is the unit's
  permanent identity, always shown (camp color + badge: ▲ aggressive · ◆ recon · ⬟ defensive).
- A field-general order is a **full override for N ticks** on the targeted units, shown with a
  pulsing ring + countdown. When it expires, the unit **reverts to native** (visible). MVP uses a
  hard revert with a fading indicator; a gradual blend-back is a later polish item.
- Rationale: keeps both layers meaningful, deterministic, and legible. Teaches the core loop —
  if you keep overriding a camp, your doctrine prompt is wrong; go fix the training.

## Matchmaking & fog of war

- Each **match is a Room** (`server/src/index.ts`) with its own `GameState`, tick loop, and
  per-player field-general runners. State is per-player: `GameState.players[2]`, each with its
  own 3 camps + field general. A player only ever sees/edits their own generals.
- **Matchmaking**: a connecting client pairs with a waiting human into a PvP room; if none
  arrives within `BOT_WAIT_MS`, it gets a bot opponent (bot has no LLM field general — keeps cost
  off the bot). Room is torn down when its last human disconnects.
- **Fog of war** (`computeVisibleState`): own units/base always visible; enemy units/base only
  within `VISION` cells of one of your units/base. Each client gets a per-player *fogged* state
  message, so the wire never leaks hidden info. This makes the **recon doctrine strategically
  valuable** — scouts are how you see the map.
- Field-general gate state is **per runner** (not module-global), so rooms never cross-talk.

## Safety boundary

The LLM can only emit fields in `BehaviorSpec`, and every field is **clamped server-side**
(`shared/spec.ts#clampSpec`). "Make my units invincible" is not expressible, so prompt injection
cannot break balance — it can only move legal dials.

## AI calls and cost control

The server uses the OpenAI Responses API when `OPENAI_API_KEY` is present. The default
`OPENAI_MODEL` is `gpt-4.1-mini`. There are no calls on the per-tick simulation path.

- Battlefield and economic summaries trigger decisions on material changes. The default
  intervals are 30 seconds and 20 seconds. Explicit orders reset those gates.
- A broadcast can recompile four camps immediately and trigger both staff roles. A sliding
  window limits all rooms together to `OPENAI_MAX_RPM` requests per minute (default 20).
- Each request has a 10-second timeout and an output token limit. Missing credentials,
  errors and exhausted requests fall back to keyword doctrines and budgets. The field
  general skips its override if the model is unavailable.
- Use `FIELD_GENERAL=off` and `ADVISOR=off` to disable automatic decisions.

See [Render hosting](../deploy/render.md) for the invite-only deployment. The infrastructure
below describes the separate AWS deployment option.

## Egress

The sim runs at `TICK_HZ` (10) but broadcasts at `NET_HZ` (5), and **camps are sent only on
change** (not their prompt strings every tick). Naive 10Hz full-snapshot broadcast was ~$100–150/mo
of AWS egress at 10 concurrent 24/7; this trims it to ~$20. Next step if needed: delta-encode unit
positions instead of full state.

## Infrastructure (decision: brand-new EKS cluster — max isolation)

- Brand-new EKS cluster in its **own VPC**, same AWS account (`<AWS_ACCOUNT_ID>`, us-west-2),
  provisioned by Terraform in this repo (independent state/lifecycle from `skynetops-ops`).
- Public realtime ingress via load balancer → `rt.agiwar.skynetops.ai` (WebSocket; not Vercel).
- Web client on a separate Vercel project, surfaced at `skynetops.ai/agiwar` via **one rewrite**
  in the existing skynetops Vercel project (the only touch to existing infra).
- Account SCP blocks public **Lambda Function URLs**; not used here (realtime is a container behind
  a load balancer). Confirm public LB ingress is permitted before `terraform apply`.
- Trade-off accepted: separate control plane (~$70+/mo) and no free Edge Delta telemetry (different
  cluster) — install the ED agent into this cluster separately if the observability story is wanted.
