import type {StateMsg} from "../../../shared/types";

type View=Pick<StateMsg,"rally"|"tick"|"outposts">;

export const activeRally=(s:View)=>s.rally&&s.rally.until>s.tick?s.rally:null;

// Only neutral sites whose rebuild has finished can draw engineers away.
// A new Combat rally reuses the point, never the old flag's deadline.
export function rallyDuty(s:View){
  const flag=activeRally(s);
  const open=s.outposts.filter(a=>a.owner<0&&a.ruinedUntil<=s.tick).length;
  const sites=open===1?"1 neutral site":open+" neutral sites";
  const convert=flag&&!flag.supply?{type:"setRally" as const,x:flag.x,y:flag.y,supply:true}:null;
  const description=convert?"Engineers follow the flag.":open?"Engineers seek neutral sites.":"Engineers join the rally until a site opens.";
  return {open,sites,convert,description};
}

// Re-read ownership on click. A site can fall or change hands with the map open.
export function siteRally(s:View & Pick<StateMsg,"you">,index:number){
  const site=s.outposts[index];
  if(!site||site.owner!==s.you||site.hp<=0||site.ruinedUntil>s.tick)return null;
  return {type:"setRally" as const,x:site.x,y:site.y,supply:true};
}
