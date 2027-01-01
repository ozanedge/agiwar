import type {GameState} from "./sim";
import {WEAPONS, RELOAD_TICKS, DISABLE_TICKS, blastScale, contacts, groundClass, lastImpact, type Aim} from "../../shared/fireSupport";
import type {Point,Intel,Order} from "../../shared/front";
import {RAID_TICKS,RAID_RADIUS,INTERCEPT_TICKS,BOMB_COST,DEMO_COST,LANES,RIVER,bridge,climate,controlsBridge,coveringRadar,coveringUnit,dist,flank,flyingAt,hq,network,plan} from "../../shared/front";
import type {UnitState} from "../../shared/types";
import {UNIT_STATS,disabledTicksLeft} from "../../shared/units";

export function report(g:GameState,p:number,at:Point,text:string,weight=1) {
  const list=g.front.commands[p].reports;
  list.unshift({x:at.x,y:at.y,tick:g.tick,text,weight});
  list.length=Math.min(20,list.length);
}
function both(g:GameState,at:Point,text:string,weight=2){
  for(let p=0;p<2;p++)report(g,p,at,text,weight);
}
export function intel(g:GameState,p:number):Intel {
  const {commands,...front}=g.front;
  const army=g.units.filter(u=>u.owner===p);
  return {...front,command:commands[p],strength:army.length,isolated:army.filter(u=>u.isolated).length};
}
export function link(g:GameState) {
  const sets=[0,1].map(p=>network(g.outposts,g.front.bridges,p));
  g.outposts.forEach((a,i)=>{
    const next=a.owner>=0&&sets[a.owner].has(i);
    if(a.linked!==next&&a.owner>=0)report(g,a.owner,a,a.bonus.label+(next?" online":" cut off"),3);
    a.linked=next;
  });
  for(const u of g.units){
    if(UNIT_STATS[u.unit].building||UNIT_STATS[u.unit].flying)continue;
    u.isolated=dist(u,g.bases[u.owner])>192 && !g.outposts.some(a=>a.owner===u.owner&&a.linked&&dist(a,u)<=192&&
      ((a.y<RIVER)===(u.y<RIVER)||!g.front.bridges[LANES.indexOf(a.x)]));
  }
  return sets;
}
export function issue(g:GameState,p:number,seen:UnitState[],text="",focus=-1){
  const cmd=g.front.commands[p];
  const op=plan(g.outposts,seen,g.front.bridges,p,cmd,g.tick,text,focus);
  // A routine review of the same offensive must not recall a column that
  // already crossed the river. Keep the active route and its progress.
  const current=cmd.order;
  if(current&&!current.manual&&!op.manual&&current.focus===op.focus&&current.phase>0){
    current.start=g.tick;
    return current;
  }
  if(g.players[p].secureDuty && op.manual && !op.hold && op.focus>=0 &&
     g.outposts[op.focus].owner===-1 && /^\s*(secure|capture)\b/i.test(text))op.secureSite=true;
  cmd.order=op;
  cmd.nextReview=g.tick+60;
  report(g,p,op.route[0],cmd.leader+" · "+op.title+" / "+op.stages[0],1);
  return op;
}
export function demolish(g:GameState,p:number,lane:number) {
  if(lane!==0&&lane!==1)return "Select a bridge.";
  if(g.front.bridges[lane])return "Bridge already down.";
  if(!controlsBridge(g.outposts,g.units,p,lane,g.tick))
    return "Control a connected bridgehead or move ground troops within 64 cells.";
  if(g.players[p].resources<DEMO_COST)return "Insufficient funds for demolition.";
  g.players[p].resources-=DEMO_COST;
  g.front.bridges[lane]=450;
  for(const u of g.units)if(!UNIT_STATS[u.unit].flying&&dist(u,bridge(lane))<=12){
    u.hp-=u.maxHp*.6;
    u.y=RIVER+(u.y>RIVER?18:-18);
  }
  both(g,bridge(lane),flank(lane)+" Bridge destroyed. Repair in 45s.",5);
  link(g);
  return "";
}
export function strike(g:GameState,p:number,target:number){
  const a=g.outposts[target],cmd=g.front.commands[p];
  if(!a||!Number.isInteger(target)||a.owner===p)return "Select a neutral or hostile facility.";
  if(a.ruinedUntil>g.tick)return "The target is already in ruins.";
  if(g.tick<cmd.nextStrike)return "Air wing rearming.";
  if(g.players[p].resources<BOMB_COST)return "Insufficient funds for aircraft.";
  cmd.nextStrike=g.tick+550;
  g.players[p].resources-=BOMB_COST;
  g.front.flights.push({owner:p,origin:hq(p),x:a.x,y:a.y,start:g.tick,end:g.tick+RAID_TICKS,stopped:false});
  both(g,a,"Air raid inbound · "+a.bonus.label,4);
  return "";
}
export function fireSupport(g:GameState,p:number,seen:UnitState[],{x,y,weapon}:Aim) {
  const cmd=g.front.commands[p],player=g.players[p];
  if(weapon!=="cluster"&&weapon!=="siege")return "Unknown weapon.";
  if((cmd.nextSalvo??0)>g.tick)return "Fire support is reloading.";
  const w=WEAPONS[weapon];
  if(player.resources<w.cost){
    // Training may spend credits between the player's click and this tick.
    const missing=Math.ceil(w.cost-player.resources);
    return w.name+" not launched. "+missing+(missing===1?" credit":" credits")+" short. No reload started.";
  }
  const at={x,y};
  const n=contacts(p,seen,g.outposts,at,w.radius);
  if(!n.infantry&&!n.armor&&!n.building)return "Spot an enemy ground target inside the blast zone.";
  player.resources-=w.cost;
  cmd.nextSalvo=g.tick+RELOAD_TICKS;
  (g.front.salvos??=[]).push({x,y,weapon,owner:p,start:g.tick});
  const countdown=" · "+w.impacts[0]/10+"s";
  report(g,p,at,w.name+" launched"+countdown,4);
  report(g,1-p,at,"Incoming "+w.name.toLowerCase()+countdown,5);
  return "";
}

