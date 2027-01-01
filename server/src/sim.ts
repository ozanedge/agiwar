import {CAP,LANES,RIVER,depots,newFront,dist,type Front} from "../../shared/front.js";
import {beforeTick,afterTick,destination} from "./campaign.js";
// Deterministic, server-authoritative fixed-tick simulation.
// No Math.random / Date.now inside the tick: all "randomness" is a pure hash of
// (unitId, tick) so a match is fully reproducible and replayable.
import type { Research, Outpost, OutpostBonusKind, BehaviorSpec, BaseState, Camp, DoctrineId, FieldGeneral, Shot, Death, UnitState, ArtifactDrop, UltimateFx } from "../../shared/types.js";
import { PRESET_PROMPTS, PRESET_SPECS, clampSpec } from "../../shared/spec.js";
import { UNIT_STATS, disabledTicksLeft, UnitType, FACTION_EXTRA_UNIT, VISION_MULT, VISION_CAP, BASE_VISION, RESEARCH_SECONDS, INVESTMENTS, investCost, GRID_SCALE, UNIT_HP_MULT, bonusFrac, OUTPOST_LEVELS, targetClass, effectiveness, firesRockets, JET_WINGSPAN, footprintOf, occLayerOf, type Faction, type CampRole, FACTION_ROLE_UNIT, FACTION_TURRET, trainableFor } from "../../shared/units.js";
import { terrainAt, heightAt, highGroundBonus } from "../../shared/terrain.js";
import { modsFor, budgetFor, armyFor, unitCost, unitHpFactor, unitSpeedFactor, type ArmyMods } from "../../shared/doctrine.js";
import { FORGE_SPLASH, forgePlan, type ForgePlan } from "../../shared/armory.js";
import { blastScale } from "../../shared/fireSupport.js";
import { ARTIFACTS, ULTIMATES, ultimateKey } from "../../shared/ultimates.js";

// ---- ARTIFACT DROPS + ULTIMATES ----
const DROP_EVERY = Number(process.env.DROP_EVERY ?? 600); // ticks between artifact drops per player (~60s — rare)
const DROP_CAP = Number(process.env.DROP_CAP ?? 3); // max un-harvested drops on the field per player
const DROP_MIN = 7 * GRID_SCALE, DROP_MAX = 16 * GRID_SCALE; // drops land in a ring this far from base
const HARVEST_RADIUS = 4 * GRID_SCALE; // a friendly unit (or the base) this close starts the pickup
const HARVEST_TICKS = 15 * 10; // 15s to complete a pickup once a friendly unit/base is in range

export type Bonus = { income: number; range: number; hp: number; damage: number; armor: number; speed: number };

// Pacing knobs (env-tunable so we can dial feel without code edits).
// 16× cell density (4× per axis). The march now runs SW→NE along the gy (H) axis, so H is the
// LONG dimension — restores the original long-march distance in the reoriented layout. (520×800)
export const GRID_W = Number(process.env.GRID_W ?? 130 * GRID_SCALE); // 520 (lateral)
export const GRID_H = Number(process.env.GRID_H ?? 200 * GRID_SCALE); // 800 (march axis, base→base)
const BASE_HP = Number(process.env.BASE_HP ?? 400);
export const INCOME_PER_TICK = Number(process.env.INCOME_PER_TICK ?? 2); // ~20 resources/sec at 10Hz
const STARTING_RESOURCES = Number(process.env.STARTING_RESOURCES ?? 250);
const TICK_HZ = Number(process.env.TICK_HZ ?? 10);

// default budget allocation per camp (% of income) + unit mix (weights). Players tune live.
// Sum of budgets < 100 -> the remainder banks as savings for turrets.
const DEFAULT_PROD: Record<DoctrineId, { budgetPct: number; mix: Partial<Record<UnitType, number>> }> = {
  aggressive: { budgetPct: 30, mix: { gunner: 70, rocket: 30 } }, // Attack budget
  recon: { budgetPct: 12, mix: { drone: 100 } }, // Intelligence budget — drones are our eyes
  defensive: { budgetPct: 15, mix: { tank: 100 } }, // Defense budget
  builder: { budgetPct: 10, mix: { humvee: 100 } }, // Builder budget — units hunt outposts
};
const DEFAULT_TURRET_BUDGET = 10; // 30+10+15+10 camps + 10 turret = 75 → 25% savings
// Movement/attack cadence and HP/damage are now PER UNIT TYPE (see shared/units.ts):
// gunner = balanced, tank = strong+slow, humvee = fast+weak. A global SPEED_MULT scales
// all cadences if we want to slow/speed everything uniformly without touching per-type feel.
const SPEED_MULT = Number(process.env.SPEED_MULT ?? 1);
// High-ground edge: damage is scaled by the attacker's terrain height minus the target's.
// Firing downhill hits harder, uphill softer — clamped so it's an edge, never a one-shot.
const HIGH_GROUND_GAIN = Number(process.env.HIGH_GROUND_GAIN ?? 1.8);
const HIGH_GROUND_MIN = 0.6, HIGH_GROUND_MAX = 1.6;
// Pack cohesion: an advancing unit that has fallen BEHIND its local group steers back to it, so
// the army travels as a coherent pack instead of a scattered swarm of independent wanderers.
const PACK_RADIUS = 14 * GRID_SCALE; // friendly combatants within this many cells form one pack
const PACK_KEEP = 4 * GRID_SCALE; // a straggler farther than this from the pack center rejoins it
const SUPPORT_RADIUS = 8 * GRID_SCALE; // a unit rushes to help only allies being attacked THIS close
const SUPPORT_MEMORY = 14; // ticks an "ally under attack" beacon stays hot after the last shot at it
// last tick each unit was fired upon (by an enemy) — lets nearby allies rally to a unit in a fight.
const underAttack = new Map<number, number>();
export function supportBeacons() { return [...underAttack.entries()]; }
export function restoreBeacons(entries: [number, number][]) {
  underAttack.clear();
  for (const [id, tick] of entries) underAttack.set(id, tick);
}
const groundHeight = (g: GameState, x: number, y: number) => heightAt(x, y, g.seed, GRID_W, GRID_H);
// extra attack range + sight (in fine cells) from standing on high ground — a big positional edge
const hgBonus = (g: GameState, x: number, y: number) => highGroundBonus(groundHeight(g, x, y));

/** Everything that belongs to one player: their three camp generals and their field general. */
export interface PlayerState {
  secureDuty?: boolean;
  engineersTrained?: number; // Absent in old saves and matches without paired engineer duty.
  camps: Camp[];
  fieldGeneral: FieldGeneral;
  resources: number;
  invest: Bonus; // purchased investment levels per kind
  turretBudget: number; // % of income auto-spent building turrets (separate from savings)
  advisor: FieldGeneral; // investment advisor (label + editable economic doctrine)
  armyDoctrine: string; // army ID, retained in snapshots
  nextAirSupport?: number;
  rally: { x: number; y: number; until: number; supply?: boolean } | null;
  fieldOrder: { kind: "defend" | "push"; target: DoctrineId | "all"; label: string; ovr: BehaviorSpec } | null; // the field general's ACTIVE tactic — overrides doctrine until the player cancels it
  queuedInvest: OutpostBonusKind | null;
  research?: Research;
  morale: number; // 0..1 team morale (degrades speed + accuracy when low); recomputed each tick
  recentLosses: number; // decaying tally of recent unit deaths (drags morale down)
  moraleBoost: number; // temporary morale lift from a purchased booster (decays over time)
  artifacts: number[]; // harvested inventory: count per artifact type (length 5)
  ultimates: { id: string; nextFire: number }[]; // forged ultimates + their next-firing tick
  nextDropTick: number; // tick the next artifact drop may spawn near this base
  faction: Faction; // Anthropic (GDI-style) or OpenAI (Nod-style) — sets the roster + ultimate units
}

/** This player's army-wide modifiers, derived from their chosen doctrine. */
export const playerMods = (g: GameState, owner: number): ArmyMods => modsFor(g.players[owner]?.armyDoctrine);

/** Lock in a player's once-per-match army doctrine: set the build identity AND seed the opening budget
 *  (camp %s + turret ring) to match the strategy. The player can retune the Sankey live afterward. */
export function applyArmyDoctrine(g: GameState, owner: number, id: string): void {
  const p = g.players[owner];
  if (!p) return;
  const army = armyFor(id);
  if (army) {
    setFaction(g, owner, army.roster);
    p.camps.find(c=>c.id==="aggressive")!.production.mix = {...army.attackMix};
    const base = g.bases[owner];
    const mods = modsFor(id);
    base.hp = base.maxHp = Math.round(BASE_HP * mods.hqHpMult);
    // The two built-in cannons spawn before the player chooses an army.
    for (const u of g.units) {
      if (u.owner === owner && u.unit === "baseturret") {
        u.hp = u.maxHp = Math.round(UNIT_STATS[u.unit].maxHp * UNIT_HP_MULT * mods.turretHpMult);
      }
    }
    if (army.support) p.nextAirSupport = g.tick + army.support.seconds * TICK_HZ;
  }
  p.armyDoctrine = id;
  const b = budgetFor(id);
  for (const camp of p.camps) camp.production.budgetPct = b[camp.id];
  p.turretBudget = b.turret;
}

// ---- Morale ----------------------------------------------------------------------------------
// Team morale (0..1). UP with a larger force (strength in numbers); DOWN the further the army is
// from its nearest supply point (base/owned outpost — overextension) and the more units it has
// lost recently. Low morale degrades movement speed and accuracy. Boosters lift it temporarily.
const MORALE_BASE = 0.7;
export function computeMorale(g: GameState, pi: number): number {
  const p = g.players[pi];
  const own = g.units.filter((u) => u.owner === pi && !UNIT_STATS[u.unit].building);
  const n = own.length;
  const supply = [g.bases[pi], ...g.outposts.filter((a) => a.owner === pi && a.linked)].filter(Boolean);
  let avgDist = 0;
  if (n && supply.length) {
    let s = 0;
    for (const u of own) { let md = Infinity; for (const sp of supply) md = Math.min(md, cheb(u.x, u.y, sp.x, sp.y)); s += md; }
    avgDist = s / n;
  }
  const sizeTerm = Math.min(0.2, (n / 60) * 0.2); // confidence in numbers
  const distTerm = Math.min(0.45, (avgDist / (GRID_H * 0.8)) * 0.45); // overextension from supply
  const lossTerm = Math.min(0.4, p.recentLosses * 0.04); // recent casualties
  return Math.max(0.05, Math.min(1, MORALE_BASE + sizeTerm - distTerm - lossTerm + p.moraleBoost));
}
/** Booster cost scales with the player's standing army (so it's never a spammed crutch). */
export const boosterCost = (g: GameState, pi: number) =>
  120 + 6 * g.units.filter((u) => u.owner === pi && !UNIT_STATS[u.unit].building).length;
const moraleSpeedFactor = (m: number) => 1 + (1 - m) * 0.6; // low morale → bigger movePeriod (slower)
const moraleAccFactor = (m: number) => 0.6 + 0.4 * m; // low morale → worse accuracy

export interface GameState {
  tick: number;
  seed: number; // map seed (cosmetic terrain); fixed per match
  units: UnitState[];
  bases: BaseState[];
  outposts: Outpost[];
  shots: Shot[]; // transient weapon-fire events accumulated since the last broadcast (cosmetic)
  deaths: Death[]; // transient unit-death events since the last broadcast (cosmetic; client death FX)
  drops: ArtifactDrop[]; // un-harvested artifact collectibles on the map
  ufx: UltimateFx[]; // transient ultimate-effect events since the last broadcast (cosmetic)
  nextDropId: number;
  players: PlayerState[]; // index = player/owner
  flow: Int32Array[]; // BFS distance-to-base field per base, for obstacle-routed movement
  passGrid: Uint8Array; // 1 = passable, 0 = blocked (water/rock/cliff) — precomputed once per match
  dynFlow: Map<number, { tick: number; dist: Int32Array }>; // cached flow fields toward dynamic goals
  nextUnitId: number;
  nextOutpostId: number;
  front: Front;
}

