// Unit types — orthogonal to doctrine. A unit's TYPE sets its stats (hp/speed/damage/cost/range);
// its CAMP (doctrine) sets its behavior. You pick both when you create a troop.
import type { OutpostBonusKind, UnitState } from "./types.js";

// The unit is operational again on the deadline tick, including after a reload.
export function disabledTicksLeft(u:UnitState, tick:number) {
  return Math.max(0,(u.disabledUntil ?? 0)-tick);
}
export type UnitType =
  | "flakTrooper" | "marksman" | "laserTrooper" | "flakTank"
  | "flakTower" | "arcTower" | "railTower" | "siegeTower"
  // ANTHROPIC (GDI-style) base + ultimate units — durable, powerful, slower.
  | "gunner" | "rocket" | "tank" | "humvee" | "drone" | "turret" | "baseturret"
  | "jet" | "interceptor" | "wraith" | "gunship" | "dronewing" | "firejet"
  | "mammoth" | "siege" | "warmech" | "titan"
  | "tesla" | "railwalker" | "spitter" | "spore" | "devourer" | "singularity"
  // OPENAI (Nod-style) base + ultimate units — fast, cheap, fragile.
  | "nod_flamer" | "nod_rocket" | "nod_lighttank" | "nod_buggy" | "nod_bike" | "nod_turret"
  | "nod_jet" | "nod_interceptor" | "nod_wraith" | "nod_gunship" | "nod_dronewing" | "nod_firejet"
  | "nod_mammoth" | "nod_siege" | "nod_warmech" | "nod_titan"
  | "nod_tesla" | "nod_railwalker" | "nod_spitter" | "nod_spore" | "nod_devourer" | "nod_singularity";

export type Faction = "anthropic" | "openai";
export const FACTIONS: Faction[] = ["anthropic", "openai"];
export const FACTION_META: Record<Faction, { label: string; blurb: string; color: number }> = {
  anthropic: { label: "Anthropic", blurb: "Durable, powerful, expensive — a robust turtle army.", color: 0xff8a1f }, // orange units
  openai: { label: "OpenAI", blurb: "Fast, cheap, fragile — a relentless rush army.", color: 0xc6ccd4 }, // light-grey units
};

// Spatial resolution multiplier (cells per axis vs. the original coarse grid). 4 → 16× cells
// on the same physical map: finer terrain + smoother movement. All cell-denominated distances
// below (range, vision, investment +range) are pre-multiplied so PHYSICAL reach is unchanged.
export const GRID_SCALE = 4;
export const DEFAULT_BUILD_RADIUS = 32 * GRID_SCALE;
// Global HP scale applied to every unit at spawn (higher = longer fights). Structures (bases/outposts) are unaffected.
export const UNIT_HP_MULT = 2;

// A unit has one profile. Only the two named specialist profiles cover
// two classes. Bases, turrets and outposts use the same column as armor.
export type TargetClass = "infantry" | "armor" | "air";
export const MATCHUPS = {
  infantry:    { infantry: 2,   armor: 0.1,  air: 0 },
  armor:       { infantry: 0.1, armor: 1.6,  air: 0 },
  air:         { infantry: 0.1, armor: 0.1,  air: 1.8 },
  infantryAir: { infantry: 1.5, armor: 0.1,  air: 1.3 },
  armorAir:    { infantry: 0.1, armor: 1.35, air: 1.3 },
  scout:       { infantry: 0,   armor: 0,    air: 0 },
} as const;
export type CombatRole = keyof typeof MATCHUPS;
export const ROLE_NAMES: Record<CombatRole, string> = {
  infantry: "Anti-infantry", armor: "Anti-armor & siege", air: "Anti-air",
  infantryAir: "Infantry + air specialist", armorAir: "Armor + air specialist", scout: "Unarmed scout",
};
export interface UnitTypeStats {
  role: CombatRole;
  /** A specialized loadout can reuse a deployed model with a different weapon. */
  model?: UnitType;
  label: string;
  maxHp: number;
  /** move one cell every N ticks — lower is faster. */
  moveEvery: number;
  /** land one hit every N ticks. */
  attackEvery: number;
  dmg: number;
  /** resource cost to create. */
  cost: number;
  /** attack reach in cells (1 = melee). Turrets reach far. */
  range: number;
  /** base chance to hit on target (0..1), before distance falloff — units can miss. */
  accuracy: number;
  /** stationary units never move (turrets). */
  stationary?: boolean;
  /** buildings are placed on the map (no training camp / doctrine). */
  building?: boolean;
  /** flying units (drones) ignore surface obstacles — water, mountains, cliffs. */
  flying?: boolean;
  /** summon-only units (ultimate spawns) — never trained or placed via the economy. */
  summon?: boolean;
  /** visual family for the client renderer (several summon types share an art family). Defaults to the type key. */
  family?: string;
  /** fast fixed-wing flyer: never stops — holds forward momentum and banks into wide sweeping turns. */
  momentum?: boolean;
  /** air-to-air specialist: can ONLY target flying units — ignores ground units, bases, and outposts. */
  airOnly?: boolean;
  /** after EVERY shot this unit must fly home and reload on the airstrip for this many seconds. */
  rearmSecs?: number;
  blurb: string;
}

