import {raidDefense,raidRisk} from "./raidRisk";
import {rallyDuty} from "./rallyDuty";
import {bridgeImpact,rallySupply,siteImpact} from "./supply";
import {forgePlan} from "../../../shared/armory";
import {contacts,DISABLE_TICKS,WEAPONS} from "../../../shared/fireSupport";
import {unitCost} from "../../../shared/doctrine";
import {BOMB_COST, CAP, DEMO_COST, LANES, bridge, hq, controlsBridge, dist, flank, type Point} from "../../../shared/front";
import {DEFAULT_BUILD_RADIUS, FACTION_TURRET, GRID_SCALE, UNIT_STATS, disabledTicksLeft, roleName} from "../../../shared/units";
import {elevationAt, isPassable} from "../../../shared/terrain";
import type {BaseState, ClientMsg, Outpost, StateMsg, UnitState} from "../../../shared/types";
import {flightHeight} from "./weapons";

// The simulation renews this marker every tick while a field tactic is
// applied. It indicates activity, not the remaining duration of an order.
export function activeTactic(s:Pick<StateMsg,"tick">,u:UnitState){
  if(!u.camp||u.hp<=0||!(u.overrideUntil>s.tick))return "";
  return "Active · "+(u.overrideLabel?.trim()||"Field tactic");
}

export function retreatLabel(s:Pick<StateMsg,"you"|"tick">,u:UnitState){
  if(u.owner!==s.you||!u.retreating||disabledTicksLeft(u,s.tick))return "";
  return dist(u,hq(s.you))<=6*GRID_SCALE?"Wounded · at HQ":"Wounded · retreating";
}

export type Target =
  | {kind:"ground"; point:Point}
  | {kind:"bridge"; index:number; point:Point}
  | {kind:"post"; index:number; owner:number; point:Point}
  | {kind:"base"; owner:number; point:Point}
  | {kind:"unit"; id:number; point:Point};

export type FieldAction = Extract<ClientMsg,{type:"front"|"setRally"|"build"|"fireSupport"|"cancelFieldOrder"}>
  | {type:"inspect"; id:number|null}
  | {type:"operations"; index:number}
  | {type:"center"; point:Point; lift:number};

const dx=18/GRID_SCALE,dy=9/GRID_SCALE;
const inMap=(s:StateMsg,p:Point)=>p.x>=0&&p.y>=0&&p.x<s.gridW&&p.y<s.gridH;
const elevation=(s:StateMsg,p:Point)=>elevationAt(p.x,p.y,s.seed,s.gridW,s.gridH);

// Invert the diamond projection along a line of constant x-y. Check the
// possible elevation offsets to land on the visible slope, including cliffs.
export function groundCell(s:StateMsg,world:Point){
  const diff=world.x/dx,sum=world.y/dy;
  const x=Math.round((sum+diff)/2),y=Math.round((sum-diff)/2);
  let point:Point|null=null,best=dy+0.01;
  for(let i=0;i<=Math.ceil(281/GRID_SCALE/(2*dy));i++){
    const p={x:x+i,y:y+i};
    if(!inMap(s,p))continue;
    const error=Math.abs((p.x+p.y)*dy-elevation(s,p)-world.y);
    if(error<=best){point=p;best=error;}
  }
  return point;
}

// Hit-test only what this player can see. In battle view aircraft and ground
// units glide between snapshots, so take the rendered center when available.
export function targetAt(s:StateMsg,world:Point,zoom:number,tactical:boolean,rendered:(id:number)=>Point|undefined):Target|null{
  const project=(p:Point)=>({x:(p.x-p.y)*dx,y:(p.x+p.y)*dy-elevation(s,p)});
  let target:Target|null=null,nearest=1;
  for(const u of s.units){
    const pt=(!tactical&&rendered(u.id))||project(u);
    const st=UNIT_STATS[u.unit],lift=flightHeight(u.unit);
    const size=tactical?7:(lift?22:st.building?20:st.family==="gunner"?7:14);
    const r=Math.max(9/zoom,size*(u.scale??1)**2);
    const offset=tactical?0:lift?5:st.building?12:6;
    const d=Math.hypot((world.x-pt.x)/r,(world.y-pt.y+lift+offset)/(r*.84));
    if(d<=nearest){
      nearest=d;
      target={kind:"unit",id:u.id,point:{x:u.x,y:u.y}};
    }
  }
  if(target)return target;
  // Account for the visible height of the building and its nameplate.
  const structures:(Outpost|BaseState)[]=[...s.outposts,...s.bases];
  for(const a of structures){
    const pt=project(a),post="facility" in a,side=post?84:190;
    const x=Math.abs(world.x-pt.x),y=world.y-pt.y;
    const radius=Math.max(10/zoom,post?12:21);
    if(tactical ? x>radius||Math.abs(y)>radius :
       x>side*.55||y>side*.25||y< -side*.76-(post&&a.capProgress?48:26))continue;
    const point={x:a.x,y:a.y},owner=a.owner;
    if(post)return {kind:"post",index:a.id-1,point,owner};
    return {kind:"base",point,owner};
  }
  for(const [index,x] of LANES.entries()){
    const point=bridge(index);
    const a=world.x/dx-(x-point.y),b=(world.y+5)/dy-(x+point.y);
    if(Math.abs(a+b)<=27&&Math.abs(b-a)<=39)return {kind:"bridge",point,index};
  }
  const point=groundCell(s,world);
  return point?{kind:"ground",point}:null;
}