/** Sum of bonuses from outposts a player currently controls. */
// PERCENTAGE bonuses with DIMINISHING RETURNS. Accumulate `levels` per kind (purchased investment
// levels + owned outposts of that kind), then map through the shared curve. income/range/hp/damage/
// speed come back as MULTIPLIERS (≥1); armor as a damage-REDUCTION fraction (0..cap).
export function playerBonus(g: GameState, player: number): Bonus {
  const oc: Record<OutpostBonusKind, number> = { income: 0, range: 0, hp: 0, damage: 0, armor: 0, speed: 0 };
  for (const a of g.outposts) if (a.owner === player && a.linked) oc[a.bonus.kind]++;
  const inv = g.players[player].invest;
  // investments and captured outposts are SEPARATE diminishing pools that add up — so the upgrade panel
  // (which shows the investment pool alone) reads cleanly from Lv0, while outposts still stack on top.
  const frac = (k: OutpostBonusKind) => bonusFrac(k, inv[k] ?? 0) + bonusFrac(k, OUTPOST_LEVELS * oc[k]);
  return {
    income: 1 + frac("income"),
    range: 1 + frac("range"),
    hp: 1 + frac("hp"),
    damage: 1 + frac("damage"),
    speed: 1 + frac("speed"),
    armor: Math.min(0.85, frac("armor")), // damage-reduction fraction, hard-capped
  };
}

export const DEFAULT_FIELD_GENERAL_PROMPT =
  "Command pragmatically. Let the camps' doctrines do their job — only override when there's a " +
  "clear opening or a real threat. Concentrate force to push when the enemy overcommits or thins out; " +
  "pull back to defend the home base when it's pressured. Keep overrides short.";

const cheb = (ax: number, ay: number, bx: number, by: number) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);
// pure deterministic hash -> [0,1)
function hash01(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = (h * 1274126177) >>> 0;
  return (h >>> 0) / 4294967296;
}

function makeCamp(id: DoctrineId, label: string): Camp {
  return { id, label, prompt: PRESET_PROMPTS[id], spec: { ...PRESET_SPECS[id] }, cooldownUntil: 0, compiling: false, production: { budgetPct: DEFAULT_PROD[id].budgetPct, mix: { ...DEFAULT_PROD[id].mix } } };
}

function makePlayer(): PlayerState {
  return {
    camps: [
      makeCamp("aggressive", "Gen. Vance · Aggressive"),
      makeCamp("recon", "Gen. Okafor · Recon"),
      makeCamp("defensive", "Gen. Reyes · Defensive"),
      makeCamp("builder", "Gen. Singh · Builder"),
    ],
    fieldGeneral: { label: "Field Gen. Mercer", prompt: DEFAULT_FIELD_GENERAL_PROMPT },
    resources: STARTING_RESOURCES,
    invest: { income: 0, range: 0, hp: 0, damage: 0, armor: 0, speed: 0 },
    turretBudget: DEFAULT_TURRET_BUDGET,
    advisor: { label: "Advisor Holt", prompt: DEFAULT_ADVISOR_PROMPT },
    armyDoctrine: "balanced", // neutral until the player chooses
    rally: null,
    fieldOrder: null,
    queuedInvest: null,
    morale: 0.7,
    recentLosses: 0,
    moraleBoost: 0,
    artifacts: [2, 2, 2, 2, 2], // start with 2 of each — enough to forge immediately
    ultimates: [],
    nextDropTick: DROP_EVERY,
    faction: "anthropic", // default until the player picks (see setFaction)
  };
}

/** Set a player's faction and repoint each camp's default production to that faction's roster unit. */
export function setFaction(g: GameState, owner: number, faction: Faction): void {
  const p = g.players[owner];
  if (!p) return;
  p.faction = faction;
  for (const camp of p.camps) {
    const unit = FACTION_ROLE_UNIT[faction][camp.id as CampRole];
    // Keep an answer to vehicles and aircraft in each faction's opening force.
    camp.production.mix = camp.id === "aggressive"
      ? { [unit]: 70, [FACTION_EXTRA_UNIT[faction]]: 30 }
      : { [unit]: 100 };
  }
}

export const DEFAULT_ADVISOR_PROMPT =
  "Run a balanced war economy. Fund attack and defense steadily, keep some income flowing to the " +
  "builder so we grab outposts, and bank a little savings. Invest gradually in munitions and plating. " +
  "If our base comes under pressure, shift toward defense and turrets.";

export function newGame(seed = 1, resumeSeed?: number): GameState {
  const bases: BaseState[] = [
    // owner 0 = SW wall (bottom-left), owner 1 = NE wall (top-right) — MUST match baseSpots()
    { owner: 0, x: GRID_W >> 1, y: GRID_H - 5 * GRID_SCALE, hp: BASE_HP, maxHp: BASE_HP },
    { owner: 1, x: GRID_W >> 1, y: 5 * GRID_SCALE, hp: BASE_HP, maxHp: BASE_HP },
  ];
  // pick a terrain seed that keeps the two bases well-connected (no long range/lake walling the field)
  const mapSeed = resumeSeed ?? pickMapSeed(seed >>> 0, bases);
  const g: GameState = { tick: 0, seed: mapSeed, units: [], bases, outposts: depots(), shots: [], deaths: [], drops: [], ufx: [], nextDropId: 1, players: [makePlayer(), makePlayer()], flow: [], passGrid: new Uint8Array(0), dynFlow: new Map(), nextUnitId: 1, nextOutpostId: 1, front:newFront(mapSeed) };
  // precompute passability ONCE (terrain w/ cliff slope is costly) — movement + flow read this grid
  const grid = new Uint8Array(GRID_W * GRID_H);
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) grid[y * GRID_W + x] = terrainAt(x, y, g.seed, GRID_W, GRID_H).passable ? 1 : 0;
  g.passGrid = grid;
  // Always provide a central access road to the ford, even behind cliffs.
  carveCorridor(grid,bases);
  g.flow = [computeFlow(g, 0), computeFlow(g, 1)]; // route-around-terrain fields, once per match
  // each base is guarded by two powerful, long-range cannon emplacements (built in, not purchased)
  for (const base of bases) for (const dx of [-5 * GRID_SCALE, 5 * GRID_SCALE]) {
    const x = Math.max(0, Math.min(GRID_W - 1, base.x + dx));
    spawnUnit(g, base.owner, null, "baseturret", { x, y: base.y });
  }
  return g;
}

// ---- MAP VETTING ----------------------------------------------------------------------------------
// Auto-generated terrain must never wall the field into a stalemate. We score candidate seeds on a
// COARSE sample (every COARSE_STEP fine cells) — cheap enough to try many — and take the first that is
// open: bases connected, the base→base path no more than MAX_DETOUR× the straight line (so no long
// mountain range/lake forces a huge march), and at least MIN_PASSABLE of the field traversable.
const COARSE_STEP = 2 * GRID_SCALE; // sample terrain every 8 fine cells when vetting
const MAP_TRIES = 40; // candidate seeds to try before settling for the most-open one found
// These gates run on the COARSE sample, which understates thin passable necks (so it reads as more
// obstructed than the real grid). Kept deliberately loose — a coarse-acceptable map is comfortably
// open at full resolution — so vetting usually accepts an early candidate instead of scanning all 40.
const MAX_DETOUR = 1.7; // coarse base→base route at most 70% longer than the straight line
const MIN_PASSABLE = 0.45; // at least ~45% of the coarse field traversable

function coarseMobility(seed: number, bases: BaseState[]): { connected: boolean; detour: number; passFrac: number; score: number } {
  const CW = Math.ceil(GRID_W / COARSE_STEP), CH = Math.ceil(GRID_H / COARSE_STEP), N = CW * CH;
  const pass = new Uint8Array(N);
  let passN = 0;
  for (let cy = 0; cy < CH; cy++) for (let cx = 0; cx < CW; cx++) {
    const p = terrainAt(Math.min(GRID_W - 1, cx * COARSE_STEP), Math.min(GRID_H - 1, cy * COARSE_STEP), seed, GRID_W, GRID_H).passable ? 1 : 0;
    pass[cy * CW + cx] = p; passN += p;
  }
  const cc = (b: BaseState) => ((b.y / COARSE_STEP) | 0) * CW + ((b.x / COARSE_STEP) | 0);
  const start = cc(bases[0]), goal = cc(bases[1]);
  const INF = 1e9, dist = new Int32Array(N).fill(INF), q = [start];
  dist[start] = 0;
  for (let head = 0; head < q.length; head++) {
    const k = q[head], cx = k % CW, cy = (k / CW) | 0, nd = dist[k] + 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= CW || ny >= CH) continue;
      const nk = ny * CW + nx;
      if (dist[nk] <= nd || pass[nk] === 0) continue;
      dist[nk] = nd; q.push(nk);
    }
  }
  const straight = Math.max(1, Math.max(Math.abs((start % CW) - (goal % CW)), Math.abs(((start / CW) | 0) - ((goal / CW) | 0))));
  const connected = dist[goal] < INF;
  const detour = connected ? dist[goal] / straight : Infinity;
  const passFrac = passN / N;
  const score = connected ? passFrac - 0.4 * Math.max(0, detour - 1) : -1 + passFrac * 0.01; // prefer open + direct
  return { connected, detour, passFrac, score };
}

function pickMapSeed(startSeed: number, bases: BaseState[]): number {
  let s = startSeed >>> 0, bestSeed = s, bestScore = -Infinity;
  for (let t = 0; t < MAP_TRIES; t++) {
    const m = coarseMobility(s, bases);
    if (m.connected && m.detour <= MAX_DETOUR && m.passFrac >= MIN_PASSABLE) return s; // open field — take it
    if (m.score > bestScore) { bestScore = m.score; bestSeed = s; }
    s = (Math.imul(s, 1103515245) + 12345) >>> 0; // next candidate seed (LCG)
  }
  return bestSeed; // none ideal in MAP_TRIES — use the most open one we saw
}

// Last-resort guarantee: force-open a straight vertical march lane between the bases so land units can
// always cross. Only invoked when the bases are genuinely disconnected at full resolution (very rare).
function carveCorridor(grid: Uint8Array, bases: BaseState[]): void {
  const x0 = GRID_W >> 1, HW = 2 * GRID_SCALE;
  const y0 = Math.min(bases[0].y, bases[1].y), y1 = Math.max(bases[0].y, bases[1].y);
  for (let y = y0; y <= y1; y++) for (let dx = -HW; dx <= HW; dx++) {
    const x = x0 + dx;
    if (x >= 0 && x < GRID_W) grid[y * GRID_W + x] = 1;
  }
}

/** BFS distance (in 8-dir steps) from cell (sx,sy) to every passable cell. Unreachable = INF.
 *  This is the single pathfinding primitive: globally routes around terrain/cliffs. */
function bfsFrom(g: GameState, sx: number, sy: number): Int32Array {
  const W = GRID_W, H = GRID_H, INF = 1e9;
  const dist = new Int32Array(W * H).fill(INF);
  sx = Math.max(0, Math.min(W - 1, sx)); sy = Math.max(0, Math.min(H - 1, sy));
  const q: number[] = [sy * W + sx];
  dist[sy * W + sx] = 0;
  for (let head = 0; head < q.length; head++) {
    const k = q[head], cx = k % W, cy = (k / W) | 0, nd = dist[k] + 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nk = ny * W + nx;
      if (dist[nk] <= nd || g.passGrid[nk] === 0) continue;
      dist[nk] = nd; q.push(nk);
    }
  }
  return dist;
}
const computeFlow = (g: GameState, owner: number): Int32Array => bfsFrom(g, g.bases[owner].x, g.bases[owner].y);

