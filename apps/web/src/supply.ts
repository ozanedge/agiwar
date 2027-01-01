import {network} from "../../../shared/front";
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