export type Icon="flag"|"supply"|"tower"|"shield"|"attack"|"plane"|"blast"|"map"|"inspect"|"resume"|"center"|"cluster"|"siege";
export type Choice={label:string; icon:Icon; action:FieldAction; detail?:string; blocked?:string; hint?:string};

export function fieldOrders(s:StateMsg,t:Target,pinned:number|undefined,raidPending:boolean){
  const rows:Choice[]=[],p=s.you,cmd=s.front.command;
  let point=t.point,lift=0,title="Field orders",status="Terrain",tone="field";
  const front=(action:Extract<FieldAction,{type:"front"}>["action"],index=0):FieldAction=>({type:"front",action,index});
  const map=(index:number)=>rows.push({label:"View in Operations",icon:"map",action:{type:"operations",index}});
  const side=(owner:number)=>owner<0?"Neutral":owner===p?"Friendly":"Enemy";
  const funds=(cost:number)=>s.resources<cost?"Need "+(cost-s.resources)+" more credits":undefined;
  const rally=(scope:"both"|"combat"="both")=>{
    const x=Math.round(point.x),y=Math.round(point.y);
    if(!inMap(s,{x,y}))return;
    status+=" · "+rallySupply(s,{x,y});
    const {open,sites}=rallyDuty(s);
    rows.push({label:"Combat rally",icon:"supply",detail:"30s",
      hint:open?"Engineers seek "+sites:"Engineers join until a site opens",
      action:{type:"setRally",x,y,supply:true}});
    if(scope==="both")rows.push({label:"Rally everyone",icon:"flag",detail:"30s",hint:"Engineers follow the flag",
      action:{type:"setRally",x,y}});
  };
  switch(t.kind){
    case "unit": {
      const u=s.units.find(u=>u.id===t.id);
      if(!u)return null;
      point={x:u.x,y:u.y};lift=flightHeight(u.unit);
      const forged=u.forgeId ? forgePlan(u.forgeId,s.armies?.[u.owner],s.factions?.[u.owner] ?? s.faction) : undefined;
      title=forged?.name ?? UNIT_STATS[u.unit].label;tone=side(u.owner);
      status=tone+" · "+Math.ceil(u.hp)+" / "+u.maxHp+" HP · "+roleName(u.unit);
      const remaining=disabledTicksLeft(u,s.tick);
      if(remaining)status="Disabled "+Math.ceil(remaining/10)+"s · "+status;
      const retreat=retreatLabel(s,u);
      if(retreat)status=retreat+" · "+status;
      const tactic=activeTactic(s,u);
      if(tactic)status+=" · "+tactic;
      const selected=pinned===u.id;
      rows.push({label:selected?"Unpin unit":"Inspect unit",icon:"inspect",action:{type:"inspect",id:selected?null:u.id}});
      rally();
      if(tactic&&u.owner===p)rows.push({
        label:"Cancel field tactic",icon:"resume",action:{type:"cancelFieldOrder"},
        hint:"Restore normal behavior for all affected units. Keep the current rally."
      });
      break;
    }
    case "post": {
      const a=s.outposts[t.index];
      if(!a||a.owner!==t.owner)return null;
      point={x:a.x,y:a.y};
      const own=a.owner===p,ruins=a.ruinedUntil>s.tick;
      title=a.bonus.label;tone=side(a.owner);
      status=ruins?"Rebuilding · "+Math.ceil((a.ruinedUntil-s.tick)/10)+"s":tone+(a.owner<0?"":" · "+Math.ceil(a.hp)+" HP");
      const impact=!ruins&&siteImpact(s,t.index);
      if(impact)status+=" · "+impact;
      rows.push({label:own?"Defend site":"Secure site",icon:own?"shield":"flag",action:front(own?"defend":"secure",t.index),
        hint:own?raidDefense(s,a)?.label:undefined,
        detail:own?"With engineers":undefined,
        blocked:ruins?"Site in ruins":undefined});
      if(!own)rows.push({label:"Air raid",icon:"plane",detail:BOMB_COST+" cr",action:front("strike",t.index),
        hint:ruins?undefined:raidRisk(s,a)?.warning,
        blocked:ruins?"Site in ruins":raidPending?"Launching":cmd.nextStrike>s.tick?"Rearming · "+Math.ceil((cmd.nextStrike-s.tick)/10)+"s":funds(BOMB_COST)});
      rally("combat");
      map(t.index);
      break;
    }
    case "bridge": {
      const down=s.front.bridges[t.index];
      title=flank(t.index)+" Bridge";
      status=down?"Reopens in "+Math.ceil(down/10)+"s":"Open · "+bridgeImpact(s,t.index);
      if(!down)rally();
      rows.push({label:"Demolish bridge",icon:"blast",detail:DEMO_COST+" cr",action:front("demolish",t.index),
        blocked:down?"Bridge down":!controlsBridge(s.outposts,s.units,p,t.index,s.tick)?"Move active troops closer":funds(DEMO_COST)});
      map(8+t.index);
      break;
    }
    case "base": {
      const base=s.bases.find(b=>b.owner===t.owner);
      if(!base)return null;
      const own=t.owner===p;
      title=own?"Your headquarters":"Enemy headquarters";tone=side(t.owner);
      status=Math.ceil(base.hp)+" / "+base.maxHp+" HP";
      rows.push({label:own?"Defend HQ":"Attack HQ",icon:own?"shield":"attack",action:front(own?"defendHQ":"attackHQ",t.owner),
        hint:own?"Engineers defend too. Combat rally lets them claim sites.":
          rallyDuty(s).open?"Engineers can join the assault. Combat rally prioritizes supply.":undefined});
      rally();
      break;
    }
    case "ground": {
      const base=s.bases.find(b=>b.owner===p);
      const unit=FACTION_TURRET[s.faction],st=UNIT_STATS[unit],cost=unitCost(unit,s.armyDoctrine);
      const buildable=isPassable(point.x,point.y,s.seed,s.gridW,s.gridH);
      status="Sector "+point.x+" / "+point.y;
      rally();
      rows.push({label:"Build "+st.label,icon:"tower",detail:cost+" cr",action:{type:"build",unit,...point},
        blocked:!base||dist(base,point)>DEFAULT_BUILD_RADIUS?"Outside HQ range":!buildable?"Unsuitable terrain":s.front.strength>=CAP?"Unit limit reached":funds(cost)});
      break;
    }
  }
  const x=Math.round(point.x),y=Math.round(point.y);
  if(!lift&&inMap(s,{x,y}))for(const weapon of ["cluster","siege"] as const){
    const w=WEAPONS[weapon];
    // Sites take damage, but only surviving units (including turrets) get a timer.
    const n=contacts(p,s.units,[],{x,y},w.radius);
    const sites=contacts(p,[],s.outposts,{x,y},w.radius).building;
    const units=n.infantry+n.armor+n.building,count=units+sites;
    const heavy=n.armor+n.building+sites;
    const specialty=weapon==="cluster"?n.infantry+" infantry":
      heavy+(heavy===1?" vehicle or building":" vehicles or buildings");
    const targets=units?count+" in zone · "+specialty:sites+(sites===1?" outpost":" outposts")+" in zone";
    const timing=(w.impacts.length>1?w.impacts.length+" waves from ":"Impact in ")+w.impacts[0]/10+"s";
    const effect=units?DISABLE_TICKS/10+"s unit disable":"Damage only";
    const wait=(cmd.nextSalvo??0)-s.tick;
    rows.push({label:w.name,icon:weapon,detail:w.cost+" cr",action:{type:"fireSupport",weapon,x,y},
      hint:targets+"\n"+timing+" · "+effect,
      blocked:wait>0?"Reloading · "+Math.ceil(wait/10)+"s":!count?"No ground targets in sight":funds(w.cost)});
  }
  if(s.rally)rows.push({label:"Cancel rally",icon:"resume",action:front("cancelRally")});
  else if(cmd.order?.manual)rows.push({label:"Resume auto orders",icon:"resume",action:front("auto")});
  rows.push({label:"Center view",icon:"center",action:{type:"center",point,lift}});
  return {title,status,tone: tone.toLowerCase(),rows};
}