// Resolve each wave against current positions and ownership. No target
// tracking, splash on friendlies, air damage or remote HQ kills.
function resolveSalvos(g:GameState){
  const f=g.front;
  if(!f.salvos?.length)return;
  for(const s of f.salvos){
    const w=WEAPONS[s.weapon];
    if(!w.impacts.some(delay=>s.start+delay===g.tick))continue;
    for(const u of g.units){
      if(u.owner===s.owner||u.hp<=0)continue;
      const kind=groundClass(u);
      if(kind==="air")continue;
      const scale=blastScale(s,u,w.radius);
      if(!scale)continue;
      u.hp-=w[kind]*scale;
      // Refresh on each wave. Never stack durations or shorten a longer disable.
      if(u.hp>0)u.disabledUntil=Math.max(u.disabledUntil??0,g.tick+DISABLE_TICKS);
    }
    for(const a of g.outposts)if(a.owner===1-s.owner&&a.hp>0)
      a.hp-=w.building*blastScale(s,a,w.radius);
  }
  // Keep the event through the smoke tail so a late snapshot or replay
  // still draws the blast without issuing damage again.
  f.salvos=f.salvos.filter(s=>g.tick<=lastImpact(s)+35);
}

function botSalvo(g:GameState,p:number,seen:UnitState[],hostiles:UnitState[]){
  let best:Aim|undefined,score=0;
  for(const u of hostiles){
    if(UNIT_STATS[u.unit].flying)continue;
    const x=Math.round(u.x),y=Math.round(u.y);
    for(const weapon of ["cluster","siege"] as const){
      const w=WEAPONS[weapon];
      if(g.players[p].resources<w.cost+140)continue;
      const n=contacts(p,seen,g.outposts,{x,y},w.radius);
      const value=weapon==="cluster"?n.infantry:2*n.armor+3*n.building;
      if(value>=6&&value>score){score=value;best={x,y,weapon};}
    }
  }
  if(best)fireSupport(g,p,seen,best);
}

