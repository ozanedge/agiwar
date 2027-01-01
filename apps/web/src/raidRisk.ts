import {coveringRadar,coveringUnit,flyingAt,hq,RAID_TICKS,type Point} from "../../../shared/front";
import {UNIT_STATS} from "../../../shared/units";
import type {StateMsg,UnitState} from "../../../shared/types";

type Snapshot = Pick<StateMsg,"you"|"tick"|"outposts"|"units">;

// Use current contacts only. Position and radar supply can change in flight.
// A fixed radar is the more useful warning even if a patrol also crosses the route.
export function raidRisk(s:Snapshot,target:Point) {
  const {you,tick}=s;
  const flight={x:target.x,y:target.y,origin:hq(you),owner:you,start:tick,end:tick+RAID_TICKS,stopped:false};
  let contact:UnitState|undefined;
  for(let t=tick+1;t<=flight.end;t++){
    const at=flyingAt(flight,t);
    const radar=coveringRadar(s.outposts,you,at);
    if(radar)return {warning:radar.bonus.label+" covers the flight path",advice:"Cut its supply or hit it with a siege missile."};
    contact??=coveringUnit(s.units,you,at,t);
  }
  if(!contact)return;
  const stats=UNIT_STATS[contact.unit];
  return {warning:stats.label+" spotted near the flight path",
    advice:stats.flying?"Wait for it to move or choose another target.":"Disable it first or choose another target."};
}
