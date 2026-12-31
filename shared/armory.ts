import { armyFor, type Army } from "./doctrine.js";
import { UNIT_STATS, type Faction, type UnitType } from "./units.js";
import { resolveSpawn, tankScale, ULTIMATES } from "./ultimates.js";

// Only forged loadouts get area fire. Ordinary trained flamethrowers keep
// their single-target attack and air intercepts never explode on the ground.
export const FORGE_SPLASH: Partial<Record<UnitType,number>> = {
  wraith:16, nod_wraith:16, nod_flamer:8, siege:22, nod_siege:18, siegeTower:24
};

export interface ForgePlan {
  name: string;
  unit: UnitType;
  count: number;
  scale: number;
  hpMult: number;
  dmgMult: number;
  slowMult: number;
  regen?: number; // HP per tick
}

type Pair = "0-0"|"0-1"|"0-2"|"0-3"|"0-4"|"1-1"|"1-2"|"1-3"|"1-4"|"2-2"|"2-3"|"2-4"|"3-3"|"3-4"|"4-4";
type Tuning = Partial<Pick<ForgePlan,"hpMult"|"dmgMult"|"slowMult"|"regen">>;
function wave(name:string, unit:UnitType, count:number, size:number, tuning:Tuning={}):ForgePlan {
  return {name,unit,count,scale:tankScale(unit) ?? size,hpMult:1,dmgMult:1,slowMult:1,...tuning};
}