// On-demand flow fields toward DYNAMIC goals (rally, chased enemy, outposts). Quantized + TTL'd +
// budget-capped per tick + LRU-evicted so global pathing for moving targets stays cheap.
const FLOW_Q = 6, FLOW_TTL = 30, FLOW_CACHE_MAX = 16, FLOW_PER_TICK = 3;
let flowComputes = 0; // reset each step before the decide loop
function flowTo(g: GameState, tx: number, ty: number): Int32Array | null {
  const qx = Math.max(0, Math.min(GRID_W - 1, Math.round(tx / FLOW_Q) * FLOW_Q));
  const qy = Math.max(0, Math.min(GRID_H - 1, Math.round(ty / FLOW_Q) * FLOW_Q));
  const key = qy * GRID_W + qx;
  const c = g.dynFlow.get(key);
  if (c && g.tick - c.tick < FLOW_TTL) return c.dist;
  if (c) return c.dist; // stale but usable when over the per-tick compute budget
  if (flowComputes >= FLOW_PER_TICK) return null; // defer; caller falls back to local steering
  flowComputes++;
  const dist = bfsFrom(g, qx, qy);
  g.dynFlow.set(key, { tick: g.tick, dist });
  if (g.dynFlow.size > FLOW_CACHE_MAX) { // evict the least-recently-computed field
    let ok = -1, ot = Infinity;
    for (const [k, v] of g.dynFlow) if (v.tick < ot) { ot = v.tick; ok = k; }
    if (ok >= 0) g.dynFlow.delete(ok);
  }
  return dist;
}
// re-stamp a cached field's tick when reused so the LRU keeps hot goals
function touchFlow(g: GameState, tx: number, ty: number) {
  const qx = Math.max(0, Math.min(GRID_W - 1, Math.round(tx / FLOW_Q) * FLOW_Q));
  const qy = Math.max(0, Math.min(GRID_H - 1, Math.round(ty / FLOW_Q) * FLOW_Q));
  const c = g.dynFlow.get(qy * GRID_W + qx); if (c) c.tick = g.tick;
}

function stepToBase(g: GameState, u: UnitState, owner: number) {
  const base = g.bases[owner];
  moveToward(g, u, base.x, base.y, g.flow[owner]);
}

// Rebuild both base fields and discard cached local routes when a bridge changes.
export function applyBridges(g:GameState){
  for(const [i,x] of LANES.entries()){
    for(let y=RIVER-12;y<=RIVER+12;y++)for(let dx=-12;dx<=12;dx++)
      g.passGrid[y*GRID_W+x+dx]=g.front.bridges[i]?0:1;
  }
  g.dynFlow.clear();
  g.flow=[computeFlow(g,0),computeFlow(g,1)];
}

export function registerEngineer(g: GameState, u: UnitState) {
  if (u.camp !== "builder") return;
  const army = g.players[u.owner];
  if (army.engineersTrained !== undefined) u.engineerIndex = army.engineersTrained++;
}

/** Spawn a unit (camp = doctrine) near base, or place a building (camp = null) at `pos`. */
export function spawnUnit(g: GameState, owner: number, camp: DoctrineId | null, type?: UnitType, pos?: { x: number; y: number }, scale = 1): UnitState | undefined {
  if(g.units.length>=CAP && g.units.filter(u=>u.owner===owner).length>=CAP)return;
  // default to the owner faction's unit for this camp role (so omitting `type` is faction-correct)
  if (!type) { const f = g.players[owner]?.faction ?? "anthropic"; type = camp ? FACTION_ROLE_UNIT[f][camp as CampRole] : FACTION_ROLE_UNIT[f].aggressive; }
  const base = g.bases[owner];
  const jitter = g.units.length;
  const mods = playerMods(g, owner);
  const hp = Math.round(UNIT_STATS[type].maxHp * UNIT_HP_MULT * playerBonus(g, owner).hp * unitHpFactor(type, mods));
  const want = pos ?? { x: Math.max(0, Math.min(GRID_W - 1, base.x + (-2 + (jitter % 5)) * GRID_SCALE)), y: Math.max(0, Math.min(GRID_H - 1, base.y + (owner === 0 ? -1 : 1) * (1 + (jitter % 3)) * GRID_SCALE)) };
  const spot = freeSpotNear(g, type, scale, want.x, want.y); // never spawn on top of another unit
  const spawned: UnitState = {
    id: g.nextUnitId++,
    owner,
    camp,
    unit: type,
    dx: 0,
    dy: owner === 0 ? -1 : 1, // start facing the enemy (player 0 marches −gy = up/right on screen)
    x: spot.x, // lateral spread around the base, nudged to the nearest free spot
    y: spot.y,
    hp,
    maxHp: hp,
    overrideUntil: 0,
    overrideLabel: "",
  };
  registerEngineer(g, spawned);
  g.units.push(spawned);
  return spawned;
}

// ---- ARTIFACT DROPS + ULTIMATES ----
const TAU = Math.PI * 2;

/** Drop a random artifact in a ring around a player's base. */
function spawnDrop(g: GameState, owner: number): void {
  const base = g.bases[owner];
  for (let attempt = 0; attempt < 20; attempt++) {
    const ang = hash01(g.nextDropId * 13 + attempt, (g.seed ^ 0xd0d) >>> 0) * TAU;
    const dist = DROP_MIN + hash01(g.nextDropId * 7 + attempt, owner + 1) * (DROP_MAX - DROP_MIN);
    const x = Math.round(base.x + Math.cos(ang) * dist), y = Math.round(base.y + Math.sin(ang) * dist);
    if (!passable(g, x, y)) continue;
    const type = Math.min(ARTIFACTS.length - 1, Math.floor(hash01(g.nextDropId * 97 + attempt, g.seed) * ARTIFACTS.length));
    g.drops.push({ id: g.nextDropId++, owner, type, x, y, harvestAt: 0 });
    return;
  }
}

/** Pick up drops once a friendly unit (or the home base) has been near them long enough. */
function harvestDrops(g: GameState): void {
  for (let i = g.drops.length - 1; i >= 0; i--) {
    const d = g.drops[i], base = g.bases[d.owner];
    const inRange = cheb(base.x, base.y, d.x, d.y) <= DROP_MAX + 4 * GRID_SCALE
      || g.units.some((u) => u.owner === d.owner && u.hp > 0 && !disabledTicksLeft(u,g.tick) && cheb(u.x, u.y, d.x, d.y) <= HARVEST_RADIUS);
    if (!inRange) { d.harvestAt = 0; continue; } // wandered off — reset the pickup
    if (d.harvestAt === 0) d.harvestAt = g.tick + HARVEST_TICKS; // start the pickup
    else if (g.tick >= d.harvestAt) { g.players[d.owner].artifacts[d.type]++; g.drops.splice(i, 1); }
  }
}

/** Combine two harvested artifact types into an active ultimate (consumes one of each). */
export function forgeUltimate(g: GameState, owner: number, a: number, b: number): boolean {
  const p = g.players[owner];
  if (!p || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= ARTIFACTS.length || b >= ARTIFACTS.length) return false;
  if (a === b ? p.artifacts[a] < 2 : p.artifacts[a] < 1 || p.artifacts[b] < 1) return false;
  const ult = ULTIMATES[ultimateKey(a, b)];
  if (!ult) return false;
  if (a === b) p.artifacts[a] -= 2; else { p.artifacts[a]--; p.artifacts[b]--; }
  p.ultimates.push({ id: ult.id, nextFire: g.tick }); // fires once immediately, then fireUltimates reschedules to +intervalSec; stacks if forged again
  return true;
}

/** Centre of the densest enemy knot within `radius` of any enemy unit — what strikes aim at. */
function densestEnemyCluster(g: GameState, owner: number, radius: number): { x: number; y: number } | null {
  const foes = g.units.filter((e) => e.owner !== owner && e.hp > 0);
  if (!foes.length) return null;
  let best = foes[0], bestN = -1;
  for (const c of foes) { const n = foes.reduce((a, e) => a + (cheb(c.x, c.y, e.x, e.y) <= radius ? 1 : 0), 0); if (n > bestN) { bestN = n; best = c; } }
  return { x: best.x, y: best.y };
}

/** Mobile waves deploy at HQ. Citadel fortifies its most advanced supplied position. */
function spawnElite(g: GameState, owner: number, id: string, plan: ForgePlan) {
  const base = g.bases[owner], dir = owner === 0 ? -1 : 1;
  const {unit, count, scale} = plan;
  const building = UNIT_STATS[unit].building;
  for (let i = 0; i < count; i++) {
    const pos = building ? freeTurretSlot(g, owner, true) : {
      x: base.x + (i - (count-1)/2) * 2 * GRID_SCALE,
      y: base.y + dir * 4 * GRID_SCALE,
    };
    if (!pos) break;
    const u = spawnUnit(g, owner, building ? null : "aggressive", unit, pos, scale);
    if (!u) break; // at capacity, never modify the last unit on the map
    u.hp = u.maxHp = Math.round(u.maxHp * plan.hpMult);
    u.dmgMult = plan.dmgMult;
    u.slowMult = plan.slowMult;
    u.scale = scale;
    u.forgeId = id;
    if (plan.regen) u.regen = plan.regen;
    if (building || !i) g.ufx.push({kind:"spawn", x:u.x, y:u.y, owner});
  }
}

/** Fire every player's active ultimates whose timer is up. */
function fireUltimates(g: GameState): void {
  for (let pi = 0; pi < g.players.length; pi++) {
    for (const act of g.players[pi].ultimates) {
      if (g.tick < act.nextFire) continue;
      const ult = ULTIMATES[act.id];
      if (!ult) continue;
      act.nextFire = g.tick + Math.round(ult.intervalSec * TICK_HZ);
      const eff = ult.effect;
      if (eff.kind === "spawn") {
        const player = g.players[pi];
        const plan = forgePlan(act.id, player.armyDoctrine, player.faction);
        if (plan) spawnElite(g, pi, act.id, plan);
        continue;
      }
      if (eff.kind === "heal") {
        for (const u of g.units) if (u.owner === pi && u.hp > 0) u.hp = Math.min(u.maxHp, u.hp + eff.amount);
        for (const e of g.units) if (e.owner !== pi && e.hp > 0 && g.units.some((u) => u.owner === pi && cheb(u.x, u.y, e.x, e.y) <= eff.radius)) e.hp -= eff.aoeDamage;
        g.ufx.push({ kind: ult.fx, x: g.bases[pi].x, y: g.bases[pi].y, owner: pi });
        continue;
      }
      // strike: hit the densest enemy knot; with no enemy units (e.g. forged at match start),
      // fall back to the enemy base so the visual still plays and the AoE lands on their base.
      const tgt = densestEnemyCluster(g, pi, eff.radius) ?? g.bases.find((_, bi) => bi !== pi) ?? null;
      if (!tgt) continue;
      for (const e of g.units) if (e.owner !== pi && e.hp > 0 && cheb(e.x, e.y, tgt.x, tgt.y) <= eff.radius) {
        if (eff.damage) e.hp -= eff.damage;
        if (eff.disableTicks) e.disabledUntil = Math.max(e.disabledUntil ?? 0,g.tick + eff.disableTicks);
        if (eff.pull) { const nx = e.x + sign(tgt.x - e.x) * GRID_SCALE, ny = e.y + sign(tgt.y - e.y) * GRID_SCALE; if (passable(g, nx, ny)) { e.x = nx; e.y = ny; } }
      }
      g.ufx.push({ kind: ult.fx, x: tgt.x, y: tgt.y, owner: pi });
    }
  }
}

