import { targetClass, UNIT_STATS, type UnitType, type Faction, type CampRole } from "./units.js";

// Army choice sets the roster, opening force, production plan and lasting bonuses together.
// The four camp doctrines (attack, recon, defense and builder) still govern orders in battle.
export interface ArmyMods {
  costMult: number; // unit train cost
  hpMult: number; // spawned unit hp
  dmgMult: number; // attack damage
  speedMult: number; // move cadence multiplier — LOWER is faster
  incomeMult: number; // resource income
  visionMult: number; // sight radius
  highGroundMult: number; // amplifies the high-ground damage swing
  turretCostMult: number;
  turretHpMult: number;
  turretDmgMult: number;
  infantryCostMult: number;
  infantrySpeedMult: number;
  vehicleHpMult: number;
  hqHpMult: number;
}

export const DEFAULT_MODS: ArmyMods = {
  costMult: 1, hpMult: 1, dmgMult: 1, speedMult: 1, incomeMult: 1,
  infantryCostMult: 1, infantrySpeedMult: 1, vehicleHpMult: 1, hqHpMult: 1,
  visionMult: 1, highGroundMult: 1, turretCostMult: 1, turretHpMult: 1, turretDmgMult: 1,
};

// The balance after camp and turret allocations goes to savings.
export interface ArmyBudget {
  aggressive: number; // Attack camp
  recon: number; // Intel camp
  defensive: number; // Defense camp
  builder: number; // Builder camp (outpost capture)
  turret: number; // auto-built turret ring
}
export const DEFAULT_BUDGET: ArmyBudget = { aggressive: 30, recon: 12, defensive: 15, builder: 10, turret: 10 }; // → 23% savings

export interface Army {
  id: "kestrel" | "ember" | "ironclad" | "citadel";
  name: string;
  forges: string;
  specialty: "Air" | "Infantry" | "Vehicles" | "Buildings";
  perk: string;
  color: string;
  roster: Faction;
  budget: ArmyBudget;
  mods: Partial<ArmyMods>;
  opening: [CampRole, UnitType][];
  attackMix: Partial<Record<UnitType, number>>;
  support?: {unit: UnitType; seconds: number};
}

export const ARMIES: readonly Army[] = [
  {
    id:"kestrel", name:"Kestrel", specialty:"Air", forges:"aircraft", color:"#78ceff", roster:"anthropic",
    perk:"Start with a gunship. Get another free every 90 seconds.",
    budget:{aggressive:32,recon:13,defensive:13,builder:13,turret:8}, mods:{},
    opening:[["aggressive","gunship"],["aggressive","gunner"],["aggressive","rocket"],["recon","drone"],["defensive","tank"]],
    attackMix:{gunner:70,rocket:30}, support:{unit:"gunship",seconds:90},
  },
  {
    id:"ember", name:"Ember", specialty:"Infantry", forges:"infantry squads", color:"#ff9871", roster:"openai",
    perk:"Infantry cost 20% less and move 15% faster.",
    budget:{aggressive:44,recon:8,defensive:10,builder:11,turret:6},
    mods:{infantryCostMult:.8,infantrySpeedMult:1.15},
    opening:[["aggressive","nod_flamer"],["aggressive","nod_flamer"],["aggressive","nod_flamer"],["aggressive","nod_rocket"],["aggressive","nod_rocket"],["recon","nod_bike"],["defensive","nod_lighttank"]],
    attackMix:{nod_flamer:70,nod_rocket:30},
  },
  {
    id:"ironclad", name:"Ironclad", specialty:"Vehicles", forges:"armored vehicles", color:"#f6cc72", roster:"anthropic",
    perk:"Ground vehicles have 25% more HP. Tanks lead the attack.",
    budget:{aggressive:36,recon:7,defensive:17,builder:12,turret:7}, mods:{vehicleHpMult:1.25},
    opening:[["aggressive","tank"],["aggressive","gunner"],["aggressive","rocket"],["defensive","tank"],["builder","humvee"],["recon","drone"]],
    attackMix:{gunner:40,rocket:25,tank:35},
  },
  {
    id:"citadel", name:"Citadel", specialty:"Buildings", forges:"defenses", color:"#bcabff", roster:"openai",
    perk:"HQ and turrets have 25% more HP. Turrets cost 25% less.",
    budget:{aggressive:22,recon:8,defensive:18,builder:11,turret:20},
    mods:{turretCostMult:.75,turretHpMult:1.25,hqHpMult:1.25},
    opening:[["aggressive","nod_flamer"],["aggressive","nod_rocket"],["recon","nod_bike"],["defensive","nod_lighttank"],["builder","nod_buggy"]],
    attackMix:{nod_flamer:60,nod_rocket:40},
  },
];
export const DEFAULT_ARMY = ARMIES.find(a=>a.id==="ironclad")!;
export const armyFor = (id?: string | null) => ARMIES.find(a=>a.id===id);

// Retain the original modifiers for saved matches and previously logged commands.
// Legacy builds are never presented by the army picker.
const legacy = [
  { id:"balanced", mods:{}, budget:DEFAULT_BUDGET },
  { id:"vanguard", mods:{speedMult:.72,hpMult:.85,costMult:.88},
    budget:{aggressive:58,recon:12,defensive:4,builder:6,turret:2} },
  { id:"bastion", mods:{turretCostMult:.55,turretHpMult:1.6,turretDmgMult:1.45,hpMult:1.12,speedMult:1.12},
    budget:{aggressive:14,recon:8,defensive:28,builder:5,turret:32} },
  { id:"phantom", mods:{visionMult:1.45,dmgMult:1.18,hpMult:.9},
    budget:{aggressive:30,recon:30,defensive:6,builder:12,turret:4} },
  { id:"highland", mods:{highGroundMult:2.4,hpMult:1.06},
    budget:{aggressive:26,recon:14,defensive:30,builder:6,turret:12} },
  { id:"industry", mods:{incomeMult:1.4},
    budget:{aggressive:18,recon:8,defensive:10,builder:18,turret:4} },
];
export const legacyBuild = (id: string) => legacy.some(d=>d.id===id);
const profiles = new Map([...ARMIES,...legacy].map(d=>[d.id,{budget:d.budget,mods:{...DEFAULT_MODS,...d.mods}}]));
export const modsFor = (id?: string | null): ArmyMods => profiles.get(id ?? "")?.mods ?? DEFAULT_MODS;
export const budgetFor = (id?: string | null): ArmyBudget => profiles.get(id ?? "")?.budget ?? DEFAULT_BUDGET;

export function unitCost(unit: UnitType, army?: string) {
  const stats=UNIT_STATS[unit], mods=modsFor(army);
  const factor=stats.building ? mods.turretCostMult : mods.costMult * (targetClass(unit)==="infantry" ? mods.infantryCostMult : 1);
  return Math.round(stats.cost * factor);
}

export function unitHpFactor(unit: UnitType, mods: ArmyMods) {
  if (UNIT_STATS[unit].building) return mods.turretHpMult;
  return mods.hpMult * (targetClass(unit)==="armor" ? mods.vehicleHpMult : 1);
}

export function unitSpeedFactor(unit: UnitType, mods: ArmyMods) {
  return (targetClass(unit)==="infantry" ? mods.infantrySpeedMult : 1) / mods.speedMult;
}
