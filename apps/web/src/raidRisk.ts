import {coveringRadar,coveringUnit,dist,flyingAt,hq,RAID_RADIUS,RAID_TICKS,type Flight,type Point} from "../../../shared/front";
import {UNIT_STATS} from "../../../shared/units";
import type {Outpost,StateMsg,UnitState} from "../../../shared/types";

type Snapshot = Pick<StateMsg,"you"|"tick"|"outposts"|"units">;

type DefenseView = Snapshot & {front:Pick<StateMsg["front"],"flights">};

function route(owner:number,tick:number,target:Point):Flight {
  return {x:target.x,y:target.y,origin:hq(owner),owner,start:tick,end:tick+RAID_TICKS,stopped:false};
}

// Sample the same flight ticks as the simulation, using only this player's
// snapshot. Prefer fixed radar to a mobile unit that could leave the path.
function coverage(s:Snapshot,flight:Flight) {
  let contact:UnitState|undefined;
  for(let t=s.tick+1;t<=flight.end;t++){
    const at=flyingAt(flight,t);
    const radar=coveringRadar(s.outposts,flight.owner,at);
    if(radar)return {radar,contact};
    contact??=coveringUnit(s.units,flight.owner,at,t);
  }
  return {radar:undefined,contact};
}

export function raidRisk(s:Snapshot,target:Point) {
  const {radar,contact}=coverage(s,route(s.you,s.tick,target));
  if(radar)return {warning:radar.bonus.label+" covers the flight path",advice:"Cut its supply or hit it with a siege missile."};
  if(!contact)return;
  const stats=UNIT_STATS[contact.unit];
  return {warning:stats.label+" spotted near the flight path",
    advice:stats.flying?"Wait for it to move or choose another target.":"Disable it first or choose another target."};
}

// A stopped flight is travelling to an intercept point, no longer the target.
// Artillery shells share this list but are not bomber raids.
export function incomingRaid(s:DefenseView) {
  const flight=s.front.flights?.find(f=>f.owner!==s.you&&!f.stopped&&!f.shell&&f.start<=s.tick&&s.tick<f.end);
  if(!flight)return;
  const site=s.outposts.find(a=>a.x===flight.x&&a.y===flight.y);
  if(!site)return;
  // Bombs can hit troops during capture and after a change of ownership.
  // Count current positions, including stationary defenses, even if a
  // launcher might still intercept the flight.
  let units=0;
  for(const u of s.units){
    if(u.owner===s.you&&u.hp>0&&!UNIT_STATS[u.unit].flying&&dist(u,flight)<RAID_RADIUS)units++;
  }
  if(!units&&(site.owner!==s.you||site.hp<=0))return;
  const seconds=((flight.end-s.tick)/10).toFixed(1);
  const exposure=units+(units===1?" unit":" units")+" in zone";
  const title="View air raid on "+site.bonus.label+" (J) · Bomber arrives in "+seconds+"s · "+exposure;
  return {site,flight,seconds,title,units,exposure};
}

export function raidDefense(s:DefenseView,site:Outpost) {
  if(site.owner!==s.you||site.hp<=0||site.ruinedUntil>s.tick)return;
  const raid=s.front.flights?.some(f=>f.x===site.x&&f.y===site.y)?incomingRaid(s):undefined;
  // Once inbound, batteries behind the bomber cannot stop this pass.
  const active=raid?.site===site?raid:undefined;
  const {radar,contact}=coverage(s,active?.flight??route(1-s.you,s.tick,site));
  const source=radar?.bonus.label??(contact&&UNIT_STATS[contact.unit].label);
  const label=source?"Air cover · "+source:"No air cover";
  const advice=source?"Cover can change as troops move or supply is cut.":"Keep rocket troops near this site to intercept bombers.";
  return {covered:!!source,label,advice,active};
}