/** Effective spec for a unit this tick: an active field-override wins over native
 *  doctrine; otherwise the unit runs its camp's compiled doctrine. */
function effectiveSpec(g: GameState, u: UnitState): BehaviorSpec {
  const fo = g.players[u.owner]?.fieldOrder; // active field tactic overrides native doctrine (until cancelled)
  if (fo && (fo.target === "all" || u.camp === fo.target)) return fo.ovr;
  if (!u.camp) return PRESET_SPECS.defensive; // building fallback (buildings never reach here)
  const camp = g.players[u.owner]?.camps.find((c) => c.id === u.camp);
  return camp ? camp.spec : PRESET_SPECS[u.camp];
}

type Target = { x: number; y: number; owner: number; ref: { hp: number }; unit?: UnitState };
// Prefer a good matchup among targets we can actually hit. Don't chase
// a distant counter target past a closer threat or outside the guard leash.
function selectEnemy(g: GameState, u: UnitState, range: number, leash?: number): Target | null {
  let best: Target | null = null, bestRank = -1, bestD = Infinity;
  const home = g.bases[u.owner], momentum = UNIT_STATS[u.unit].momentum;
  const reach = range + footOf(u) * 0.7;
  const consider = (ref: { x:number; y:number; owner:number; hp:number }, unit?: UnitState) => {
    const {x, y, owner} = ref;
    if (owner < 0 || owner === u.owner || ref.hp <= 0) return;
    if (leash != null && cheb(x,y,home.x,home.y) > leash) return;
    const d = cheb(u.x,u.y,x,y);
    // A target's footprint radius is capped at six cells. Skip distant
    // candidates before asking for their exact reach in crowded battles.
    if (d > reach + 6 && (bestRank > 0 || d >= bestD)) return;
    const category = targetClass(unit?.unit);
    const multiplier = effectiveness(u.unit, category);
    if (!multiplier) return;
    const inReach = d <= reach || (unit && d <= reach + footOf(unit) * 0.7);
    let rank = 0;
    if (inReach && (!momentum || inFireArc(u,x,y))) {
      // An aircraft's firing window is short. Engage it first on dual-role launchers.
      rank = category === "air" ? 3 : multiplier >= 1 ? 2 : 1;
    }
    if (rank > bestRank || (rank === bestRank && d < bestD)) {
      bestRank = rank; bestD = d;
      best = { x, y, owner, ref, unit };
    }
  };
  for (const e of g.units) consider(e,e);
  for (const b of g.bases) consider(b);
  for (const a of g.outposts) consider(a);
  return best;
}

const passable = (g: GameState, x: number, y: number) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H && g.passGrid[y * GRID_W + x] === 1;

// OCCUPANCY: every unit claims a round footprint (shared footprintOf — sized to its sprite) that no
// other unit in the same layer may enter: ground units block ground units, hovering aircraft block
// each other in the air, fast jets steer apart by wingspan instead. A bucketed spatial index (any
// number of units per bucket) is rebuilt each step and updated as units move, so later movers see
// earlier ones. A move is refused if it would enter OR deepen an overlap, but always allowed when it
// opens the gap — so a unit that ends up overlapped (spawn, ultimate pull) can always work itself free.
const BK = 8; // spatial bucket size, fine cells
const bucketKey = (x: number, y: number) => (Math.floor(y / BK) + 64) * 4096 + (Math.floor(x / BK) + 64);
let occ: Map<number, UnitState[]>[] | null = null; // [ground, air]
let occMaxFoot = 1;
const footOf = (u: UnitState): number => footprintOf(u.unit, u.scale ?? 1);
const layerOf = (u: UnitState): number => occLayerOf(u.unit);
function occAdd(u: UnitState) {
  const L = layerOf(u); if (!occ || L < 0) return;
  const k = bucketKey(u.x, u.y); let arr = occ[L].get(k); if (!arr) occ[L].set(k, (arr = [])); arr.push(u);
}
function occRemove(u: UnitState) {
  const L = layerOf(u); if (!occ || L < 0) return;
  const arr = occ[L].get(bucketKey(u.x, u.y)); if (!arr) return; const i = arr.indexOf(u); if (i >= 0) arr.splice(i, 1);
}
function buildOcc(g: GameState) {
  occ = [new Map(), new Map()]; occMaxFoot = 1;
  for (const u of g.units) { if (u.hp <= 0) continue; occAdd(u); occMaxFoot = Math.max(occMaxFoot, footOf(u)); }
}
// visit every other live unit in u's layer whose footprint could touch a footprint centred at (x, y)
function forNeighbors(u: UnitState, x: number, y: number, fn: (o: UnitState, need: number) => boolean | void): void {
  const L = layerOf(u); if (!occ || L < 0) return;
  const fu = footOf(u), reach = fu + occMaxFoot;
  for (let by = Math.floor((y - reach) / BK); by <= Math.floor((y + reach) / BK); by++)
    for (let bx = Math.floor((x - reach) / BK); bx <= Math.floor((x + reach) / BK); bx++) {
      const arr = occ[L].get((by + 64) * 4096 + (bx + 64)); if (!arr) continue;
      for (const o of arr) { if (o === u || o.hp <= 0) continue; if (fn(o, fu + footOf(o)) === true) return; }
    }
}
// would moving u to (x, y) enter or deepen an overlap with another unit's footprint?
function unitBlocked(u: UnitState, x: number, y: number): boolean {
  let blocked = false;
  forNeighbors(u, x, y, (o, need) => {
    const dx = o.x - x, dy = o.y - y;
    if (Math.abs(dx) >= need || Math.abs(dy) >= need) return;
    const dNew = Math.hypot(dx, dy); if (dNew >= need) return;
    if (dNew <= Math.hypot(o.x - u.x, o.y - u.y) + 1e-9) { blocked = true; return true; } // closer (or no better) inside the footprint
  });
  return blocked;
}
function placeUnit(u: UnitState, nx: number, ny: number) {
  const moved = bucketKey(u.x, u.y) !== bucketKey(nx, ny);
  if (moved) occRemove(u);
  u.x = nx; u.y = ny;
  if (moved) occAdd(u);
}
// SEPARATION: any unit still overlapping a neighbour (fresh spawn, ultimate pull, scale-up) steps one
// cell straight away from its deepest overlap. Deterministic: the mobile/newer unit of a pair yields.
function separate(g: GameState) {
  for (const u of g.units) {
    if (u.hp <= 0 || UNIT_STATS[u.unit].stationary || layerOf(u) < 0 || disabledTicksLeft(u,g.tick)) continue;
    let worst = 0, wx = 0, wy = 0;
    forNeighbors(u, u.x, u.y, (o, need) => {
      if (!UNIT_STATS[o.unit].stationary && o.id > u.id) return; // the other one yields this pair
      const dx = u.x - o.x, dy = u.y - o.y, d = Math.hypot(dx, dy), depth = need - d;
      if (depth > worst) { worst = depth; if (d < 1e-6) { const a = ((u.id * 2654435761) % 360) * (Math.PI / 180); wx = Math.cos(a); wy = Math.sin(a); } else { wx = dx / d; wy = dy / d; } }
    });
    if (worst <= 0.05) continue;
    const ang = Math.atan2(wy, wx);
    for (const off of [0, 0.785, -0.785, 1.571, -1.571]) { // straight away first, then fan out around obstacles
      const sx = Math.round(Math.cos(ang + off)), sy = Math.round(Math.sin(ang + off));
      if (!sx && !sy) continue;
      const nx = u.x + sx, ny = u.y + sy;
      if (!inBounds(nx, ny) || (layerOf(u) === 0 && !passable(g, nx, ny)) || unitBlocked(u, nx, ny)) continue;
      placeUnit(u, nx, ny); break; // nudge only — heading (dx, dy) is left alone so the hull doesn't spin
    }
  }
}
// nearest spot to (x, y) where a unit of this type/scale fits without overlapping anyone (spawns)
function freeSpotNear(g: GameState, type: UnitType, scale: number, x: number, y: number): { x: number; y: number } {
  const L = occLayerOf(type); if (L < 0) return { x, y };
  const f = footprintOf(type, scale);
  const fits = (cx: number, cy: number) => inBounds(cx, cy) && (L === 1 || passable(g, cx, cy)) &&
    g.units.every((o) => o.hp <= 0 || occLayerOf(o.unit) !== L || Math.hypot(o.x - cx, o.y - cy) >= f + footprintOf(o.unit, o.scale ?? 1));
  if (fits(x, y)) return { x, y };
  for (let r = 1; r <= 6 * GRID_SCALE; r++) // expanding square rings, scanned in a fixed order (deterministic)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (fits(x + dx, y + dy)) return { x: x + dx, y: y + dy };
    }
  return { x, y };
}
// edge-to-edge distance to a target (units have bodies — range is measured to the hull, not the centre)
const reachTo = (u: UnitState, t: { x: number; y: number; unit?: UnitState }) =>
  Math.max(0, cheb(u.x, u.y, t.x, t.y) - footOf(u) * 0.7 - (t.unit ? footOf(t.unit) * 0.7 : 0));

const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H;
const flying = (u: UnitState) => !!UNIT_STATS[u.unit].flying;
// Flying units ignore terrain and the ground layer, but hovering aircraft keep clear of each other (air layer).
const canEnter = (g: GameState, u: UnitState, x: number, y: number) =>
  inBounds(x, y) && (flying(u) || passable(g, x, y)) && !unitBlocked(u, x, y);
const moveUnit = (u: UnitState, x: number, y: number) => placeUnit(u, x, y);

const tryStep = (g: GameState, u: UnitState, dx: number, dy: number) => {
  if (dx === 0 && dy === 0) return false;
  const nx = u.x + dx, ny = u.y + dy;
  if (!canEnter(g, u, nx, ny)) return false; // blocked by terrain/unit (ground units only)
  u.dx = dx; u.dy = dy; moveUnit(u, nx, ny); return true; // record heading + occupancy
};

// Static flow fields know the terrain, but friendly formations change every tick.
// Search only when there is no free downhill step. Reuse scratch space and bound
// the number of searches so a crowd at a closed crossing can't stall the match.
const DETOUR_RADIUS = 32, SIDE = 2 * DETOUR_RADIUS + 1, CENTER = DETOUR_RADIUS * (SIDE + 1);
const parent = new Int16Array(SIDE * SIDE), queue = new Int16Array(SIDE * SIDE);
const DETOUR_BUDGET = 16;
let detoursLeft = 0;
// Reserve half the searches for the oldest deferred requests. Otherwise the
// first army in the decision loop can monopolize every tick at a busy rally.
const priority = new Set<number>();
function beginDetours(g: GameState) {
  priority.clear();
  const waiting = g.units.filter(u => u.rerouteAt != null && u.rerouteAt <= g.tick);
  waiting.sort((a,b) => a.rerouteAt! - b.rerouteAt! || a.id - b.id);
  for (const u of waiting.slice(0, DETOUR_BUDGET / 2)) {
    priority.add(u.id);
    u.rerouteAt = undefined;
  }
  detoursLeft = DETOUR_BUDGET - priority.size;
}