function ordnance(g:GameState){
  resolveSalvos(g);
  const f=g.front;
  for(const flight of f.flights){
    const at=flyingAt(flight,g.tick);
    if(!flight.stopped&&!flight.shell){
      const battery=coveringRadar(g.outposts,flight.owner,at)??coveringUnit(g.units,flight.owner,at,g.tick);
      if(battery){
        flight.stopped=true;
        flight.battery={x:battery.x,y:battery.y,unit:"unit" in battery?battery.unit:undefined};
        // The intercept is already decided. Advance the aircraft at its
        // inbound velocity while the interceptor flies to the rendezvous.
        const remaining=INTERCEPT_TICKS/(flight.end-flight.start);
        flight.x=at.x+(flight.x-flight.origin.x)*remaining;
        flight.y=at.y+(flight.y-flight.origin.y)*remaining;
        flight.end=g.tick+INTERCEPT_TICKS;
      }
    }
    if(g.tick!==flight.end)continue;
    if(flight.stopped){both(g,at,"Air defense intercepted the bomber",4);continue;}
    const radius=flight.shell?24:RAID_RADIUS;
    for(const u of g.units)if(u.owner!==flight.owner&&!UNIT_STATS[u.unit].flying&&dist(at,u)<radius){
      u.hp-=(flight.shell?28:124)*(1-.6*dist(at,u)/radius);
    }
    for(const a of g.outposts)if(a.owner===1-flight.owner&&dist(at,a)<radius)a.hp-=flight.shell?20:160;
    if(!flight.shell)both(g,at,"Bombing run hit the target",5);
  }
  f.flights=f.flights.filter(a=>g.tick<a.end);
}
function reroute(g:GameState,p:number,op:Order,lane:number,why:string){
  op.lane=lane;
  for(let i=0;i<op.route.length-1;i++)op.route[i].x=bridge(lane).x;
  op.stages[1]=lane===2?"Cross the ford":"Cross "+flank(lane)+" Bridge";
  op.changed=g.tick;op.reaction=why;
  report(g,p,bridge(lane),why,3);
}
// Re-evaluate on contact, interrupted supply, loss of a crossing or completion.
// No information from concealed enemy units is used to choose an objective.
export function review(g:GameState,p:number,visible:()=>UnitState[],bot:boolean){
  const cmd=g.front.commands[p],tick=g.tick;
  if(tick<cmd.nextReview)return;
  cmd.nextReview=tick+40;
  const seen=visible(), hostiles=seen.filter(u=>u.owner!==p);
  const us=seen.filter(u=>u.owner===p&&!UNIT_STATS[u.unit].building&&!UNIT_STATS[u.unit].flying);
  if(bot&&tick>=900&&(cmd.nextSalvo??0)<=tick&&g.players[p].resources>=WEAPONS.cluster.cost+140)
    botSalvo(g,p,seen,hostiles);
  if(bot&&tick>=450&&cmd.nextStrike<=tick&&g.players[p].resources>=BOMB_COST+140){
    const candidates=g.outposts.map((a,i)=>({i,value:a.owner===1-p&&a.linked?
      1+hostiles.filter(u=>dist(u,a)<50).length+(a.facility==="Artillery"?2:0):0})).sort((a,b)=>b.value-a.value);
    if(candidates[0].value)strike(g,p,candidates[0].i);
  }
  if(cmd.lastReport+280<=tick){
    const casualties=cmd.lost-(cmd.order?.lossBase??0);
    const isolated=us.filter(u=>u.isolated).length;
    if(casualties>0||isolated>0){
      report(g,p,us.find(u=>u.isolated)??g.bases[p],cmd.leader+" · "+casualties+" lost this operation, "+isolated+" off supply");
      cmd.lastReport=tick;
    }
  }
  const op=cmd.order;
  if(!op){issue(g,p,seen);return;}
  if(op.fallback&&cmd.lost-op.lossBase>=op.fallback){
    issue(g,p,seen,"fall back to HQ");
    report(g,p,hq(p),"Loss limit reached. Withdrawing to HQ.",4);
    return;
  }
  const threat=hostiles.some(u=>dist(u,hq(p))<90);
  const secured=op.focus>=0 && g.outposts[op.focus].owner===p;
  if((!op.manual&&((threat&&op.focus!==-2)||(!threat&&op.focus===-2)||tick-op.start>550))||
     (secured&&!op.hold)||tick-op.start>2200){
    issue(g,p,seen,secured?op.queue.join(" then "):"");return;
  }
  const goal=op.route[op.phase];
  const enemies=hostiles.filter(u=>dist(u,goal)<82).length;
  const friends=us.filter(u=>dist(u,goal)<66).length;
  if(op.route.length>=3&&op.phase<=1){
    const closed=g.front.bridges[op.lane]>0;
    const exposed=enemies>friends+(cmd.leader==="Vance"?5:2)&&tick-op.changed>140;
    if(closed||exposed){
      const other=op.lane===0?1:0;
      const best=(!g.front.bridges[other]&&hostiles.filter(u=>dist(u,bridge(other))<100).length<enemies+1)?other:2;
      if(best!==op.lane)reroute(g,p,op,best,(closed?"Bridge down":"Heavy resistance")+" · diverting to "+flank(best));
      return;
    }
  }
  if(op.phase<op.route.length-1 && (friends>=2 || tick-op.changed>(cmd.leader==="Vance"?310:490))){
    op.phase++;op.changed=tick;
    report(g,p,op.route[op.phase],cmd.leader+" · "+op.stages[op.phase],2);
  } else if(enemies>=friends+3 && !op.manual && tick-op.changed>=120){
    const next=issue(g,p,seen);
    if(op.focus!==next.focus)report(g,p,goal,"Outnumbered. Switching objective.",2);
  }
}
export function destination(g:GameState,u:UnitState):Point|null{
  const player=g.players[u.owner],cmd=g.front.commands[u.owner],op=cmd.order;
  const rally=player.rally;
  if(rally&&rally.until>g.tick){
    if(rally.supply&&u.camp==="builder"){
      // Keep engineers on the supply network during a combat rally. Public
      // ownership and friendly links suffice, even beyond the fog of war.
      let best:Point|null=null,score=Infinity;
      for(const [i,a] of g.outposts.entries()){
        if(a.owner>=0||a.ruinedUntil>g.tick)continue;
        const d=dist(a,u);
        if(d<=18)return a; // Finish a capture before responding to a new link.
        const connects=(u.owner===0?i>=6:i<2)||[i^1,i-2,i+2].some(j=>{
          const b=g.outposts[j];
          return b?.owner===u.owner&&b.linked&&((i<4)===(j<4)||!g.front.bridges[i%2]);
        });
        const cost=d+(i%2===u.id%2?0:70)+(connects?0:200);
        if(cost<score){score=cost;best=a;}
      }
      if(best)return best;
    }
    return rally;
  }
  if(!op)return null;
  if(!op.manual&&player.fieldOrder?.kind==="defend"&&(player.fieldOrder.target==="all"||player.fieldOrder.target===u.camp))return g.bases[u.owner];
  const stats=UNIT_STATS[u.unit];
  if(u.camp==="builder"&&!op.hold){
    // Keep one engineer on the selected route. Reassign if it falls or is disabled.
    // Follow the current waypoint so bridge diversions still work.
    if(op.secureSite){
      const site=g.outposts[op.focus];
      if(site?.owner===-1 && site.ruinedUntil<=g.tick &&
         g.units.find(v=>v.owner===u.owner && v.camp==="builder" && v.hp>0 && (v.disabledUntil??0)<=g.tick)===u){
        return op.route[op.phase];
      }
    }
    // Split engineers across the two supply chains even when an offensive is underway.
    const free=g.outposts.filter(a=>a.owner<0&&a.ruinedUntil<=g.tick);
    // On an HQ assault the first engineer secures supply, the next escorts
    // the attack. Alternate the supply teams between the home Oil and Factory
    // lanes. Global ID parity can send every new engineer on one side to war.
    const slot=op.manual&&op.focus===-3?u.engineerIndex:undefined;
    const lane=slot===undefined?u.id%2:(Math.floor(slot/2)+1-u.owner)%2;
    const cost=(a:Point)=>dist(a,u)+(a.x===LANES[lane]?0:70);
    if(free.length&&(!op.manual||(slot??u.id)%2===0))return free.sort((a,b)=>cost(a)-cost(b))[0];
  }
  if(op.decoy && op.phase<2 && (u.camp==="recon"||u.id%4===0&&stats.family!=="tank"))return op.decoy;
  if(u.camp==="defensive"&&!(op.armor&&stats.family==="tank")&&op.focus!==-2){
    if(cmd.leader==="Reyes"||u.id%3===0&&cmd.leader!=="Vance")return null;
    const a=g.outposts.find(b=>b.owner===u.owner&&b.linked&&b.hp<b.maxHp);
    if(a&&op.focus!==-3)return a;
  }
  return op.route[op.phase];
}