export const UNIT_STATS: Record<UnitType, UnitTypeStats> = {
  // range is in (fine) cells = GRID_SCALE × the old coarse reach, so physical attack range is unchanged.
  // Forge-only weapons. Each keeps a single combat specialty and uses the
  // normal target selection, movement, research and weapon effects.
  flakTrooper: { label:"Flak Trooper", model:"rocket", role:"air", family:"gunner", summon:true,
    maxHp:17, moveEvery:4, attackEvery:3, dmg:5, cost:0, range:24, accuracy:.86, blurb:"rapid flak bursts against aircraft" },
  marksman: { label:"Rail Marksman", model:"nod_rocket", role:"armor", family:"gunner", summon:true,
    maxHp:11, moveEvery:5, attackEvery:8, dmg:16, cost:0, range:36, accuracy:.9, blurb:"long-range rail fire against armor and buildings" },
  laserTrooper: { label:"Laser Trooper", model:"gunner", role:"infantry", family:"gunner", summon:true,
    maxHp:14, moveEvery:4, attackEvery:3, dmg:6, cost:0, range:18, accuracy:.9, blurb:"focused anti-infantry beams, vulnerable at close range" },
  flakTank: { label:"Flak Tank", model:"tank", role:"air", family:"tank", summon:true,
    maxHp:56, moveEvery:6, attackEvery:3, dmg:7, cost:0, range:32, accuracy:.86, blurb:"mobile air defense with twin autocannons" },
  flakTower: { label:"Flak Tower", role:"air", family:"turret", summon:true, building:true, stationary:true,
    maxHp:58, moveEvery:9999, attackEvery:3, dmg:8, cost:0, range:52, accuracy:.91, blurb:"long-range flak protects the position from aircraft" },
  arcTower: { label:"Arc Tower", role:"infantry", family:"turret", summon:true, building:true, stationary:true,
    maxHp:21, moveEvery:9999, attackEvery:1, dmg:4, cost:0, range:32, accuracy:.9, blurb:"rapid electrical arcs sweep nearby infantry" },
  railTower: { label:"Rail Tower", role:"armor", family:"turret", summon:true, building:true, stationary:true,
    maxHp:20, moveEvery:9999, attackEvery:8, dmg:30, cost:0, range:58, accuracy:.91, blurb:"piercing rail fire breaks armor from a distance" },
  siegeTower: { label:"Siege Battery", role:"armor", family:"turret", summon:true, building:true, stationary:true,
    maxHp:33, moveEvery:9999, attackEvery:10, dmg:18, cost:0, range:70, accuracy:.79, blurb:"long-range artillery punishes armor and structures" },
  // ANTHROPIC (GDI) base roster — conventional, durable, costlier.
  gunner: { label: "Minigunner",        role: "infantry",    maxHp: 28,    moveEvery: 4, attackEvery: 3, dmg: 3, cost: 50, range: 4, accuracy: 0.72, family: "gunner", blurb: "minigun tears through infantry, weak against armor" },
  rocket: { label: "Rocket Trooper",    role: "armorAir",    maxHp: 16,    moveEvery: 4, attackEvery: 7, dmg: 8, cost: 110, range: 8, accuracy: 0.82, family: "gunner", blurb: "fragile anti-tank and air specialist, slow reload" },
  tank: { label: "Medium Tank",       role: "armor",       maxHp: 80,    moveEvery: 8, attackEvery: 6, dmg: 6, cost: 150, range: 4, accuracy: 0.8, family: "tank", blurb: "armored line unit, shells vehicles and buildings" },
  humvee: { label: "APC",               role: "infantry",    maxHp: 38,    moveEvery: 2, attackEvery: 4, dmg: 2, cost: 40, range: 4, accuracy: 0.6, family: "humvee", blurb: "fast infantry escort with light machine guns" },
  drone: { label: "Orca Scout",        role: "scout",       maxHp: 2.5,   moveEvery: 1,     attackEvery: 99, dmg: 0, cost: 90, range: 44, accuracy: 0, flying: true, family: "drone", blurb: "unarmed, huge vision, flies over terrain" },
  turret: { label: "Guard Tower",       role: "infantry",    maxHp: 66,    moveEvery: 9999, attackEvery: 5, dmg: 5, cost: 220, range: 28, accuracy: 0.85, stationary: true, building: true, family: "turret", blurb: "anti-infantry strongpoint" },
  baseturret: { label: "Base Cannon",       role: "armorAir",    maxHp: 58,    moveEvery: 9999, attackEvery: 8, dmg: 11, cost: 0, range: 48, accuracy: 0.9, stationary: true, building: true, family: "turret", blurb: "long-range anti-armor and air defense, vulnerable to infantry" },

  // Summoned units specialize by target class. High sustained fire, burst or reach costs durability.
  // Power is balanced across damage / durability / mobility / range: high firepower comes with low HP,
  // heavy armor comes with crawling speed, swarms trade per-unit strength for numbers, etc. =====
  // AIR — fast & flying, but lightly armored.
  jet:         { label: "Fighter Jet",       role: "air",         maxHp: 11.25, moveEvery: 0.5,   attackEvery: 3, dmg: 6, cost: 0, range: 7 * GRID_SCALE,  accuracy: 0.85, flying: true, momentum: true, summon: true, family: "jet",       blurb: "fast missile fighter, weak ground attack" },
  interceptor: { label: "Interceptor",       role: "air",         maxHp: 9.5,   moveEvery: 0.335, attackEvery: 2, dmg: 9, cost: 0, range: 8 * GRID_SCALE,  accuracy: 0.9,  flying: true, momentum: true, summon: true, family: "jet",       blurb: "very fast aircraft hunter, fragile" },
  wraith:      { label: "Wraith",            role: "armorAir",    maxHp: 9,     moveEvery: 1,     attackEvery: 5, dmg: 14, cost: 0, range: 12 * GRID_SCALE, accuracy: 0.9,  flying: true, momentum: true, summon: true, family: "jet",       blurb: "fragile long-range missile strike aircraft" },
  gunship:     { label: "Gunship",           role: "infantryAir", maxHp: 32.5,  moveEvery: 1.5,   attackEvery: 3, dmg: 4, cost: 0, range: 7 * GRID_SCALE,  accuracy: 0.85, flying: true, summon: true, family: "gunship",   blurb: "rapid cannon against infantry and aircraft" },
  dronewing:   { label: "Drone Swarm",       role: "air",         maxHp: 3.5,   moveEvery: 1,     attackEvery: 4, dmg: 3, cost: 0, range: 6 * GRID_SCALE,  accuracy: 0.7,  flying: true, summon: true, family: "drone",     blurb: "small, fragile air patrol drones" },
  firejet:     { label: "Fire Jet",          role: "air",         maxHp: 8,     moveEvery: 1.5,   attackEvery: 3, dmg: 9, cost: 0, range: 4 * GRID_SCALE, accuracy: 0.95, flying: true, momentum: true, summon: true, airOnly: true, rearmSecs: 30, family: "jet", blurb: "hunts aircraft only, 30s reload at base" },
  // ARMOR — durable, but slow.
  mammoth:     { label: "Mammoth Tank",      role: "armor",       maxHp: 120,   moveEvery: 10, attackEvery: 10, dmg: 8, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.85, summon: true, family: "tank",                  blurb: "heavy armor with a slow anti-armor cannon" },
  siege:       { label: "Siege Crawler",     role: "armor",       maxHp: 27,    moveEvery: 12, attackEvery: 7, dmg: 22, cost: 0, range: 11 * GRID_SCALE, accuracy: 0.9,  summon: true, family: "tank",                  blurb: "long-range bombardment, needs protection" },
  warmech:     { label: "War Mech",          role: "infantry",    maxHp: 43,    moveEvery: 7,  attackEvery: 4, dmg: 6, cost: 0, range: 6 * GRID_SCALE,  accuracy: 0.85, summon: true, family: "mech",                  blurb: "sustained anti-infantry fire" },
  titan:       { label: "Regen Titan",       role: "infantry",    maxHp: 114,   moveEvery: 8,  attackEvery: 7, dmg: 4, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.8,  summon: true, family: "mech",                  blurb: "self-repairing shield with light machine guns" },
  // ENERGY — high firepower, but fragile.
  tesla:       { label: "Tesla Coil",        role: "infantry",    maxHp: 22,    moveEvery: 4,  attackEvery: 1, dmg: 4, cost: 0, range: 7 * GRID_SCALE,  accuracy: 0.8,  summon: true, family: "tesla",                 blurb: "rapid anti-infantry arcs on a delicate chassis" },
  railwalker:  { label: "Railgun Walker",    role: "armor",       maxHp: 18,    moveEvery: 6,  attackEvery: 8, dmg: 34, cost: 0, range: 14 * GRID_SCALE, accuracy: 0.92, summon: true, family: "walker",                blurb: "extreme range, thin armor, slow reload" },
  spitter:     { label: "Acid Spitters",     role: "infantry",    maxHp: 24,    moveEvery: 3,  attackEvery: 4, dmg: 5, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.8,  summon: true, family: "swarmling",             blurb: "fragile mid-range infantry hunters" },
  // BIO — numbers & regeneration, but weak individually.
  spore:       { label: "Spore Swarm",       role: "air",         maxHp: 12,    moveEvery: 2,  attackEvery: 4, dmg: 2, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.65, summon: true, family: "swarmling",             blurb: "expendable anti-air swarm" },
  devourer:    { label: "Devourer Pack",     role: "infantry",    maxHp: 40,    moveEvery: 3,  attackEvery: 5, dmg: 4, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.75, summon: true, family: "swarmling",             blurb: "regenerating anti-infantry pack" },
  // GRAVITY — control by zoning with reach, but slow.
  singularity: { label: "Singularity",       role: "armor",       maxHp: 24,    moveEvery: 4.5,   attackEvery: 6, dmg: 10, cost: 0, range: 15 * GRID_SCALE, accuracy: 0.9,  flying: true, summon: true, family: "orb",       blurb: "slow floating siege platform with extreme range" },

  // ===== OPENAI (Nod) ROSTER — same roles/families as Anthropic, but faster, cheaper, and frailer (rush). =====
  // base roster (attack / defense / builder / recon + turret)
  nod_flamer:    { label: "Flamethrower",      role: "infantry",    maxHp: 18,    moveEvery: 4,  attackEvery: 3, dmg: 4, cost: 50,  range: 3,            accuracy: 0.85, family: "gunner",  blurb: "close-range anti-infantry fire, very fragile" },
  nod_rocket:    { label: "Missile Squad",     role: "armorAir",    maxHp: 13,    moveEvery: 3,  attackEvery: 7, dmg: 8, cost: 90,  range: 8,            accuracy: 0.82, family: "gunner", blurb: "fragile anti-tank and air specialist, slow reload" },
  nod_lighttank: { label: "Light Tank",        role: "armor",       maxHp: 60,    moveEvery: 5,  attackEvery: 5, dmg: 6, cost: 120, range: 4,            accuracy: 0.8,  family: "tank",    blurb: "fast anti-armor cannon with lighter plating" },
  nod_buggy:     { label: "Buggy",             role: "infantry",    maxHp: 32,    moveEvery: 1,  attackEvery: 3, dmg: 2, cost: 40,  range: 4,            accuracy: 0.6,  family: "humvee",  blurb: "fast anti-infantry raider" },
  nod_bike:      { label: "Recon Bike",        role: "air",         maxHp: 16,    moveEvery: 1,  attackEvery: 4, dmg: 2, cost: 60,  range: 5,            accuracy: 0.7,  family: "humvee",  blurb: "mobile anti-air rockets, weak ground attack" },
  nod_turret:    { label: "Nod Turret",        role: "infantry",    maxHp: 54,    moveEvery: 9999, attackEvery: 4, dmg: 5, cost: 190, range: 26,          accuracy: 0.85, stationary: true, building: true, family: "turret", blurb: "rapid anti-infantry strongpoint" },
  // ultimate roster — Nod variants of each archetype (less HP, a touch faster, faster fire)
  nod_jet:         { label: "Venom Wing",        role: "air",         maxHp: 9,     moveEvery: 0.5,   attackEvery: 3, dmg: 6, cost: 0, range: 7 * GRID_SCALE,  accuracy: 0.85, flying: true, momentum: true, summon: true, family: "jet",       blurb: "fast missile fighter, weak ground attack" },
  nod_interceptor: { label: "Banshee",           role: "air",         maxHp: 7.5,   moveEvery: 0.5,   attackEvery: 2, dmg: 9, cost: 0, range: 8 * GRID_SCALE,  accuracy: 0.9,  flying: true, momentum: true, summon: true, family: "jet",       blurb: "very fast aircraft hunter, fragile" },
  nod_wraith:      { label: "Stealth Bomber",    role: "armorAir",    maxHp: 7,     moveEvery: 1,     attackEvery: 5, dmg: 13, cost: 0, range: 12 * GRID_SCALE, accuracy: 0.9,  flying: true, momentum: true, summon: true, family: "jet",       blurb: "fragile long-range missile strike aircraft" },
  nod_gunship:     { label: "Apache Gunship",    role: "infantryAir", maxHp: 26,    moveEvery: 1.5,   attackEvery: 3, dmg: 4, cost: 0, range: 7 * GRID_SCALE,  accuracy: 0.85, flying: true, summon: true, family: "gunship",   blurb: "rapid cannon against infantry and aircraft" },
  nod_dronewing:   { label: "Heavy Gunship",     role: "infantry",    maxHp: 17,    moveEvery: 2.5,   attackEvery: 2, dmg: 8, cost: 0, range: 8 * GRID_SCALE,  accuracy: 0.85, flying: true, momentum: true, summon: true, family: "gunship",   blurb: "fragile, powerful rear-facing anti-infantry guns" },
  nod_firejet:     { label: "Tesla Jet",         role: "air",         maxHp: 7,     moveEvery: 1.5,   attackEvery: 3, dmg: 9, cost: 0, range: 4 * GRID_SCALE, accuracy: 0.95, flying: true, momentum: true, summon: true, airOnly: true, rearmSecs: 30, family: "jet", blurb: "hunts aircraft only, 30s reload at base" },
  nod_mammoth:     { label: "Tiberium Behemoth", role: "armor",       maxHp: 96,    moveEvery: 9,  attackEvery: 9, dmg: 8, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.85, summon: true, family: "tank",                  blurb: "heavy armor with a slow anti-armor railgun" },
  nod_siege:       { label: "Artillery Crawler", role: "armorAir",    maxHp: 21,    moveEvery: 10, attackEvery: 6, dmg: 21, cost: 0, range: 11 * GRID_SCALE, accuracy: 0.9,  summon: true, family: "tank",                  blurb: "fragile long-range rocket battery for armor and air" },
  nod_warmech:     { label: "Cyborg Commando",   role: "armor",       maxHp: 36,    moveEvery: 6,  attackEvery: 3, dmg: 8, cost: 0, range: 6 * GRID_SCALE,  accuracy: 0.85, summon: true, family: "mech",                  blurb: "rapid anti-armor cannon on a light chassis" },
  nod_titan:       { label: "Cyborg Reaper",     role: "infantry",    maxHp: 92,    moveEvery: 7,  attackEvery: 7, dmg: 4, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.8,  summon: true, family: "mech",                  blurb: "self-repairing shield with a light autocannon" },
  nod_tesla:       { label: "Laser Coil",        role: "infantry",    maxHp: 18,    moveEvery: 3,  attackEvery: 1, dmg: 4, cost: 0, range: 7 * GRID_SCALE,  accuracy: 0.8,  summon: true, family: "tesla",                 blurb: "rapid anti-infantry laser with weak shielding" },
  nod_railwalker:  { label: "Obelisk Walker",    role: "armor",       maxHp: 15,    moveEvery: 5,  attackEvery: 7, dmg: 32, cost: 0, range: 14 * GRID_SCALE, accuracy: 0.92, summon: true, family: "walker",                blurb: "extreme range, thin armor, slow reload" },
  nod_spitter:     { label: "Chem Spitters",     role: "air",         maxHp: 20,    moveEvery: 3,  attackEvery: 4, dmg: 5, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.8,  summon: true, family: "swarmling",             blurb: "fragile anti-air squad" },
  nod_spore:       { label: "Visceroid Swarm",   role: "air",         maxHp: 10,    moveEvery: 2,  attackEvery: 4, dmg: 2, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.65, summon: true, family: "swarmling",             blurb: "expendable anti-air swarm" },
  nod_devourer:    { label: "Tiberium Fiends",   role: "armorAir",    maxHp: 23,    moveEvery: 3,  attackEvery: 4, dmg: 5, cost: 0, range: 5 * GRID_SCALE,  accuracy: 0.75, summon: true, family: "swarmling",             blurb: "regenerating anti-armor and air pack" },
  nod_singularity: { label: "Rift Generator",    role: "armor",       maxHp: 20,    moveEvery: 4,     attackEvery: 5, dmg: 10, cost: 0, range: 15 * GRID_SCALE, accuracy: 0.9,  flying: true, summon: true, family: "orb",       blurb: "slow floating siege platform with extreme range" },
};

