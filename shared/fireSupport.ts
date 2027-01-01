import type {Point} from "./front";
import type {Outpost, UnitState} from "./types";
import {targetClass, UNIT_STATS} from "./units.js";

// Deadlines in simulation ticks. Both weapons use one launcher per side.
export const RELOAD_TICKS = 600;
export const DISABLE_TICKS = 150; // 15 seconds after the most recent impact
export const WEAPONS = {
  cluster: {
    name:"Cluster barrage", specialty:"Infantry", cost:300, radius:64,
    impacts:[25,33,41], infantry:44, armor:18, building:8
  },
  siege: {
    name:"Siege missile", specialty:"Tanks & buildings", cost:380, radius:44,
    impacts:[35], infantry:22, armor:230, building:270
  }
} as const;
export type SupportWeapon = keyof typeof WEAPONS;
export type Aim = Point & {weapon:SupportWeapon};
export type Salvo = Aim & {owner:number; start:number};
export const lastImpact = (s:Salvo) => s.start + WEAPONS[s.weapon].impacts.at(-1)!;

// Circular distance on the ground. Full power in the core, 35% at the rim.
export function blastScale(center:Point, target:Point, radius:number) {
  const dx=center.x-target.x,dy=center.y-target.y,d2=dx*dx+dy*dy;
  return d2>radius*radius ? 0 : Math.min(1,1.35-Math.sqrt(d2)/radius);
}

export function groundClass(u:UnitState) {
  return UNIT_STATS[u.unit].building ? "building" : targetClass(u.unit);
}

// Orders require contact in the blast zone. The UI and bot can only count
// spotted ground targets and public enemy sites, never units hidden by fog.
export function contacts(p:number, seen:UnitState[], posts:Outpost[], center:Point, radius:number) {
  const count={infantry:0, armor:0, building:0};
  for(const u of seen){
    if(u.owner===p || u.hp<=0 || !blastScale(center,u,radius))continue;
    const kind=groundClass(u);
    if(kind!=="air")count[kind]++;
  }
  for(const a of posts)if(a.owner===1-p && a.hp>0 && blastScale(center,a,radius))count.building++;
  return count;
}