// A short detour uses the spatial index directly. For a long search the
// formation stays still until we return, so mark blocked cells just once.
// Reuse the parent grid. Only untouched cells can enter the queue later.
const DETOUR_SCAN_AFTER = 32;
function markBlockers(g: GameState, u: UnitState, left: number, top: number) {
  const layer = layerOf(u);
  if (layer < 0) return;
  const radius = footOf(u), limit = DETOUR_RADIUS + radius + occMaxFoot;
  for (const o of g.units) {
    if (o === u || o.hp <= 0 || Math.abs(o.x - u.x) > limit || Math.abs(o.y - u.y) > limit || layerOf(o) !== layer) continue;
    const need = radius + footOf(o);
    // Match unitBlocked: a unit already inside a footprint may move out.
    const prior = Math.hypot(o.x - u.x, o.y - u.y) + 1e-9;
    const x0 = Math.max(0, Math.floor(o.x - left - need)), x1 = Math.min(SIDE - 1, Math.ceil(o.x - left + need));
    const y0 = Math.max(0, Math.floor(o.y - top - need)), y1 = Math.min(SIDE - 1, Math.ceil(o.y - top + need));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const n = y * SIDE + x;
      if (parent[n] !== -1) continue;
      const d = Math.hypot(o.x - (left + x), o.y - (top + y));
      if (d < need && d <= prior) parent[n] = -2;
    }
  }
}

function findDetour(g: GameState, u: UnitState, tx: number, ty: number, field?: Int32Array) {
  const start = field ? field[u.y * GRID_W + u.x] : cheb(u.x, u.y, tx, ty);
  const left = u.x - DETOUR_RADIUS, top = u.y - DETOUR_RADIUS;
  // Stagger equal choices across the formation without randomness.
  const side = u.id % 2 ? 1 : -1;
  parent.fill(-1);
  parent[CENTER] = CENTER;
  queue[0] = CENTER;
  let tail = 1;
  for (let head = 0; head < tail; head++) {
    if (head === DETOUR_SCAN_AFTER) markBlockers(g, u, left, top);
    const k = queue[head], cx = k % SIDE, cy = Math.floor(k / SIDE);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const nx = cx + i * side, ny = cy + j * side;
      if (nx < 0 || ny < 0 || nx >= SIDE || ny >= SIDE) continue;
      const n = ny * SIDE + nx;
      if (parent[n] !== -1) continue;
      parent[n] = k;
      const x = left + nx, y = top + ny;
      if (head < DETOUR_SCAN_AFTER) {
        if (!canEnter(g, u, x, y)) continue;
      } else if (!inBounds(x, y) || (!flying(u) && !passable(g, x, y))) continue;
      const score = field ? field[y * GRID_W + x] : cheb(x, y, tx, ty);
      if (score < start) {
        // Stop at the first cell past the obstruction. Store in reverse for pop().
        const steps: number[] = [];
        for (let t = n; t !== CENTER; t = parent[t]) {
          steps.push((top + Math.floor(t / SIDE)) * GRID_W + left + t % SIDE);
        }
        return steps;
      }
      queue[tail++] = n;
    }
  }
  return null;
}

function followDetour(g: GameState, u: UnitState, tx: number, ty: number): boolean {
  const route = u.detour;
  if (!route) return false;
  // A new order, displacement or moving blocker invalidates the remaining path.
  if (route.at === u.y * GRID_W + u.x && g.tick <= route.until && cheb(tx, ty, route.tx, route.ty) <= 3) {
    const cell = route.steps.pop()!;
    const dx = cell % GRID_W - u.x, dy = Math.floor(cell / GRID_W) - u.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) === 1 && tryStep(g, u, dx, dy)) {
      route.at = cell;
      route.until = g.tick + 10;
      if (!route.steps.length) u.detour = undefined;
      return true;
    }
  }
  u.detour = undefined;
  return false;
}

// Ground units follow their terrain field. Hovering aircraft use distance alone.
// Commit to a side until clear, even if the first steps temporarily lead away.
function moveToward(g: GameState, u: UnitState, tx: number, ty: number, field?: Int32Array) {
  if (u.detour && followDetour(g, u, tx, ty)) return;
  const cur = field ? field[u.y * GRID_W + u.x] : cheb(u.x, u.y, tx, ty);
  if (cur === 0) return;
  let best = cur, tie = Infinity, bx = u.x, by = u.y;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const x = u.x + dx, y = u.y + dy;
    if (!inBounds(x, y)) continue;
    const score = field ? field[y * GRID_W + x] : cheb(x, y, tx, ty);
    if (score >= cur || score > best) continue;
    const direct = (tx - x) ** 2 + (ty - y) ** 2;
    if ((score === best && direct >= tie) || !canEnter(g, u, x, y)) continue;
    best = score; tie = direct; bx = x; by = y;
  }
  if (best < cur) {
    u.dx = bx - u.x; u.dy = by - u.y;
    placeUnit(u, bx, by);
    u.rerouteAt = undefined;
    return;
  }
  if ((u.rerouteAt ?? 0) > g.tick) return;
  if (!priority.delete(u.id)) {
    if (detoursLeft <= 0) {
      u.rerouteAt ??= g.tick;
      return;
    }
    detoursLeft--;
  }
  u.rerouteAt = undefined;
  const steps = findDetour(g, u, tx, ty, field);
  if (!steps) {
    // A recruit can fit into a gap among wounded allies but have no
    // path out. Only ask retreating troops to yield after a failed detour.
    const base = g.bases[u.owner];
    if (!flying(u) && cheb(u.x, u.y, base.x, base.y) <= 4 * GRID_SCALE &&
        cheb(tx, ty, base.x, base.y) > 8 * GRID_SCALE) {
      forNeighbors(u, u.x, u.y, (o, need) => {
        if (o.owner !== u.owner || o.camp === "builder" || UNIT_STATS[o.unit].stationary ||
            disabledTicksLeft(o, g.tick) || Math.hypot(o.x - u.x, o.y - u.y) >= need + Math.SQRT2) return;
        if (o.hp / o.maxHp < effectiveSpec(g, o).retreatHealthPct) o.clearingHQ = true;
      });
    }
    // A sealed lane can reopen. Check direct movement every step while waiting.
    u.rerouteAt = g.tick + 4 + u.id % 5;
    return;
  }
  u.detour = { tx, ty, at: u.y * GRID_W + u.x, until: g.tick + 10, steps };
  followDetour(g, u, tx, ty);
}

// Fast fixed-wing flyers (jets/banshees) never stop: they hold forward momentum and bank toward the
// target by a capped turn rate, so they overshoot and make WIDE sweeping passes (turn radius ≈ 1/FLY_TURN
// fine cells). `_hdg` is the persisted flight heading (radians); position becomes fractional (in the air).
const FLY_TURN = 0.038; // max radians turned per fine-cell step → very wide arcs (turn radius ≈ 26 fine cells)
const FLY_FIRE_ARC = 0.9; // can only fire on a target within ±~52° of its nose (ahead, never behind)
const REAR_ARC = 1.9; // heavy gunship: target must be >~109° off the nose (behind it) to be in the rear-gun arc
const FLY_OOB = 80; // how far (fine cells) a flyer may stray off-map to complete a wide bank before being pulled back
function inFireArc(u: UnitState, x: number, y: number) {
  const heading = (u as UnitState & {_hdg?:number})._hdg ??
    Math.atan2(u.dy || (u.owner === 0 ? -1 : 1), u.dx || 0.0001);
  let off = Math.atan2(y-u.y,x-u.x)-heading;
  while (off > Math.PI) off -= 2*Math.PI;
  while (off < -Math.PI) off += 2*Math.PI;
  return u.unit === "nod_dronewing" ? Math.abs(off) >= REAR_ARC : Math.abs(off) <= FLY_FIRE_ARC;
}
function flyMomentum(g: GameState, u: UnitState, tx: number, ty: number) {
  const h0 = (u as any)._hdg;
  const cur = typeof h0 === "number" ? h0 : Math.atan2(u.dy || (u.owner === 0 ? -1 : 1), u.dx || 0.0001);
  // desired direction = toward the target, plus an inward pull applied ONLY once past the map border,
  // so a flyer may briefly overshoot off-map and arc back at its true turn radius (never banks early).
  let ax = tx - u.x, ay = ty - u.y;
  const reach = Math.hypot(ax, ay) || 1;
  ax /= reach; ay /= reach; // unit vector toward target
  // JETS TAKE UP SPACE: every fixed-wing flyer steers to hold at least one wingspan of separation
  // from every other jet, friend or foe. The push ramps from 0 at a full wingspan to twice the
  // target pull when touching, so crowded jets peel apart but distant ones fly their mission.
  for (const f of g.units) {
    if (f.id === u.id || f.hp <= 0 || !UNIT_STATS[f.unit].momentum) continue;
    const sx = u.x - f.x, sy = u.y - f.y, d = Math.hypot(sx, sy);
    if (d >= JET_WINGSPAN) continue;
    if (d < 1e-6) { const a2 = ((u.id % 8) / 8) * 2 * Math.PI; ax += 2 * Math.cos(a2); ay += 2 * Math.sin(a2); continue; } // coincident — deterministic scatter
    const w = 2 * (1 - d / JET_WINGSPAN);
    ax += (sx / d) * w; ay += (sy / d) * w;
  }
  // only correct inward once actually PAST the border (bias grows with how far off), so a flyer may
  // briefly cross the edge and arc back at its own turn radius instead of banking early / sliding the wall.
  if (u.x < 0) ax += Math.min(2, -u.x / 15);
  else if (u.x > GRID_W - 1) ax -= Math.min(2, (u.x - (GRID_W - 1)) / 15);
  if (u.y < 0) ay += Math.min(2, -u.y / 15);
  else if (u.y > GRID_H - 1) ay -= Math.min(2, (u.y - (GRID_H - 1)) / 15);
  let diff = Math.atan2(ay, ax) - cur;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const turnCap = u.unit === "interceptor" ? FLY_TURN / 3 : FLY_TURN; // interceptor banks a third as hard → 3× turn radius
  const hdg = cur + Math.max(-turnCap, Math.min(turnCap, diff));
  (u as any)._hdg = hdg;
  u.dx = Math.cos(hdg); u.dy = Math.sin(hdg); // facing follows the flight path (renderer reads atan2(dy,dx))
  // ALWAYS advance — clamp into bounds so at worst it slides along the edge while banking away (never frozen).
  u.x = Math.max(-FLY_OOB, Math.min(GRID_W - 1 + FLY_OOB, u.x + Math.cos(hdg))); // brief off-map excursion allowed
  u.y = Math.max(-FLY_OOB, Math.min(GRID_H - 1 + FLY_OOB, u.y + Math.sin(hdg)));
}
function navigate(g: GameState, u: UnitState, tx: number, ty: number) {
  if (cheb(u.x, u.y, tx, ty) > 2 * GRID_SCALE) {
    const field = flowTo(g, tx, ty);
    if (field && field[u.y * GRID_W + u.x] < 1e9) {
      touchFlow(g, tx, ty);
      return moveToward(g, u, tx, ty, field);
    }
  }
  moveToward(g, u, tx, ty); // close range or off-field
}

function wander(g: GameState, u: UnitState) {
  // meander in ANY direction (incl. back toward base), only onto passable ground
  const dx = Math.round(hash01(u.id, g.tick >> 1) * 2) - 1; // -1 | 0 | 1
  const dy = Math.round(hash01(u.id + 7, g.tick >> 1) * 2) - 1;
  tryStep(g, u, dx, dy);
}