export const UNIT_TYPES = Object.keys(UNIT_STATS) as UnitType[];

export const RESEARCH_SECONDS = 60;
// Permanent, repeatable investments — each level adds to that player's army-wide bonus.
// (kind matches the outpost bonus pool, so they stack.) Cost escalates per level.
export const INVESTMENTS: { kind: OutpostBonusKind; label: string; amount: number; base: number; effect: string }[] = [
  { kind: "damage", label: "Munitions", amount: 1, base: 120, effect: "damage +%" },
  { kind: "hp", label: "Health", amount: 5, base: 120, effect: "max HP +%" },
  { kind: "armor", label: "Armor", amount: 1, base: 150, effect: "damage reduction +%" },
  { kind: "range", label: "Optics", amount: GRID_SCALE, base: 170, effect: "range & sight +%" },
  { kind: "speed", label: "Engines", amount: 1, base: 160, effect: "move speed +%" },
  { kind: "income", label: "Reactor", amount: 1, base: 140, effect: "income +%" },
];
export const investCost = (base: number, level: number) => base * (level + 1);

// Army upgrades are PERCENTAGE-based with DIMINISHING RETURNS. `levels` = purchased investment levels
// + owned outposts of that kind; they map to a bonus fraction that asymptotes toward `cap` (each level
// adds a shrinking slice, so the 1st level matters most and stacking never runs away). income/range/hp/
// damage/speed are used as MULTIPLIERS (1 + frac); armor is a damage-REDUCTION fraction.
export const BONUS_CURVE: Record<OutpostBonusKind, { cap: number; decay: number }> = {
  damage: { cap: 1.0, decay: 0.75 },
  hp: { cap: 1.2, decay: 0.78 },
  armor: { cap: 0.55, decay: 0.75 },
  range: { cap: 0.5, decay: 0.72 },
  speed: { cap: 0.5, decay: 0.75 },
  income: { cap: 1.5, decay: 0.8 },
};
export const OUTPOST_LEVELS = 2; // each owned outpost of a kind ≈ this many purchased investment levels
export const bonusFrac = (kind: OutpostBonusKind, levels: number): number => {
  const c = BONUS_CURVE[kind];
  return c.cap * (1 - Math.pow(c.decay, Math.max(0, levels)));
};

