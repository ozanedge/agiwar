import {dist,edges,hq,LANES,network,RIVER,type Point} from "../../../shared/front";
import type {StateMsg} from "../../../shared/types";

type View = Pick<StateMsg,"front"|"outposts"|"you">;
const sites=(n:number)=>n+(n===1?" site":" sites");

// Preview each side's connectivity from the same public roads as the simulation.
// Count only changes: a site already isolated by a different cut is not a new loss.
export function bridgeImpact({outposts,front,you}:View,lane:number) {
  const closed=front.bridges.slice();
  closed[lane]=1;
  const cut=(p:number)=>network(outposts,front.bridges,p).size-network(outposts,closed,p).size;
  const own=cut(you),enemy=cut(1-you);
  if(!own&&!enemy)return "No sites lose supply";
  return own?"You lose supply to "+sites(own):"Enemy loses supply to "+sites(enemy);
}

export function siteImpact({outposts,front,you}:View,i:number) {
  const post=outposts[i],roads=front.bridges;
  if(post.owner>=0){
    const before=network(outposts,roads,post.owner);
    if(before.has(i)){
      const extra=before.size-network(outposts,roads,post.owner,i).size-1;
      if(extra>0)return (post.owner===you?"Losing it":"Destroying it")+" isolates "+sites(extra)+" behind it";
    }
  }
  if(post.owner!==you){
    const claimed=outposts.map((a,j)=>i===j?{...a,owner:you}:a);
    const after=network(claimed,roads,you);
    if(!after.has(i))return "No route to your HQ yet";
    const restored=after.size-network(outposts,roads,you).size-1;
    if(restored>0)return "Capture reconnects "+sites(restored);
  }
  return "";
}

// Match campaign.link at the destination. The player can see these roads,
// ownership and bridge timers even when no troops are scouting the area.
const reaches=(post:Point,goal:Point,bridges:number[])=>dist(post,goal)<=192&&
  ((post.y<RIVER)===(goal.y<RIVER)||!bridges[LANES.indexOf(post.x)]);

export const isolationPenalty="−26% speed · −30% damage";

export function groundSupply({you,outposts,front}:View,point:Point){
  if(dist(point,hq(you))<=192)return "HQ";
  return outposts.find(a=>a.owner===you&&a.linked&&reaches(a,point,front.bridges))?.bonus.label;
}

export function rallySupply(s:View,point:Point){
  const source=groundSupply(s,point);
  return source?"Supplied by "+source:"Ground isolated here · "+isolationPenalty;
}

// Fewest additional captures to bring ground supply to the enemy HQ.
// Prefer neutral sites on ties. Already owned sites can reconnect for free.
// The central ford allows movement but never carries a supply line.
export function pushSupply(s:View&Pick<StateMsg,"tick">){
  const goal=hq(1-s.you);
  const source=groundSupply(s,goal);
  if(source)return {source,missing:[] as number[]};
  const roads=edges(s.front.bridges);
  const visited=new Set<number>();
  const queue=[{at:-1-s.you,missing:[] as number[],hostile:0}];
  while(queue.length){
    queue.sort((a,b)=>a.missing.length-b.missing.length||a.hostile-b.hostile);
    const {at,missing,hostile}=queue.shift()!;
    if(visited.has(at))continue;
    visited.add(at);
    if(at>=0&&reaches(s.outposts[at],goal,s.front.bridges))return {missing};
    for(const [a,b] of roads){
      const next=a===at?b:b===at?a:-1;
      if(next<0||visited.has(next))continue;
      const node=s.outposts[next];
      if(!node||node.ruinedUntil>s.tick)continue;
      const held=node.owner===s.you;
      queue.push({at:next,missing:held?missing:[...missing,next],hostile:hostile+(!held&&node.owner>=0?1:0)});
    }
  }
  return {missing:[] as number[]};
}
