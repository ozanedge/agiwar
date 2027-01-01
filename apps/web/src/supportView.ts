import {contacts,groundClass,WEAPONS} from "../../../shared/fireSupport";
import type {StateMsg} from "../../../shared/types";

type View=Pick<StateMsg,"you"|"units"|"outposts"|"front"|"tick"|"resources">;

// Frame a group for the player to inspect. Use only current contacts and
// public sites. Never retain a target when a scout loses sight of it.
export function supportView(s:View){
  const {cluster,siege}=WEAPONS;
  const wait=Math.ceil(((s.front.command.nextSalvo??0)-s.tick)/10);
  const status=wait>0?wait+"s":s.resources<cluster.cost?"Need "+(cluster.cost-s.resources):
    s.resources<siege.cost?"Barrage":"Ready";
  const need=(n:number)=>"Need "+n+(n===1?" more credit":" more credits");
  const detail=wait>0?"Reloading · "+wait+"s":s.resources<cluster.cost?
    need(cluster.cost-s.resources)+" for barrage":s.resources<siege.cost?
    "Barrage ready · "+need(siege.cost-s.resources)+" for siege":"Both weapons ready";
  const foes=s.units.filter(u=>u.owner!==s.you&&u.hp>0&&groundClass(u)!=="air");
  const sites=s.outposts.filter(a=>a.owner===1-s.you&&a.hp>0);
  let group:{x:number;y:number;count:number}|undefined;
  for(const a of [...foes,...sites]){
    const x=Math.round(a.x),y=Math.round(a.y);
    const n=contacts(s.you,foes,sites,{x,y},cluster.radius);
    const count=n.infantry+n.armor+n.building;
    if(count>(group?.count??0))group={x,y,count};
    if(count===foes.length+sites.length)break;
  }
  return {status,detail,group};
}