// Units see far beyond their attack range; a base reveals a fixed radius.
export const VISION_MULT = 9;
export const VISION_CAP = 42 * GRID_SCALE; // so a long-range scout can't reveal the entire map
export const BASE_VISION = 20 * GRID_SCALE;
export const visionOf = (u: UnitType) => Math.min(VISION_CAP, UNIT_STATS[u].range * VISION_MULT);
// Simulation and rendering share one exhaustive weapon roster.
export type WClass = "mg" | "hmg" | "gatling" | "autocannon" | "cannon" | "heavy" | "artillery" | "rocket" | "mlrs" | "missile" | "flame" | "laser" | "obelisk" | "tesla" | "rail";
const WEAPON_OF: Record<UnitType, WClass> = {
  flakTrooper:"autocannon", marksman:"rail", laserTrooper:"laser", flakTank:"autocannon",
  flakTower:"autocannon", arcTower:"tesla", railTower:"rail", siegeTower:"artillery",
  gunner: "mg", spitter: "mg", nod_spitter: "rocket", rocket: "rocket", nod_rocket: "rocket", nod_bike: "rocket", nod_flamer: "flame",
  humvee: "hmg", nod_buggy: "hmg", devourer: "hmg", nod_devourer: "rocket", titan: "hmg", nod_titan: "autocannon",
  turret: "autocannon", nod_turret: "gatling", baseturret: "heavy", warmech: "autocannon", nod_warmech: "cannon",
  tank: "cannon", nod_lighttank: "cannon", mammoth: "heavy", nod_mammoth: "rail", siege: "artillery", nod_siege: "mlrs",
  tesla: "tesla", nod_tesla: "laser", railwalker: "rail", nod_railwalker: "obelisk", singularity: "rail", nod_singularity: "heavy",
  gunship: "autocannon", nod_gunship: "autocannon", nod_dronewing: "hmg", spore: "rocket", nod_spore: "rocket",
  drone: "mg", // unarmed scout, never fires
  jet: "missile", interceptor: "missile", wraith: "missile", firejet: "missile", dronewing: "missile",
  nod_jet: "missile", nod_interceptor: "missile", nod_wraith: "missile", nod_firejet: "missile",
};
export const weaponOf = (kind: UnitType): WClass => WEAPON_OF[kind];
export const isRocketWeapon = (w: WClass) => w === "rocket" || w === "mlrs" || w === "missile";
export const firesRockets = (t: UnitType) => UNIT_STATS[t].dmg > 0 && isRocketWeapon(weaponOf(t));