// Recon exploration: move AWAY from our own vision sources (units + base) toward the fog,
// so scouts fan out and uncover unseen map instead of milling around covered ground.
function explore(g: GameState, u: UnitState) {
  let rx = 0, ry = 0;
  const push = (sx: number, sy: number, w: number) => {
    const dx = u.x - sx, dy = u.y - sy, d = Math.sqrt(dx * dx + dy * dy);
    if (d < 0.5) { rx += 1; return; } // coincident -> arbitrary nudge
    if (d > 32 * GRID_SCALE) return; // only nearby coverage repels
    rx += (dx / d) * (w / d); ry += (dy / d) * (w / d); // closer/already-covered = stronger push outward
  };
  const base = g.bases[u.owner];
  push(base.x, base.y, 6); // leave home
  for (const f of g.units) if (f.owner === u.owner && f.id !== u.id) push(f.x, f.y, 1.6);
  if (Math.abs(rx) < 0.05 && Math.abs(ry) < 0.05) { wander(g, u); return; } // already isolated -> meander
  if (tryStep(g, u, sign(rx), sign(ry))) return;
  if (tryStep(g, u, sign(rx), 0)) return;
  if (tryStep(g, u, 0, sign(ry))) return;
  wander(g, u);
}

// Local center of mass of nearby friendly COMBATANTS (armed, mobile — no turrets/drones), used
// for pack cohesion. Returns null if the unit is alone. O(armed²) but armed counts are modest.
function packCenter(g: GameState, u: UnitState, R: number): { x: number; y: number } | null {
  let sx = 0, sy = 0, n = 0;
  for (const f of g.units) {
    if (f.owner !== u.owner || f.id === u.id) continue;
    const s = UNIT_STATS[f.unit];
    if (s.building || s.dmg <= 0) continue; // armed mobile only
    if (cheb(u.x, u.y, f.x, f.y) > R) continue;
    sx += f.x; sy += f.y; n++;
  }
  return n ? { x: sx / n, y: sy / n } : null;
}

const REPAIR_SECS = 30; // an aircraft repairs from its landing HP back to full over this long
const AIRSTRIP_BACK = 4 * GRID_SCALE; // cells behind a base (away from the field) where its aircraft land
const airstripOf = (g: GameState, owner: number) => {
  const b = g.bases[owner], dir = owner === 0 ? 1 : -1; // owner 0 base sits at the bottom → strip further down (behind it)
  return { x: b.x, y: Math.max(0, Math.min(GRID_H - 1, b.y + dir * AIRSTRIP_BACK)) };
};

function decide(g: GameState, u: UnitState) {
  if (disabledTicksLeft(u,g.tick)) return; // Cannot move or fire during a disable.
  if(u.hp<=0)return;
  const stats = UNIT_STATS[u.unit];
  const period = (n: number) => Math.max(1, Math.round(n * SPEED_MULT));
  const mods = playerMods(g, u.owner);
  const bonus = playerBonus(g, u.owner);
  // FRACTIONAL speed: accumulate cells/tick (no integer-period rounding, so the per-type ratio is
  // exact — a tank with moveEvery 2× a gunner's moves at exactly half a gunner's speed, always).
  //   cells/tick = (GRID_SCALE / moveEvery) × Engines-speedup ÷ (global × doctrine × morale slowdowns)
  const slow = SPEED_MULT / unitSpeedFactor(u.unit, mods) * moraleSpeedFactor(g.players[u.owner].morale) * (u.slowMult ?? 1);
  const cellsPerTick = stats.stationary ? 0 : (GRID_SCALE / stats.moveEvery) * bonus.speed / slow * (u.isolated?.74:1) * (stats.flying?1:g.front.weather.speed);
  const acc = ((u as any)._acc || 0) + cellsPerTick;
  const stepBoost = Math.floor(acc); // whole cells to advance this tick (0,1,2…)
  (u as any)._acc = acc - stepBoost; // carry the fraction
  const canMove = stepBoost > 0;
  // A fast pass can last less than a reload period. Loaded launchers can
  // react on entry, with one cooldown for both ground and air engagements.
  const launcher = firesRockets(u.unit);
  const reload = period(stats.attackEvery);
  const canAttack = launcher ? g.tick >= (u.rocketReadyAt ?? 0) : (g.tick + u.id) % reload === 0;

  // ONE-SHOT JET REARM (Fire/Tesla Jet): the shot is spent — fly home, land on the airstrip, and
  // reload for rearmSecs before hunting again. The jet also patches up to full while parked.
  if (u.rearming && stats.rearmSecs) {
    const strip = airstripOf(g, u.owner);
    if (cheb(u.x, u.y, strip.x, strip.y) > 3 * GRID_SCALE) { // still inbound — out of the fight
      (u as any)._rearmAt = undefined;
      if (canMove) for (let i = 0; i < stepBoost; i++) (stats.momentum ? flyMomentum(g, u, strip.x, strip.y) : moveToward(g, u, strip.x, strip.y));
    } else { // parked on the pad — reload (and mend) over exactly rearmSecs
      if ((u as any)._rearmAt == null) { (u as any)._rearmAt = g.tick; (u as any)._landHp = u.hp; }
      const t = Math.min(1, (g.tick - (u as any)._rearmAt) / (stats.rearmSecs * TICK_HZ));
      u.hp = (u as any)._landHp + (u.maxHp - (u as any)._landHp) * t;
      if (t >= 1) { u.hp = u.maxHp; u.rearming = false; (u as any)._rearmAt = undefined; } // loaded → rejoin the hunt
    }
    return;
  }

  // AIRCRAFT REPAIR: drop below 35% HP → break off, fly home to the airstrip, land, and repair to full
  // over REPAIR_SECS, then rejoin. Hysteresis: enter at <35%, leave only once fully repaired.
  if (stats.flying && u.hp < u.maxHp * 0.35) u.repairing = true;
  if (u.repairing) {
    const strip = airstripOf(g, u.owner);
    if (cheb(u.x, u.y, strip.x, strip.y) > 3 * GRID_SCALE) { // still inbound — fly home, out of the fight
      (u as any)._landAt = undefined;
      if (canMove) for (let i = 0; i < stepBoost; i++) (stats.momentum ? flyMomentum(g, u, strip.x, strip.y) : moveToward(g, u, strip.x, strip.y));
    } else { // landed on the pad — hold and repair to full over exactly REPAIR_SECS
      if ((u as any)._landAt == null) { (u as any)._landAt = g.tick; (u as any)._landHp = u.hp; }
      const t = Math.min(1, (g.tick - (u as any)._landAt) / (REPAIR_SECS * TICK_HZ));
      u.hp = (u as any)._landHp + (u.maxHp - (u as any)._landHp) * t;
      if (t >= 1) { u.hp = u.maxHp; u.repairing = false; (u as any)._landAt = undefined; } // fully repaired → rejoin
    }
    return;
  }
  if (!canMove && !canAttack) return; // between actions this tick — do nothing

  const range = stats.range * bonus.range + hgBonus(g, u.x, u.y); // Optics % + HIGH-GROUND reach (flat)
  const isScout = stats.dmg <= 0; // drones: never engage, just scout
  const atk = (t: Target) => {
    if (!canAttack) return;
    attack(g, u, t);
    if (launcher) u.rocketReadyAt = g.tick + reload;
  };

  // 0) stationary buildings fire at the best matchup within range
  if (stats.stationary) {
    const e = selectEnemy(g, u, range);
    if (e) { u.dx = sign(e.x - u.x); u.dy = sign(e.y - u.y); if (reachTo(u, e) <= range) atk(e); } // aim at target
    return;
  }

  // 0b) FAST FIXED-WING FLYERS (jets/banshees): never stop. Hold momentum and bank into wide turns —
  // sweep the selected enemy (or push the enemy base when none in sight), firing on the pass, then arc
  // back around. They overshoot rather than hover, so they can't "stall and fall".
  if (stats.momentum) {
    const tgt = isScout ? null : selectEnemy(g, u, range);
    const foeBase = g.bases.find((b) => b.owner !== u.owner);
    // air-to-air specialists never strafe the enemy base: with no aircraft to hunt they circle home airspace.
    const idleX = stats.airOnly || !foeBase ? g.bases[u.owner].x : foeBase.x;
    const idleY = stats.airOnly || !foeBase ? g.bases[u.owner].y : foeBase.y;
    let tx = tgt ? tgt.x : idleX;
    let ty = tgt ? tgt.y : idleY;
    // STAY BEHIND THE SCREEN: rather than charging the enemy, prefer to loiter just behind our own
    // ground front line so the planes aren't so exposed. Anchor on the friendly mobile ground combatant
    // closest to the enemy and hold a few cells back from it, on our side. (Still fire at anything in range.)
    // Air hunters skip this screen so they can intercept aircraft.
    if (tgt && !stats.airOnly) {
      let anchor: UnitState | null = null, bestD = Infinity;
      for (const f of g.units) {
        if (f.owner !== u.owner || f.hp <= 0 || f.id === u.id) continue;
        const fs = UNIT_STATS[f.unit];
        if (fs.flying || fs.stationary || fs.dmg <= 0) continue; // mobile GROUND combatants only
        const d = cheb(f.x, f.y, tgt.x, tgt.y);
        if (d < bestD) { bestD = d; anchor = f; }
      }
      if (anchor) { // hold ~5 cells behind the front-most ground unit, along the away-from-enemy axis
        const dx = anchor.x - tgt.x, dy = anchor.y - tgt.y, dd = Math.hypot(dx, dy) || 1, back = 5 * GRID_SCALE;
        tx = anchor.x + (dx / dd) * back;
        ty = anchor.y + (dy / dd) * back;
      }
    }
    if (tgt && reachTo(u,tgt) <= range && inFireArc(u,tgt.x,tgt.y)) {
      atk(tgt);
      if (canAttack && stats.rearmSecs) u.rearming = true;
    }
    if (canMove) for (let i = 0; i < stepBoost; i++) flyMomentum(g, u, tx, ty);
    return;
  }

  const spec = effectiveSpec(g, u);
  const myBase = g.bases[u.owner];
  // each move action advances `stepBoost` fine cells (see above) so fast units keep their speed.
  // ground units use global flow-field pathing (routes around cliffs); flying units (drones) ignore
  // terrain entirely and steer straight to the target.
  const fly = !!stats.flying;
  const mv = (tx: number, ty: number) => { if (canMove) for (let i = 0; i < stepBoost; i++) (fly ? moveToward(g, u, tx, ty) : navigate(g, u, tx, ty)); };
  const toBase = (owner: number) => { if (canMove) for (let i = 0; i < stepBoost; i++) (fly ? moveToward(g, u, g.bases[owner].x, g.bases[owner].y) : stepToBase(g, u, owner)); };
  const roam = () => { if (canMove) for (let i = 0; i < stepBoost; i++) explore(g, u); };

  if (u.clearingHQ && u.hp / u.maxHp >= spec.retreatHealthPct) u.clearingHQ = undefined;
  // Execute the current maneuver. Retain self-defense and the unit's retreat policy.
  const waypoint=destination(g,u);
  if(waypoint && u.hp/u.maxHp>=spec.retreatHealthPct){
    // The loose arrival radius for a rally can exceed a rifle's range.
    // Close the last few cells and fire when the actual objective is the HQ.
    const hq=g.bases[1-u.owner];
    const assault=!isScout&&!stats.airOnly&&waypoint.x===hq.x&&waypoint.y===hq.y;
    if(assault&&hq.hp>0&&reachTo(u,hq)<=range){
      atk({x:hq.x,y:hq.y,owner:hq.owner,ref:hq});
      return;
    }
    const foe=!isScout?selectEnemy(g,u,range):null;
    if(foe&&reachTo(u,foe)<=range){atk(foe);return;}
    if(foe&&dist(foe,waypoint)<45&&reachTo(u,foe)<range+28){mv(foe.x,foe.y);return;}
    if(assault||dist(u,waypoint)>(fly?16:7))mv(waypoint.x,waypoint.y);
    else if(fly)roam();
    return;
  }

  // Builder doctrine: roam to the nearest neutral outpost and claim it (engineers, not fighters)
  if (u.camp === "builder") {
    // engineers, not pacifists: if an enemy is contesting LOCALLY (e.g. another builder fighting over
    // the same outpost, or a threat closing in), break off and ENGAGE it — close to range and fire —
    // instead of passively channeling across the outpost from an enemy. Clear it, then resume capturing.
    const foe = selectEnemy(g, u, range);
    const foeDist = foe ? reachTo(u, foe) : Infinity;
    if (!isScout && foe && foeDist <= 12 * GRID_SCALE) {
      if (foeDist <= range) atk(foe); else mv(foe.x, foe.y);
      return;
    }
    let target: Outpost | null = null, td = Infinity;
    for (const a of g.outposts) if (a.owner < 0 && a.ruinedUntil<=g.tick) { const d = cheb(u.x, u.y, a.x, a.y); if (d < td) { td = d; target = a; } }
    if (!target) { roam(); return; } // none known → scout for more
    if (td > 2 * GRID_SCALE) mv(target.x, target.y); // else: hold and channel — the capture pass in step() advances progress
    return;
  }

  // 1) retreat if wounded past threshold
  if (u.hp / u.maxHp < spec.retreatHealthPct) {
    if (u.clearingHQ) {
      // Walk to the rear via ordinary collision and terrain checks.
      const side = u.owner ? -1 : 1;
      const x = myBase.x + side * ((u.id % 9) - 4) * GRID_SCALE;
      const y = myBase.y + side * 3 * GRID_SCALE;
      if (cheb(u.x, u.y, x, y) > GRID_SCALE) mv(x, y);
    } else if (cheb(u.x, u.y, myBase.x, myBase.y) > GRID_SCALE) toBase(u.owner);
    return;
  }

  const leash = spec.defendRadius == null ? undefined : spec.defendRadius * GRID_SCALE;
  const enemy = isScout ? null : selectEnemy(g, u, range, leash);
  const enemyDist = enemy ? reachTo(u, enemy) : Infinity;

  // 2) leashed defenders: only engage intruders near base, else return to guard ring
  if (!isScout && leash != null) {
    if (enemy) {
      if (enemyDist <= range) atk(enemy!);
      else mv(enemy!.x, enemy!.y);
    } else {
      // no intruder: hold a forward GUARD RING in front of the base (toward the enemy), not on top of
      // it. Each defender takes a slightly different angle across the frontal arc → a spread picket
      // line. Falls back to walking out there; the occupancy spacing keeps them from stacking.
      const foe = g.bases.find((b) => b.owner !== u.owner);
      const guardR = Math.max(4 * GRID_SCALE, Math.round(leash * 0.62)); // hold a wide perimeter, not hugging the base
      const ang = (foe ? Math.atan2(foe.y - myBase.y, foe.x - myBase.x) : 0) + (hash01(u.id, 7) - 0.5) * 1.5;
      const gx = Math.max(0, Math.min(GRID_W - 1, Math.round(myBase.x + Math.cos(ang) * guardR)));
      const gy = Math.max(0, Math.min(GRID_H - 1, Math.round(myBase.y + Math.sin(ang) * guardR)));
      if (cheb(u.x, u.y, gx, gy) > GRID_SCALE) mv(gx, gy); // march out to / hold the picket
    }
    return;
  }

  // 3) engage if an enemy is in range + within engageRange and we're aggressive enough (armed units only)
  const willEngage = !isScout && enemy && enemyDist <= range * VISION_MULT && enemyDist <= spec.engageRange * GRID_SCALE && hash01(u.id, g.tick) < 0.5 + spec.aggression / 2;
  if (willEngage) {
    if (enemyDist <= range) atk(enemy!);
    else mv(enemy!.x, enemy!.y);
    return;
  }

  // 3b) SUPPORT A NEARBY ALLY UNDER ATTACK: if a close ally is currently in a fight, rush to group up
  // with it and join the engagement. Deliberately short-ranged (SUPPORT_RADIUS) so it's local mutual
  // support, not a map-wide swarm. Armed units only; scouts keep scouting.
  if (!isScout && canMove) {
    let ally: UnitState | null = null, ad = SUPPORT_RADIUS + 1;
    for (const a of g.units) {
      if (a === u || a.owner !== u.owner || a.hp <= 0) continue;
      const last = underAttack.get(a.id);
      if (last === undefined || g.tick - last > SUPPORT_MEMORY) continue; // not currently in a fight
      const d = cheb(u.x, u.y, a.x, a.y);
      if (d <= SUPPORT_RADIUS && d < ad) { ad = d; ally = a; }
    }
    if (ally) {
      // close in: shoot the attacker if it's already in reach, else move onto the embattled ally
      if (enemy && enemyDist <= SUPPORT_RADIUS) { if (enemyDist <= range) atk(enemy!); else mv(enemy!.x, enemy!.y); }
      else mv(ally.x, ally.y);
      return;
    }
  }

  // 4) no engagement: drift by doctrine.
  //    forwardChance high for attack, ~0 for recon; wanderChance high for recon (roams, incl back);
  //    leftover probability = hold position (conservative). Defensive units are usually leashed above.
  const enemyBase = g.bases.find((b) => b.owner !== u.owner)!;
  // coarse time bucket: the drift decision persists ~8 ticks instead of re-rolling every tick, so
  // units commit to a behavior rather than flickering advance/hold/wander (the "disoriented" look).
  const roll = hash01(u.id, g.tick >> 3);
  const wanderChance = spec.explorationBias;
  const forwardChance = spec.aggression * (1 - spec.explorationBias);
  // an active RALLY point (player commitment, #5) redirects advancing units to concentrate there
  // until they arrive / it expires — then they resume pushing the enemy base.
  const rally = g.players[u.owner].rally;
  const rallyActive = rally && rally.until > g.tick && cheb(u.x, u.y, rally.x, rally.y) > 3 * GRID_SCALE;
  if (roll < wanderChance) {
    roam(); // recon: head toward the fog, away from already-seen ground
  } else if (roll < wanderChance + forwardChance) {
    if (rallyActive) { mv(rally!.x, rally!.y); return; } // converge on the rally/commitment point
    // PACK COHESION: if we've fallen behind the local group (farther from the enemy than the pack
    // center) and drifted loose from it, close back up; otherwise lead the advance with the pack.
    const pc = packCenter(g, u, PACK_RADIUS);
    const behind = pc && cheb(u.x, u.y, enemyBase.x, enemyBase.y) > cheb(pc.x, pc.y, enemyBase.x, enemyBase.y);
    if (pc && behind && cheb(u.x, u.y, pc.x, pc.y) > PACK_KEEP) mv(pc.x, pc.y); // straggler rejoins
    else toBase(enemyBase.owner); // advance on the enemy base (flow-field routed around terrain)
  } // else: hold position
}