// Each pair keeps its artifact identity across the four armies. Sky favors air
// control, Iron durability, Spark firepower, Bloom healing and Void siege.
const ARMORY: Record<Army["id"],Record<Pair,ForgePlan>> = {
  kestrel: {
    "0-0": wave("Falcon Wing", "jet", 2, 1.1),
    "0-1": wave("Armored Gunship", "gunship", 1, 1.32, {hpMult:1.2}),
    "0-2": wave("Storm Chasers", "nod_firejet", 3, 1.08),
    "0-3": wave("Firefly Swarm", "dronewing", 5, .8, {regen:.08}),
    "0-4": wave("Wraith", "wraith", 1, 1.2, {dmgMult:1.15}),
    "1-1": wave("Heavy Gunship", "nod_dronewing", 1, 1.4, {hpMult:1.35}),
    "1-2": wave("Thunderbolt", "nod_gunship", 1, 1.32, {dmgMult:1.4}),
    "1-3": wave("Phoenix", "gunship", 1, 1.28, {regen:.35}),
    "1-4": wave("Blackwing", "nod_wraith", 1, 1.18, {hpMult:1.35}),
    "2-2": wave("Lightning Wing", "interceptor", 2, 1.1),
    "2-3": wave("Sunbirds", "firejet", 3, 1.1, {regen:.12}),
    "2-4": wave("Night Strike", "nod_wraith", 1, 1.18, {dmgMult:1.35}),
    "3-3": wave("Hive Wing", "dronewing", 7, .8, {regen:.05}),
    "3-4": wave("Ghost Wing", "wraith", 1, 1.2, {regen:.16}),
    "4-4": wave("Eclipse", "nod_dronewing", 1, 1.38, {dmgMult:1.3}),
  },
  ember: {
    "0-0": wave("Skywatch", "flakTrooper", 5, 1.15),
    "0-1": wave("Rocket Guard", "rocket", 3, 1.16, {hpMult:1.25}),
    "0-2": wave("Flak Aces", "flakTrooper", 3, 1.19, {dmgMult:1.5}),
    "0-3": wave("Rescue Squad", "flakTrooper", 3, 1.16, {regen:.22}),
    "0-4": wave("Missile Raiders", "nod_rocket", 3, 1.16, {slowMult:.75}),
    "1-1": wave("Shield Guard", "gunner", 5, 1.2, {hpMult:1.3,slowMult:1.15}),
    "1-2": wave("Breach Team", "nod_flamer", 3, 1.18, {hpMult:1.45,dmgMult:1.2}),
    "1-3": wave("Veterans", "gunner", 3, 1.16, {regen:.35}),
    "1-4": wave("Tank Hunters", "rocket", 3, 1.18, {dmgMult:1.25}),
    "2-2": wave("Sun Lancers", "laserTrooper", 3, 1.17),
    "2-3": wave("Firewalkers", "nod_flamer", 5, 1.14, {regen:.12}),
    "2-4": wave("Rail Snipers", "marksman", 2, 1.16, {dmgMult:1.25}),
    "3-3": wave("Wildfire", "nod_flamer", 7, 1.08, {hpMult:.75,regen:.07}),
    "3-4": wave("Revenants", "nod_rocket", 3, 1.16, {regen:.16}),
    "4-4": wave("Deadeye Team", "marksman", 3, 1.15),
  },
  ironclad: {
    "0-0": wave("Flak Patrol", "flakTank", 2, 1.08),
    "0-1": wave("Sky Shield", "flakTank", 1, 1.2, {hpMult:1.6}),
    "0-2": wave("Rocket Cavalry", "nod_bike", 5, 1.1, {dmgMult:1.25}),
    "0-3": wave("Ranger Patrol", "nod_bike", 3, 1.12, {regen:.2}),
    "0-4": wave("Missile Battery", "nod_siege", 1, 1, {slowMult:.85}),
    "1-1": wave("Mammoth Tank", "mammoth", 1, 1),
    "1-2": wave("Behemoth", "nod_mammoth", 1, 1, {dmgMult:1.2}),
    "1-3": wave("Salvage Column", "humvee", 3, 1.1, {regen:.2}),
    "1-4": wave("Siege Crawler", "siege", 1, 1),
    "2-2": wave("Blitz Column", "nod_lighttank", 2, 1.13, {dmgMult:1.25}),
    "2-3": wave("Road Wolves", "nod_buggy", 3, 1.13, {dmgMult:1.4,regen:.1}),
    "2-4": wave("Glass Hammer", "siege", 1, 1, {dmgMult:1.3,hpMult:.75}),
    "3-3": wave("Recovery Tanks", "tank", 2, 1.08, {regen:.22}),
    "3-4": wave("Living Fortress", "mammoth", 1, 1, {regen:.45,slowMult:1.25}),
    "4-4": wave("Death Rain", "nod_siege", 1, 1, {dmgMult:1.3,hpMult:.75}),
  },
  citadel: {
    "0-0": wave("Flak Grid", "flakTower", 2, 1.08),
    "0-1": wave("Air Bastion", "flakTower", 1, 1.2, {hpMult:1.5}),
    "0-2": wave("Storm Spire", "flakTower", 1, 1.18, {dmgMult:1.5}),
    "0-3": wave("Watch Spire", "flakTower", 1, 1.17, {regen:.4}),
    "0-4": wave("Skybreaker", "baseturret", 1, 1.16, {dmgMult:1.35}),
    "1-1": wave("Twin Bunkers", "turret", 2, 1.12),
    "1-2": wave("Iron Battery", "baseturret", 1, 1.16, {hpMult:1.5}),
    "1-3": wave("Living Wall", "turret", 1, 1.19, {hpMult:1.45,regen:.4}),
    "1-4": wave("Siege Keep", "siegeTower", 1, 1.15, {hpMult:1.4}),
    "2-2": wave("Tesla Rampart", "arcTower", 2, 1.08, {hpMult:.8}),
    "2-3": wave("Pulse Tower", "arcTower", 1, 1.16, {regen:.28}),
    "2-4": wave("Rail Spire", "railTower", 1, 1.16, {dmgMult:1.2}),
    "3-3": wave("Living Grid", "nod_turret", 2, 1.1, {regen:.25}),
    "3-4": wave("Undying Spire", "railTower", 1, 1.16, {regen:.25}),
    "4-4": wave("Doom Battery", "siegeTower", 1, 1.18, {dmgMult:1.4,hpMult:.68}),
  },
};

// Both selections and stored cooldowns use the sorted pair ID. Only the
// player's locked army decides the payout, including for bots and replays.
export function forgePlan(id:string, armyId:string|undefined, faction:Faction): ForgePlan | undefined {
  const effect=ULTIMATES[id]?.effect;
  if (effect?.kind!=="spawn") return;
  const army=armyFor(armyId);
  if (army) return ARMORY[army.id][id as Pair];
  // Pre-army matches still use their original equipment roster.
  const spawn=resolveSpawn(effect,faction);
  return {...effect,...spawn,name:UNIT_STATS[spawn.unit].label};
}

export const waveName = (plan:ForgePlan) => plan.name + (plan.count>1 ? " ×"+plan.count : "");