export function beforeTick(g:GameState){
  const f=g.front;
  let rebuild=false;
  for(let i=0;i<2;i++)if(f.bridges[i]&&--f.bridges[i]===0){
    both(g,bridge(i),flank(i)+" Bridge restored"); rebuild=true;
  }
  if(g.tick%10===1)f.weather=climate(g.tick,g.seed);
  ordnance(g);
  return rebuild;
}
export function afterTick(g:GameState,visible:(p:number)=>UnitState[]){
  const f=g.front;
  for(const a of g.outposts){
    if(a.owner>=0&&a.hp<=0){
      both(g,a,a.bonus.label+" destroyed",4);
      a.owner=-1;a.ruinedUntil=g.tick+120;a.linked=false;a.capProgress=0;a.capOwner=-1;a.hp=0;
    }
    if(a.ruinedUntil>g.tick)continue;
    if(a.owner!==-1)continue;
    a.hp=a.maxHp;
    const near=g.units.filter(u=>!UNIT_STATS[u.unit].building&&!UNIT_STATS[u.unit].flying&&dist(u,a)<=18&&!disabledTicksLeft(u,g.tick));
    const p=near[0]?.owner;
    if(p==null||near.some(u=>u.owner!==p)){
      a.capProgress=Math.max(0,a.capProgress-.006);if(!a.capProgress)a.capOwner=-1;continue;
    }
    if(a.capOwner!==p){a.capOwner=p;a.capProgress=0;}
    a.capProgress+=near.some(u=>u.camp==="builder")?1/40:1/100;
    if(a.capProgress>=1){
      a.owner=p;a.capProgress=0;a.capOwner=-1;
      report(g,1-p,a,"Enemy seized "+a.bonus.label,3);
      report(g,p,a,"Captured "+a.bonus.label,4);
    }
  }
  link(g);
  if(g.tick%10!==0)return;
  for(let p=0;p<2;p++){
    const guns=g.outposts.filter(a=>a.owner===p&&a.linked&&a.facility==="Artillery"&&(g.tick+a.id*10)%130===0);
    if(!guns.length)continue;
    const seen=visible(p).filter(u=>u.owner!==p&&!UNIT_STATS[u.unit].flying);
    for(const gun of guns){
      const near=seen.filter(u=>dist(gun,u)<205);
      if(!near.length)continue;
      const crowd=(u:UnitState)=>near.filter(v=>dist(v,u)<22).length;
      const aim=near.reduce((best,u)=>crowd(u)>crowd(best)?u:best);
      f.flights.push({owner:p,x:aim.x,y:aim.y,start:g.tick,end:g.tick+19,shell:true,stopped:false,origin:{x:gun.x,y:gun.y}});
    }
  }
}
