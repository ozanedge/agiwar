import {dist,hq} from "../../../shared/front";
import type {StateMsg} from "../../../shared/types";
import {disabledTicksLeft,effectiveness,targetClass,UNIT_STATS} from "../../../shared/units";

// Use only the player's current view. The field commander uses the same
// distance for home defense. Proximity does not imply a shot is in range.
export function homeContacts(s:Pick<StateMsg,"tick"|"units"|"you">){
  const home=hq(s.you);
  let infantry=0,armor=0,air=0;
  for(const u of s.units){
    if(u.owner===s.you||u.hp<=0||dist(u,home)>=90||u.repairing||disabledTicksLeft(u,s.tick))continue;
    if(UNIT_STATS[u.unit].dmg<=0||effectiveness(u.unit,"armor")<=0)continue;
    switch(targetClass(u.unit)){
      case "infantry":infantry++;break;
      case "armor":armor++;break;
      case "air":air++;break;
    }
  }
  const count=infantry+armor+air;
  if(!count)return;
  const detail=[infantry&&infantry+" infantry",armor&&armor+" armor",air&&air+" air"].filter(Boolean).join(" · ");
  return {count,detail,label:count+(count===1?" enemy":" enemies")+" near HQ"};
}
