import {dist,hq} from "../../../shared/front";
import type {StateMsg} from "../../../shared/types";
import {disabledTicksLeft,effectiveness,targetClass,UNIT_STATS} from "../../../shared/units";

// Use only the player's current view. The field commander uses the same
// distance for home defense. Proximity does not imply a shot is in range.
type View=Pick<StateMsg,"tick"|"units"|"you">;
function contactsAt(s:View,defender:number){
  const home=hq(defender);
  let infantry=0,armor=0,air=0;
  for(const u of s.units){
    if(u.owner!==1-defender||u.hp<=0||dist(u,home)>=90||u.repairing||disabledTicksLeft(u,s.tick))continue;
    if(UNIT_STATS[u.unit].dmg<=0||effectiveness(u.unit,"armor")<=0)continue;
    switch(targetClass(u.unit)){
      case "infantry":infantry++;break;
      case "armor":armor++;break;
      case "air":air++;break;
    }
  }
  const count=infantry+armor+air;
  return {count,infantry,armor,air};
}

export function homeContacts(s:View){
  const {count,infantry,armor,air}=contactsAt(s,s.you);
  if(!count)return;
  const detail=[infantry&&infantry+" infantry",armor&&armor+" armor",air&&air+" air"].filter(Boolean).join(" · ");
  return {count,detail,label:count+(count===1?" enemy":" enemies")+" near HQ"};
}

// A friendly scout can reveal the HQ even when no combat units are nearby.
// Never carry a sighting into the fog or across a replay seek.
export function enemyHQ(s:View & Pick<StateMsg,"bases">){
  const base=s.bases.find(b=>b.owner===1-s.you&&b.hp>0);
  if(!base)return;
  const {count}=contactsAt(s,base.owner);
  return {percent:Math.ceil(100*base.hp/base.maxHp),hp:Math.ceil(base.hp),maxHp:base.maxHp,count};
}
