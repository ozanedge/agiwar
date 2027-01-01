import {blastScale,groundClass,lastImpact,WEAPONS} from "../../../shared/fireSupport";
import type {StateMsg} from "../../../shared/types";

// Current friendly exposure, not a prediction. A shared launcher can have
// only one enemy strike in flight. Old impacts linger for visual effects.
export function incomingStrike(s:Pick<StateMsg,"front"|"tick"|"units"|"outposts"|"you">){
  const salvo=s.front.salvos?.find(a=>a.owner!==s.you&&a.start<=s.tick&&lastImpact(a)>s.tick);
  if(!salvo)return;
  const weapon=WEAPONS[salvo.weapon];
  const next=weapon.impacts.find(d=>salvo.start+d>s.tick)!;
  const seconds=((salvo.start+next-s.tick)/10).toFixed(1);
  let units=0,sites=0;
  for(const u of s.units){
    if(u.owner===s.you&&u.hp>0&&groundClass(u)!=="air"&&blastScale(salvo,u,weapon.radius))units++;
  }
  for(const site of s.outposts){
    if(site.owner===s.you&&site.hp>0&&blastScale(salvo,site,weapon.radius))sites++;
  }
  const count=units+sites;
  const detail=units+(units===1?" unit":" units")+" and "+sites+(sites===1?" outpost":" outposts");
  const label=salvo.weapon==="siege"?"Siege":"Barrage";
  const title="View incoming "+weapon.name.toLowerCase()+" (J) · Impact in "+seconds+"s · "+detail+" of yours in the zone";
  return {salvo,radius:weapon.radius,label,seconds,units,sites,count,title};
}