function attack(g: GameState, u: UnitState, target: Target) {
  const stats = UNIT_STATS[u.unit];
  const category = targetClass(target.unit?.unit);
  const matchup = effectiveness(u.unit, category);
  if (!matchup) return;
  const mods = playerMods(g, u.owner);
  const b = playerBonus(g, u.owner); // percentage upgrades (multipliers; armor = damage-reduction fraction)
  // ACCURACY: base per-type hit chance, falling off with distance (point-blank reliable, the far
  // edge of range chancy). A little high-ground steadiness bonus rewards the heights.
  const dist = reachTo(u, target);
  const range = Math.max(1, stats.range * b.range + hgBonus(g, u.x, u.y)); // Optics % + high-ground reach
  const falloff = 1 - 0.45 * Math.min(1, dist / range); // 1.0 → ~0.55 across the range band
  const highSteady = 1 + 0.12 * (groundHeight(g, u.x, u.y) - groundHeight(g, target.x, target.y));
  const hitChance = Math.max(0.1, Math.min(0.98, stats.accuracy * g.front.weather.accuracy * falloff * highSteady * moraleAccFactor(g.players[u.owner].morale)));
  const hit = hash01(u.id + 91, g.tick) < hitChance; // decorrelated from movement/engage rolls
  if (target.unit) underAttack.set(target.unit.id, g.tick); // beacon: this ally is in a fight (hit or not)
  const airTarget = category === "air" ? target.unit?.unit : undefined;
  const splash = hit && !airTarget && u.forgeId ? FORGE_SPLASH[u.unit] : undefined;
  if (hit && airTarget && firesRockets(u.unit)) {
    // Direct rocket hits bypass HP, armor and damage modifiers, even on elite aircraft.
    target.ref.hp = 0;
  } else if (hit) {
    const dmg = stats.dmg * (u.isolated?.7:1) * b.damage * (stats.building ? mods.turretDmgMult : mods.dmgMult) * (u.dmgMult ?? 1); // Munitions % + doctrine + elite
    // high-ground rule: scale damage by elevation delta, clamped; Highland doctrine amplifies it.
    const dh = (groundHeight(g, u.x, u.y) - groundHeight(g, target.x, target.y)) * mods.highGroundMult;
    const mult = Math.max(HIGH_GROUND_MIN, Math.min(HIGH_GROUND_MAX, 1 + dh * HIGH_GROUND_GAIN));
    const dr = target.owner >= 0 ? playerBonus(g, target.owner).armor : 0; // defender's Armor upgrade → damage-reduction fraction
    // Keep fractional damage. A one-point floor would let rapid-fire
    // guns bypass the armor weakness and the defender's upgrades.
    const power = dmg * mult * (1 - dr);
    target.ref.hp -= power * matchup;
    if (splash) {
      // The only other side has the same armor upgrade as the direct target.
      // Re-evaluate the weapon's specialty for each neighbor, never count the
      // primary twice and don't spread rocket one-shots to nearby aircraft.
      for (const v of g.units) {
        if (v.owner===u.owner || v===target.ref || v.hp<=0 || UNIT_STATS[v.unit].flying) continue;
        const scale=blastScale(target,v,splash);
        if (!scale) continue;
        v.hp-=power*.65*scale*effectiveness(u.unit,targetClass(v.unit));
        underAttack.set(v.id,g.tick);
      }
      for (const a of g.outposts) if (a.owner===1-u.owner && a!==target.ref && a.hp>0)
        a.hp-=power*.65*blastScale(target,a,splash)*effectiveness(u.unit,"armor");
    }
  }
  if (g.shots.length < 240) g.shots.push({ ax: u.x, ay: u.y, bx: target.x, by: target.y, hit, kind: u.unit, owner: u.owner, scale: u.scale, airTarget, splash, tid: target.unit?.id }); // cosmetic, capped
}

export function startResearch(player: PlayerState, kind: OutpostBonusKind, tick: number) {
  const inv = INVESTMENTS.find(i => i.kind === kind);
  if (!inv || player.research) return false;
  const cost = investCost(inv.base, player.invest[kind]);
  if (player.resources < cost) return false;
  player.resources -= cost;
  player.queuedInvest = null;
  player.research = { kind, startedAt: tick, endsAt: tick + RESEARCH_SECONDS * TICK_HZ };
  return true;
}