/** No unit type means a bare HQ or outpost. Light vehicles and mechs count as armor. */
export function targetClass(t?: UnitType): TargetClass {
  if (!t) return "armor";
  const s = UNIT_STATS[t];
  if (s.flying) return "air";
  return s.family === "gunner" || s.family === "swarmling" ? "infantry" : "armor";
}
export function effectiveness(t: UnitType, against: TargetClass): number {
  const s = UNIT_STATS[t];
  if (s.airOnly && against !== "air") return 0;
  return MATCHUPS[s.role][against];
}
export const canTargetAir = (t: UnitType) => effectiveness(t, "air") > 0;
export const isSpecialist = (t: UnitType) => {
  const role = UNIT_STATS[t].role;
  return role === "armorAir" || role === "infantryAir";
};
export const roleName = (t: UnitType) => ROLE_NAMES[UNIT_STATS[t].role];

// Jets take up airspace: every fixed-wing flyer steers to keep at least one wingspan clear of every
// other jet, friend or foe (in fine cells — roughly the width of the rendered jet sprite).
export const JET_WINGSPAN = 3 * GRID_SCALE;
// OCCUPANCY: every unit claims a round footprint (radius in fine cells) that no other unit in the same
// layer may enter — sized to the baked sprite so hulls never visibly overlap. Ground units share the
// ground layer; hovering aircraft (helos, drones, hover platforms) share the air layer; fast jets keep
// their own wingspan separation instead. Ultimate elites render at scale², so their footprint follows.
// radii ≈ the model's half-length in art px ÷ ~6.4 px per fine cell (so hulls never overlap end-to-end)
const FOOT_FAMILY: Record<string, number> = { gunner: 0.9, humvee: 2.4, tank: 2.7, turret: 2.4, drone: 2.0, gunship: 2.9, mech: 1.8, walker: 2.4, tesla: 2.1, swarmling: 1.0, orb: 2.7, jet: 0 };
const FOOT_TYPE: Partial<Record<UnitType, number>> = {
  nod_buggy: 1.7, nod_bike: 1.2, nod_lighttank: 2.6, mammoth: 3.5, nod_mammoth: 3.3, siege: 2.8, nod_siege: 2.3,
  baseturret: 3.2, nod_turret: 1.8, titan: 2.1, nod_warmech: 1.4, nod_titan: 1.7, nod_railwalker: 2.1, nod_tesla: 2.3,
  spore: 0.8, nod_spore: 0.8, devourer: 1.6, nod_devourer: 1.6, dronewing: 0.9,
};
export const footprintOf = (t: UnitType, scale = 1): number =>
  Math.min(6, (FOOT_TYPE[t] ?? FOOT_FAMILY[UNIT_STATS[t].family ?? t] ?? 1) * scale * scale);
