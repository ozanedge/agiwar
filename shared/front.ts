import {UNIT_STATS,canTargetAir,disabledTicksLeft} from "./units.js";
import type {Outpost, UnitState} from "./types";
export type Point = { x:number; y:number };
export const CAP = 180, BOMB_COST = 220, DEMO_COST = 110;
// Raid damage uses dist() below, a square with an exclusive outer edge.
export const RAID_TICKS = 40, INTERCEPT_TICKS = 6, RAID_RADIUS = 54;
export const LANES = [144, 378];
export const ROWS = [144, 312, 486, 654];
export const BRIDGES = [...LANES, 258];
export const RIVER = 400;
export const facilities = ["Oil", "Factory", "Radar", "Artillery"] as const;
export type Facility = typeof facilities[number];
export const benefit: Record<Facility,string> = {
  Oil:"Increases resource income", Factory:"Speeds training and reinforces armor",
  Radar:"Reveals the sector and intercepts bombers", Artillery:"Shells visible hostiles in range"
};
export const leaders = {
  Mercer: "Combined arms. Balances pressure with supply.",
  Reyes: "Fortifies the line. Keeps reserves near HQ.",
  Vance: "Fast breakthrough. Commits reserves to attack."
};
export type Leader = keyof typeof leaders;
export type Report = Point & { tick:number; text:string; weight:number };
export type Flight = Point & { owner:number; start:number; end:number; stopped:boolean; origin:Point; battery?:Point & {unit?:UnitState["unit"]}; shell?:boolean };
export type Order = {
  secureSite?:boolean; // One engineer follows an explicit neutral-site capture.
  title:string; start:number; changed:number; phase:number; focus:number;
  lane:number; route:Point[]; stages:string[]; decoy:Point|null;
  queue:string[]; fallback:number; armor:boolean; hold:boolean; manual:boolean; reaction:string; lossBase:number;
};
export type Command = {
  leader:Leader; order:Order|null; reports:Report[]; nextStrike:number; nextSalvo?:number;
  lost:number; kills:number; nextReview:number; lastReport:number;
};
export type Front = {
  bridges:number[]; flights:Flight[]; salvos?:import("./fireSupport").Salvo[];
  commands:Command[]; weather:Weather;
};
export type Intel = Omit<Front,"commands"> & {command:Command; strength:number; isolated:number};
export const dist=(a:Point,b:Point)=>Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y));
export const hq=(p:number)=>({x:260,y:p?20:780});
export const flank=(i:number)=>i===0?"West":i===1?"East":"Ford";
export const bridge=(i:number)=>({x:BRIDGES[i],y:RIVER});
// The command menu and simulation use the same demolition eligibility.
// Only friendly units matter, so a fog-filtered snapshot is sufficient.
export function controlsBridge(posts:Outpost[],units:UnitState[],player:number,lane:number,tick:number){
  return posts.some(a=>a.owner===player&&a.linked&&a.x===LANES[lane]&&Math.abs(a.y-RIVER)<100)
    || units.some(u=>u.owner===player&&!disabledTicksLeft(u,tick)&&!UNIT_STATS[u.unit].flying&&dist(u,bridge(lane))<64);
}
export function climate(tick:number,seed:number){
  const phase=tick%1800/1800;
  const night=Math.max(0,Math.min(1,(-Math.cos(phase*Math.PI*2)+0.2)*1.7));
  const rain=(tick+seed%160)%1100>=760;
  const light=night>.85?"Night":night>.05?(phase<.5?"Dusk":"Dawn"):"Day";
  return {light,night,rain,vision:(1-night*.32)*(rain?.82:1),accuracy:rain?.83:1, speed:rain?.85:1};
}
export type Weather=ReturnType<typeof climate>;
export function newFront(seed:number):Front {
  return {bridges:[0,0,0],flights:[],weather:climate(0,seed),
    commands:[0,1].map(()=>({leader:"Mercer",order:null,reports:[],nextStrike:0,lost:0,kills:0,nextReview:0,lastReport:0}))};
}
export function depots():Outpost[] {
  const types:Facility[]=["Oil","Factory","Radar","Artillery","Artillery","Radar","Factory","Oil"];
  const kind = { Oil:"income", Factory:"hp", Radar:"range", Artillery:"damage" } as const;
  return types.map((facility,i)=>({id:i+1, x:LANES[i%2], y:ROWS[i>>1], owner:-1, hp:150,maxHp:150,
    bonus:{kind:kind[facility],amount:1,label:flank(i%2)+" "+facility},facility,linked:false,
    capProgress:0,capOwner:-1,ruinedUntil:0}));
}
// HQ has two entry points. All other shipments must traverse held road segments.
export function network(posts:Outpost[],bridges:number[],p:number,skip=-1) {
  const held=new Set<number>(),queue=[p?0:6,p?1:7];
  while(queue.length){
    const i=queue.shift()!;
    if(i===skip || held.has(i) || posts[i]?.owner!==p) continue;
    held.add(i);
    queue.push(i^1);
    for(const j of [i-2,i+2]){
      if(j<0||j>=8)continue;
      if((i<4)!==(j<4) && bridges[i%2]>0)continue;
      queue.push(j);
    }
  }
  return held;
}
export function edges(bridges:number[]){
  const links:number[][]=[];
  for(let i=0;i<8;i++){
    if(i%2===0)links.push([i,i+1]);
    if(i<6&&(!(i===2||i===3)||!bridges[i%2])) links.push([i,i+2]);
    if(i<2||i>5)links.push([i,i<2?-2:-1]);
  }
  return links;
}
export const timeCode=(t:number)=>Math.floor(t/600)+":"+String(Math.floor(t/10)%60).padStart(2,"0");
export function flyingAt(f:Flight,t:number){
  const k=Math.min(1,Math.max(0,(t-f.start)/(f.end-f.start)));
  return {x:f.origin.x+(f.x-f.origin.x)*k,y:f.origin.y+(f.y-f.origin.y)*k};
}