export function step(g: GameState, researched?: (owner: number, kind: OutpostBonusKind) => void) {
  g.tick++;
  // Complete before this tick's income and production. A reload restores the same deadline.
  g.players.forEach((p, owner) => {
    if (!p.research || g.tick < p.research.endsAt) return;
    const {kind} = p.research;
    p.invest[kind]++;
    delete p.research;
    researched?.(owner, kind);
  });
  if(beforeTick(g))applyBridges(g);
  for(const p of g.players)if(p.rally&&p.rally.until<=g.tick)p.rally=null;
  // mirror each player's ACTIVE field tactic onto its units (for the client's override ring/label).
  // Persists while fieldOrder is set — incl. units trained later; clears the instant it's cancelled.
  for (const u of g.units) {
    if (UNIT_STATS[u.unit].building) continue;
    const fo = g.players[u.owner]?.fieldOrder;
    if (fo && (fo.target === "all" || u.camp === fo.target)) { u.overrideUntil = g.tick + 2; u.overrideLabel = fo.label; }
    else if (u.overrideUntil) { u.overrideUntil = 0; u.overrideLabel = ""; }
  }
  g.players.forEach((p, i) => (p.resources += INCOME_PER_TICK * playerMods(g, i).incomeMult * playerBonus(g, i).income)); // income (doctrine-scaled × Reactor %)
  // continuous production: each camp trains its unit at its rate (deterministic cadence)
  for (let pi = 0; pi < g.players.length; pi++) {
    let slots=CAP-g.units.filter(u=>u.owner===pi).length;
    const industry=1+.2*g.outposts.filter(a=>a.owner===pi&&a.linked&&a.facility==="Factory").length;
    const player = g.players[pi];
    // Free wings arrive even while saving for upgrades. At capacity hold one
    // reinforcement until a slot opens instead of accumulating a backlog.
    if (slots>0 && player.nextAirSupport != null && g.tick >= player.nextAirSupport) {
      const support = armyFor(player.armyDoctrine)?.support;
      if (support) {
        spawnUnit(g, pi, "aggressive", support.unit);
        slots--;
        player.nextAirSupport = g.tick + support.seconds * TICK_HZ;
      }
    }
    // Hold production only while saving. Funded research proceeds alongside production.
    if (player.queuedInvest && !startResearch(player, player.queuedInvest, g.tick)) continue;
    const trainable = trainableFor(player.faction);
    player.camps.forEach((camp, ci) => {
      const pct = camp.production.budgetPct;
      if (pct <= 0) return;
      const mix = camp.production.mix;
      const total = trainable.reduce((a, u) => a + (mix[u] || 0), 0);
      if (total <= 0) return;
      trainable.forEach((u, ui) => {
        const w = mix[u] || 0;
        if (w <= 0) return;
        const cost = unitCost(u, player.armyDoctrine); // doctrine-scaled train cost
        const spendShare = (pct / 100) * (w / total); // fraction of income on this unit
        const interval = Math.max(1, Math.round(cost / (INCOME_PER_TICK * industry * spendShare)));
        if ((g.tick + ci * 7 + ui * 13) % interval !== 0) return; // stagger camp×unit
        if (slots<=0||player.resources < cost) return;
        slots--; // bank can't cover it — skip
        player.resources -= cost;
        spawnUnit(g, pi, camp.id, u);
      });
    });
    // turret budget auto-builds a protective turret ring (savings = the unspent remainder)
    if (slots>0 && player.turretBudget > 0) {
      const turretType = FACTION_TURRET[player.faction];
      const tcost = unitCost(turretType, player.armyDoctrine);
      const interval = Math.max(1, Math.round((tcost * 100) / (INCOME_PER_TICK * player.turretBudget)));
      if ((g.tick + pi * 5) % interval === 0 && player.resources >= tcost) {
        const spot = freeTurretSlot(g, pi);
        if (spot) { player.resources -= tcost; spawnUnit(g, pi, null, turretType, spot); }
      }
    }
  }
  // occupancy: units have size — mark every unit's cell, then movement avoids occupied cells so no
  // two units stack. Updated incrementally as each unit moves, so the order is consistent.
  buildOcc(g);
  separate(g); // push apart anything still overlapping (spawns, ultimate pulls, elites that just scaled up)
  beginDetours(g);
  flowComputes = 0; // per-tick budget for new dynamic flow fields
  // morale: decay recent losses + booster, then recompute (used by decide() this tick)
  for (const p of g.players) {
    p.recentLosses *= 0.995; // ~14s half-life so a bad fight stings then fades
    p.moraleBoost = Math.max(0, p.moraleBoost - 0.35 / (30 * TICK_HZ)); // a booster lasts ~30s
  }
  g.players.forEach((p, i) => (p.morale = computeMorale(g, i)));
  // ARTIFACTS: regen elites, drip artifact drops near each base, harvest the ones in reach.
  for (const u of g.units) if (u.regen && u.hp>0) u.hp = Math.min(u.maxHp, u.hp + u.regen); // titan self-heal
  for (let pi = 0; pi < g.players.length; pi++) {
    const p = g.players[pi];
    if (g.tick >= p.nextDropTick && g.drops.filter((d) => d.owner === pi).length < DROP_CAP) { spawnDrop(g, pi); p.nextDropTick = g.tick + DROP_EVERY; }
  }
  harvestDrops(g);
  // decide() self-gates movement/attack per unit type (deterministic, staggered by id).
  for (const u of g.units) decide(g, u);
  occ = null;
  fireUltimates(g); // ULTIMATES: strikes/spawns/heals — strike kills flow through the casualty pass below
  for(const u of g.units)if(u.hp<=0){
    if(!UNIT_STATS[u.unit].building)g.players[u.owner].recentLosses++;
    g.front.commands[u.owner].lost++;
    g.front.commands[1-u.owner].kills++;
    g.deaths.push({ x:u.x,y:u.y,kind:u.unit,owner:u.owner,id:u.id,scale:u.scale });
  }
  for (const u of g.units) if (u.hp <= 0) underAttack.delete(u.id); // drop dead units from the support beacons
  g.units = g.units.filter((u) => u.hp > 0);
  afterTick(g,p=>computeVisibleState(g,p).units);
}

/** Next open turret-ring slot around any of a player's anchors (base + owned outposts). */
function freeTurretSlot(g: GameState, owner: number, forward = false): { x: number; y: number } | null {
  const posts = g.outposts.filter(a => a.owner === owner && a.linked && a.hp > 0);
  const enemy = g.bases[1-owner];
  if (forward) posts.sort((a,b) => Math.hypot(a.x-enemy.x,a.y-enemy.y) - Math.hypot(b.x-enemy.x,b.y-enemy.y));
  const anchors = forward ? [...posts,g.bases[owner]] : [g.bases[owner],...posts];
  for (const anchor of anchors) {
    for (const R of [5 * GRID_SCALE, 8 * GRID_SCALE]) {
      const n = Math.round(R * 1.4);
      const start = forward ? Math.atan2(enemy.y-anchor.y,enemy.x-anchor.x) : owner * 0.4;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + start;
        const x = Math.round(anchor.x + Math.cos(ang) * R);
        const y = Math.round(anchor.y + Math.sin(ang) * R);
        if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) continue;
        if (!passable(g, x, y)) continue;
        if (g.units.some((u) => u.owner === owner && UNIT_STATS[u.unit].building && Math.max(Math.abs(u.x - x), Math.abs(u.y - y)) <= 2 * GRID_SCALE)) continue;
        return { x, y };
      }
    }
  }
  return null; // all rings full
}

/** Public (wire) shape of a unit. */
function pub(u: UnitState): UnitState {
  return {
    id: u.id, owner: u.owner, camp: u.camp, unit: u.unit, dx: u.dx, dy: u.dy, x: u.x, y: u.y,
    hp: u.hp, maxHp: u.maxHp, overrideUntil: u.overrideUntil, overrideLabel: u.overrideLabel,
    isolated:u.isolated, forgeId:u.forgeId, scale: u.scale, disabledUntil: u.disabledUntil, repairing: u.repairing, // elites render bigger; frozen units show a stasis tint; aircraft show a repair cue
  };
}

/** Fog of war: what `player` can see. Own units/base always; enemy units/base only when
 *  within VISION of one of the player's units or base — so scouting (recon doctrine) pays off. */
/** A player's vision sources for this snapshot: base + each unit, with HIGH-GROUND-boosted radius.
 *  Computed once and reused (heightAt per own unit, not per candidate cell). */
function visionSources(g: GameState, player: number): { x: number; y: number; r: number }[] {
  const vm = playerMods(g, player).visionMult, vr = playerBonus(g, player).range; // vr = Optics range multiplier
  const out: { x: number; y: number; r: number }[] = [];
  const b = g.bases[player];
  if (b) out.push({ x: b.x, y: b.y, r: BASE_VISION * vm });
  for(const a of g.outposts)if(a.linked&&a.owner===player)out.push({x:a.x,y:a.y,r:a.facility==="Radar"?145:54});
  for (const u of g.units) if (u.owner === player) {
    const r = Math.min(VISION_CAP, (UNIT_STATS[u.unit].range * vr + hgBonus(g, u.x, u.y)) * VISION_MULT) * vm * g.front.weather.vision; // high ground sees far
    out.push({ x: u.x, y: u.y, r });
  }
  return out;
}

export function computeVisibleState(g: GameState, player: number): { units: UnitState[]; bases: BaseState[]; outposts: Outpost[] } {
  const src = visionSources(g, player);
  const visible = (x: number, y: number) => src.some((s) => cheb(s.x, s.y, x, y) <= s.r);
  return {
    units: g.units.filter((u) => u.owner === player || visible(u.x, u.y)).map(u => {
      const view = pub(u);
      // Only the owner knows the current retreat policy. Mirror the ground
      // movement decision without revealing its routing state to either side.
      if (u.owner === player && u.camp !== "builder" && u.hp > 0 &&
          !UNIT_STATS[u.unit].stationary && !UNIT_STATS[u.unit].flying &&
          !disabledTicksLeft(u, g.tick) && u.hp / u.maxHp < effectiveSpec(g, u).retreatHealthPct) {
        view.retreating = true;
      }
      return view;
    }),
    bases: g.bases.filter((b) => b.owner === player || visible(b.x, b.y)),
    outposts: g.outposts, // territory ownership is public, armies remain fog-filtered
  };
}

/** Shots `player` should see this broadcast: their own fire, or fire near their vision. */
export function visibleShots(g: GameState, player: number): Shot[] {
  const src = visionSources(g, player);
  const see = (x: number, y: number) => src.some((s) => cheb(s.x, s.y, x, y) <= s.r);
  return g.shots.filter((s) => s.owner === player || see(s.ax, s.ay) || see(s.bx, s.by));
}

/** Deaths `player` should see this broadcast: their own units, or deaths within their vision. */
export function visibleDeaths(g: GameState, player: number): Death[] {
  const src = visionSources(g, player);
  return g.deaths.filter((d) => d.owner === player || src.some((s) => cheb(s.x, s.y, d.x, d.y) <= s.r));
}

/** Ultimate-effect events `player` should see: their own, or any within their vision. */
export function visibleUfx(g: GameState, player: number): UltimateFx[] {
  const src = visionSources(g, player);
  return g.ufx.filter((f) => f.owner === player || src.some((s) => cheb(s.x, s.y, f.x, f.y) <= s.r));
}

/** Apply a field-general order as a time-boxed override on the targeted units. */
// Set the player's ACTIVE field tactic — it overrides doctrine for every matching unit (incl. units
// trained later) and PERSISTS until the player cancels it (clearFieldOrder). `rally`/`hold` map to
// the defensive override; `push` to the all-out attack override.
export function applyFieldOrder(g: GameState, owner: number, kind: "rally" | "defend" | "push", target: DoctrineId | "all", _durationTicks: number, label: string) {
  const k: "defend" | "push" = kind === "push" ? "push" : "defend";
  const ovr: BehaviorSpec =
    k === "push"
      ? clampSpec({ aggression: 1, engageRange: 30, retreatHealthPct: 0, explorationBias: 0, defendRadius: null })
      : clampSpec({ aggression: 0.4, engageRange: 8, retreatHealthPct: 0.1, explorationBias: 0, defendRadius: 13 });
  g.players[owner].fieldOrder = { kind: k, target, label, ovr };
}
export function clearFieldOrder(g: GameState, owner: number) { g.players[owner].fieldOrder = null; }