/** 0 = ground, 1 = hovering air, -1 = no footprint (fast jets: wingspan steering instead). */
export const occLayerOf = (t: UnitType): number => (UNIT_STATS[t].momentum ? -1 : UNIT_STATS[t].flying ? 1 : 0);
export const TRAINABLE: UnitType[] = UNIT_TYPES.filter((t) => !UNIT_STATS[t].building && !UNIT_STATS[t].summon);
export const BUILDINGS: UnitType[] = UNIT_TYPES.filter((t) => UNIT_STATS[t].building);

// ===== FACTION ROSTERS =====
// the four camp roles map to a faction-specific unit; each faction also has its own turret.
export type CampRole = "aggressive" | "recon" | "defensive" | "builder";
export const FACTION_ROLE_UNIT: Record<Faction, Record<CampRole, UnitType>> = {
  anthropic: { aggressive: "gunner", recon: "drone", defensive: "tank", builder: "humvee" },
  openai: { aggressive: "nod_flamer", recon: "nod_bike", defensive: "nod_lighttank", builder: "nod_buggy" },
};
export const FACTION_TURRET: Record<Faction, UnitType> = { anthropic: "turret", openai: "nod_turret" };
// an extra specialist each faction can also train beyond its four role units: rocket infantry.
export const FACTION_EXTRA_UNIT: Record<Faction, UnitType> = { anthropic: "rocket", openai: "nod_rocket" };
// what a faction can train (its four role units + the rocket specialist). Used by production, the AI prompts, and the mix UI.
export const trainableFor = (f: Faction): UnitType[] => [...["aggressive", "recon", "defensive", "builder"].map((r) => FACTION_ROLE_UNIT[f][r as CampRole]), FACTION_EXTRA_UNIT[f]];
export const factionOfUnit = (t: UnitType): Faction => (t.startsWith("nod_") ? "openai" : "anthropic");

// Ultimates store the canonical (Anthropic) unit; this maps it to the OpenAI (Nod) counterpart.
const NOD_ULT: Partial<Record<UnitType, UnitType>> = {
  jet: "nod_jet", interceptor: "nod_interceptor", wraith: "nod_wraith", gunship: "nod_gunship", dronewing: "nod_dronewing", firejet: "nod_firejet",
  mammoth: "nod_mammoth", siege: "nod_siege", warmech: "nod_warmech", titan: "nod_titan",
  tesla: "nod_tesla", railwalker: "nod_railwalker", spitter: "nod_spitter", spore: "nod_spore", devourer: "nod_devourer", singularity: "nod_singularity",
};
export const ultUnitFor = (baseUnit: UnitType, f: Faction): UnitType => (f === "openai" ? NOD_ULT[baseUnit] ?? baseUnit : baseUnit);