// A bomber is checked at each flight tick. The client passes only spotted
// units, while the simulation resolves actual positions on that tick.
export function coveringRadar(posts:Outpost[],owner:number,at:Point) {
  return posts.find(a=>a.owner===1-owner&&a.linked&&a.facility==="Radar"&&dist(a,at)<114);
}
export function coveringUnit(units:UnitState[],owner:number,at:Point,tick:number) {
  return units.find(u=>u.owner!==owner&&u.hp>0&&!disabledTicksLeft(u,tick)&&canTargetAir(u.unit)&&dist(at,u)<45);
}

// Score candidate objectives by marginal connectivity, exposure, time to contact
// and the value of denying the enemy a supply path. Use only observed enemies.
export function plan(posts:Outpost[], units:UnitState[], bridges:number[], p:number,
                     cmd:Command, tick:number, input="", focus=-1):Order {
  const raw=input.toLowerCase().slice(0,500);
  const orders=raw.split(/\b(?:and then|then|after that|next|followed by)\b|;/).map(a=>a.trim()).filter(Boolean);
  // A diversion is a parallel assignment, not a prerequisite for the attack.
  while(orders.length>1&&/distract|diversion|feint|decoy|draw (them|fire)/.test(orders[0])
      && !/attack|breach|flank/.test(orders[0])){
    orders.splice(0,2,orders[0]+", "+orders[1]);
  }
  const clause=orders[0]??"";
  const contingency=clause.match(/(?:if|when|after)\s+.*?(\d+)\s*(%|percent)?\s*(?:of|loss|casual|units|die|troops)?/);
  const fallback=contingency&&/retreat|withdraw|fall back/.test(clause)?
    Math.max(1,Math.min(100,Math.ceil(Number(contingency[1])*(contingency[2]?units.filter(u=>u.owner===p).length/100:1)))):0;
  const phrase=fallback?clause.split(/(?:retreat|withdraw|fall back|if |when )/)[0]:clause;
  const hold=/\bhold|\bdefend|protect|fortif|guard|retreat|withdraw|fall back/.test(phrase);
  const distract=/distract|diversion|feint|decoy|draw (them|fire)/.test(phrase);
  const flankAttack=distract||/flank|behind|encircl|around|pincer/.test(phrase);
  const armor=/tank|armou?r/.test(phrase);
  const siege=/\b(hq|base|headquarters|stronghold|home)\b/.test(phrase);
  const cut=/cut|sever|disrupt|supply|sabotage/.test(phrase);
  const kind=facilities.find(k=>phrase.includes(k.toLowerCase().replace("factory","factor")));
  const dirs=Array.from(phrase.matchAll(/\b(west|east|left|right)\w*/g),m=>/west|left/.test(m[1])?0:1);
  const asked=dirs.length?dirs[dirs.length-1]:-1;
  const preferred=distract && dirs.length===1?1-asked:asked;
  const start=hq(p),foe=hq(1-p);
  const style=cmd.leader;
  const own=network(posts,bridges,p),enemy=network(posts,bridges,1-p);
  const homeThreat=units.some(u=>u.owner!==p&&dist(u,start)<95);
  const score=posts.map((a,i)=>{
    const resistance=units.filter(u=>u.owner!==p&&dist(u,a)<85).length;
    const nearby=units.filter(u=>u.owner===p&&dist(u,a)<110).length;
    const reach=network(posts.map((b,j)=>i===j?{...b,owner:p}:b),bridges,p).size-own.size;
    const denial=enemy.size-network(posts,bridges,1-p,i).size;
    const depth=dist(start,a)/160;
    return reach*(style==="Reyes"?12:7)+denial*(cut?35:style==="Vance"?9:4)
      + Math.min(5,nearby)-resistance*(style==="Vance"?.5:2)-depth*(style==="Vance"?1:3)
      + (a.owner===p?(hold?30+resistance*5:-45):0)
      + (kind&&kind===a.facility?100:0)+(preferred===i%2?65:0)
      + (i%2===p?.1:0);
  });
  const chosen=score.indexOf(Math.max(...score));
  const baseGuard=focus<0 && ((hold&&siege)||/retreat|withdraw|fall back/.test(phrase)||(!input&&homeThreat));
  // A continuous supply route into the enemy rear is also a viable breach.
  const breakthrough=own.size>=4&&posts.some(a=>a.owner===p&&a.linked&&dist(a,foe)<160);
  const takeHQ=focus<0&&!baseGuard&&(siege||(!kind&&flankAttack)||(!input&&(own.size>=6||breakthrough)));
  const target=focus>=0?focus:baseGuard?-2:takeHQ?-3:chosen;
  const goal=target===-2?start:target===-3?foe:posts[target];
  const laneScore=LANES.map((x,i)=>score[i+(p?2:4)] - units.filter(u=>u.owner!==p&&Math.abs(u.x-x)<80).length);
  let lane=preferred>=0?preferred:target>=0?target%2:laneScore[1]>laneScore[0]?1:0;
  const opposite=(goal.y<RIVER)!==(start.y<RIVER);
  if(opposite&&bridges[lane])lane=bridges[1-lane]?2:1-lane;
  const decoy=distract?{x:LANES[dirs[0]??(lane===0?1:0)],y:RIVER+(p?56:-56)}:null;
  const route:Point[]=[],stages:string[]=[];
  const add=(a:Point,label:string)=>{route.push({x:a.x,y:a.y});stages.push(label)};
  if(opposite){
    add({x:BRIDGES[lane],y:RIVER+(p?-68:68)},distract?"Draw fire and assemble":flankAttack?"Stage the flank":"Form up at the river");
    add({x:BRIDGES[lane],y:RIVER+(p?40:-40)},lane===2?"Cross the ford":"Cross "+flank(lane)+" Bridge");
    if(takeHQ&&flankAttack)add({x:BRIDGES[lane],y:foe.y+(p?-44:44)},"Turn behind the line");
  }
  const title=baseGuard?"Defend HQ":takeHQ?(flankAttack?"Flank enemy HQ":"Breach enemy HQ"):
    (hold?"Hold ":cut?"Isolate ":"Secure ")+posts[target].bonus.label;
  add(goal,title);
  return {title,route,stages,queue:orders.slice(1,5),fallback,focus:target,phase:0,start:tick,changed:tick,decoy,lane,armor,
    manual:!!input||focus>=0,hold:hold||baseGuard,reaction:"",lossBase:cmd.lost};
}
export const tacticalWords=/\b(push|take|attack|advance|capture|secure|flank|cross|rush|raid|strike|hold|defend|cover|protect|guard|retreat|cut|distract|seize|withdraw|divert|decoy|feint|breach|surround|encircle|west|east|north|south|behind|fall back|around)\w*/i;

// A route can name the forces to deploy ("flank with tanks") without asking
// the advisor to rebuild every camp. Explicit spending and training requests
// still go to the full staff, including combined economic and field orders.
const objectiveWords=/\b(?:hq|headquarters|bases?|west|east|north|south|bridges?|ford|outposts?|oil|factor(?:y|ies)|radar|artillery|suppl(?:y|ies)|flank\w*|feint\w*|decoy|with|diversion|fall back|retreat|withdraw)\b/i;
const productionWords=/\b(?:train\w*|recruit\w*|produc\w*|build|building|builds|buy\w*|make|manufactur\w*|fund\w*|spend\w*|invest\w*|allocat\w*|budget\w*|income|saving\w*|econom\w*|research|prioriti[sz]\w*|camps?|mix|more|fewer|less)\b|\d\s*%(?!\s*(?:of .*?\b(?:die|lost)|die|loss|casual))/i;
export function commandFor(text:string) {
  const command={type:"command" as const,text};
  return tacticalWords.test(text)&&objectiveWords.test(text)&&!productionWords.test(text)
    ? {...command,maneuver:true as const}:command;
}
