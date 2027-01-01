import {activeRally,rallyDuty,siteRally} from "./rallyDuty";
import {forceSummary} from "./deployment";
import {supportView} from "./supportView";
import {incomingStrike} from "./incomingStrike";
import {enemyHQ,homeContacts} from "./homeContacts";
import {bridgeImpact,isolationPenalty,pushSupply,rallySupply,siteImpact} from "./supply";
import {flightHeight} from "./weapons";
import {incomingRaid,raidDefense,raidRisk} from "./raidRisk";
import {raidCamera} from "./airraid";
import {WEAPONS,RELOAD_TICKS,DISABLE_TICKS,lastImpact,type Aim} from "../../../shared/fireSupport";
import {previewOrder} from "./noRetreat";
import {BOMB_COST,RAID_RADIUS,DEMO_COST,benefit,commandFor,controlsBridge,bridge,dist,edges,flank,hq,leaders,plan,tacticalWords,timeCode,type Flight,type Leader,type Order,type Point,type Report} from "../../../shared/front";
import type {ClientMsg,StateMsg} from "../../../shared/types";
import {elevationAt,heightAt} from "../../../shared/terrain";
import {color,cyan,gold,recordImpact,red,warFX,type Mark} from "./warfx";
import "./operations.css";

const $=(id:string)=>document.getElementById(id)!;
function rallyLabel(s:StateMsg,flag:NonNullable<StateMsg["rally"]>){
  const own=dist(flag,hq(s.you))===0,enemy=dist(flag,hq(1-s.you))===0;
  const site=s.outposts.find(a=>a.x===flag.x&&a.y===flag.y);
  const target=own?"our HQ":enemy?"enemy HQ":site?.bonus.label??(flag.x+" / "+flag.y);
  const name=flag.supply?(own?"Guard ":enemy?"Push ":"Combat rally · "):"Rally everyone · ";
  return name+target+" · "+Math.ceil((flag.until-s.tick)/10)+"s";
}
type Camera={x:number;y:number;zoom:number};
export function operations(stage:HTMLElement,send:(c:ClientMsg)=>void,camera:()=>Camera,move:(c:Camera)=>void,replayFrame:(s:StateMsg,seek:boolean)=>void){
  const fx=warFX(stage);
  const bar=document.createElement("div");
  bar.id="warbar";
  bar.innerHTML='<button id="ops-open" title="Open the operations map (M)">Operations</button><button id="control-score" title="HQ health and connected supply sites"></button><span id="conditions"></span><button id="director" title="Follow the biggest battles (C)">Director</button><button id="home-camera" title="Focus your HQ (H)">HQ</button>';
  $("title").after(bar);
  stage.insertAdjacentHTML("beforeend",'<button id="dispatch"><b></b><span></span></button><div id="scope-wrap"><button id="enemy-camera" aria-keyshortcuts="E" hidden><span>Enemy HQ <kbd>E</kbd></span><strong id="enemy-percent"></strong><i id="enemy-health"></i></button><button id="scope" title="Open the operations map"><canvas id="overview" width="220" height="290"></canvas></button><button id="support-camera" aria-keyshortcuts="G" hidden><span>Support <kbd>G</kbd></span><strong id="support-ready"></strong><span id="support-view"></span></button></div>');
  const dialog=document.createElement("dialog");
  dialog.id="operations";
  dialog.innerHTML=`<div class="ops-title"><div><h2><span id="op-map-label">Operations map</span><button id="op-incoming" hidden></button></h2><div id="op-score"></div></div><button id="close-map">Close</button></div>
  <div class="ops-body"><div class="ops-cartography">
    <canvas width="780" height="1200" id="atlas" aria-label="Select an installation or bridge on the map"></canvas>
    <div id="places"></div></div>
  <section>
    <div class="ops-part"><h3 id="site-name" tabindex="-1"></h3><p id="site-info"></p>
    <div class="ops-row"><button id="op-action" aria-describedby="site-info"></button><button id="op-site-rally" aria-describedby="site-info" hidden>Combat rally · 30s</button><button id="op-bomb" aria-describedby="op-risk"></button><button id="op-see">Focus</button></div>
    <p id="op-risk"></p>
    <p id="op-result" role="status"></p></div>
    <div class="ops-part"><h3>Field command</h3><div class="ops-row" id="leadership"><button>Mercer</button><button>Reyes</button><button>Vance</button></div>
    <p id="op-style"></p><div id="op-phase"></div><p id="op-path"></p>
    <div class="ops-row"><button id="op-flank">Feint & flank</button><button id="op-cut">Cut supply</button><button id="op-auto">Auto</button></div>
    <div class="ops-rally">
      <strong>Combat rally · 30s</strong>
      <p id="op-contacts"></p>
      <div class="ops-row"><button id="op-guard" aria-describedby="op-rally-hint">Guard our HQ</button><button id="op-push" aria-describedby="op-supply op-rally-hint">Push enemy HQ</button><button id="op-cancel" disabled>Cancel</button></div>
      <div class="op-supply-box"><span id="op-supply"></span>
        <button id="op-link" hidden></button></div>
      <span id="op-rally-hint"></span>
      <button id="op-convert" aria-describedby="op-rally-hint" hidden>Switch to Combat rally · 30s</button>
    </div>
    <button id="op-enemy" aria-keyshortcuts="E" hidden></button>
    <div class="ops-rally"><strong>Fire support</strong>
      <p id="op-support-status"></p>
      <button id="op-group" aria-keyshortcuts="G"></button>
      <p>Press G to view spotted targets. Right-click or hold to aim. Barrage costs ${WEAPONS.cluster.cost} credits and siege costs ${WEAPONS.siege.cost}. Both share a ${RELOAD_TICKS/10}s reload.</p>
    </div>
    <p id="op-units" title="Mobile includes aircraft, engineers and disabled units. Defenses also use deployment slots."></p><div id="reports"></div></div>
    <details><summary>Battle rules</summary><p>Destroy their HQ to win. You can lose every supply site and still fight back while your HQ stands. If both bases fall together, the match is a draw.</p>
    <p>Inspect any unit to see its strengths. Anti-infantry fire deals 2× damage to troops. Anti-armor fire deals 1.6× to vehicles and buildings. Only air defenses can shoot aircraft. Specialists cover two classes. Screen fragile heavy weapons with tougher escorts.</p>
    <p>Right-click or hold near spotted ground targets for fire support. Cluster barrage fires three waves against infantry. Siege missile crushes tanks, towers and outposts. Aim ahead of moving units. Click an incoming warning or press J to see the blast zone. The count includes your ground units, turrets and outposts currently inside it. Damage falls off at the edge. Both share a ${RELOAD_TICKS/10}s reload and spare friendlies, aircraft and HQs.</p>
    <p>Surviving enemy ground units and turrets are disabled for ${DISABLE_TICKS/10}s after the last hit. Send forces in while the countdown is running. Disabled troops cannot move, fire, intercept bombers or contest outposts.</p>
    <p>Hold a site with ground units for 10s or builders for 4s. Destroy hostile buildings to capture the ruins after 12s. Cut routes disable sites. Isolated ground units lose 26% speed and 30% damage. The push preview shows supply at the enemy HQ and the fewest sites needed to reach it. Conditions can change along the way. View selects a site without issuing an order.</p>
    <p>Secure the nearest bridgehead or get ground forces close to demolish a bridge for 45s. The central ford stays open. A gold ! on a friendly site means no air cover along the bomber route. Check the site for details. Press J to view an incoming raid. Siege and barrage warnings take priority. Raid warnings use connected enemy radar and spotted air defenses. Unseen or moving units can still intercept. Direct rocket and missile hits down any aircraft. Radar and anti-air units can intercept bombers. Rain slows ground troops and reduces accuracy and sight. Darkness shortens sight.</p>
    <p>Only the Operations map shows supply lines and orders. White dashes show the main route and purple dashes show a diversion. A gold ring marks the active rally instead. The HQ badge counts active enemies spotted nearby that can damage your base. Press H to look home. When you have sight of the enemy HQ, click its health bar above the minimap or press E to look there. The nearby count in Operations includes your active units capable of damaging the HQ. They may still be out of range. Guard our HQ for a raid, then Push enemy HQ to counterattack. Cancel ends the rally and returns control to the field commander. Right-click the battlefield or hold on touchscreens for field orders. A gold ring marks units following an active tactic. To end No retreat, choose Cancel field tactic on one of those friendly units. This keeps your rally in place. Double-click for a 30s Combat rally. Engineers seek neutral sites first, then join the rally. Shift-double-click or choose Rally everyone to bring them too. Switch to Combat rally here to keep the flag in place and restart its 30s timer. Drag to pan, scroll to zoom. M opens this map, C follows battles, H returns to HQ. O opens Orders, B opens Budget, A opens Artifacts, I toggles immersive view.</p></details>
    </section></div>`;
  document.body.appendChild(dialog);
  const playback=document.createElement("div");
  playback.id="playback";
  playback.hidden=true;
  playback.innerHTML='<button id="pause-reel">Pause</button><input aria-label="Battle timeline" id="scrub" type="range" min="0" value="0"><span id="reel-time"></span><button id="reel-rate">1×</button><button id="reel-next">Next highlight</button><button id="exit-reel">Results</button>';
  document.body.appendChild(playback);
  const timeline=$("scrub") as HTMLInputElement,atlas=$("atlas") as HTMLCanvasElement,mini=$("overview") as HTMLCanvasElement;
  const bg=document.createElement("canvas");
  bg.width=260;bg.height=400;
  const marks:Mark[]=[],frames:StateMsg[]=[],highlights:Report[]=[];
  let state:StateMsg|undefined,preview:Order|null=null,selected=-1,watch=false,over=false,playing=false,paused=false;
  // A short-lived receipt for the player's own unqueued Secure order. Review can
  // already have picked another automatic objective by the next visible frame.
  let captured:{index:number;until:number}|undefined;
  function trackCapture(s:StateMsg){
    const before=state,op=s.front.command.order;
    if(!before||before.seed!==s.seed||before.you!==s.you||s.tick<before.tick||over||playing||activeRally(s)){
      captured=undefined;
      return;
    }
    const last=before.front.command.order;
    if(last?.secureSite&&!last.queue.length&&!activeRally(before)&&s.tick-before.tick<=40&&
       before.outposts[last.focus]?.owner===-1&&s.outposts[last.focus]?.owner===s.you){
      captured={index:last.focus,until:s.tick+100};
    }
    if(captured&&(s.tick>=captured.until||!siteRally(s,captured.index)||
       (op?.manual&&(!op.secureSite||op.focus!==captured.index||op.queue.length))))captured=undefined;
  }
  let target:Point|null=null,lastSwap=-100,stamp=0,lastFrame=0,position=0,speed=1,seed=-1,frameIndex=0,lastRecorded=-1;
  function buildMap(s:StateMsg){
    const c=bg.getContext("2d")!;
    for(let y=0;y<400;y+=2)for(let x=0;x<260;x+=2){
      const e=heightAt(x*2,y*2,s.seed,s.gridW,s.gridH);
      c.fillStyle=e<.34?"#113343":e>.82?"#46525c":e>.65?"#293f45":e<.4?"#424e44":"#203739";
      c.fillRect(x,y,2,2);
    }
    const places=$("places");
    places.replaceChildren();
    for(let i=0;i<10;i++){
      const a=i<8?s.outposts[i]:bridge(i-8);
      const b=document.createElement("button");
      b.style.left=(a.x/5.2)+"%";b.style.top=(a.y/8)+"%";
      b.onclick=()=>{selected=i;$("op-result").textContent="";update();};
      places.appendChild(b);
    }
    seed=s.seed;
  }
  function drawSupplyLines(c:CanvasRenderingContext2D,s:StateMsg){
    const endpoint=(i:number)=>i>=0?s.outposts[i]:{...hq(-1-i),owner:-1-i,linked:true};
    c.save();
    c.lineCap="round";
    for(const [from,to] of edges(s.front.bridges)){
      const a=endpoint(from),b=endpoint(to);
      const live=a.owner>=0&&a.owner===b.owner&&a.linked&&b.linked;
      c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);
      c.strokeStyle=live?color(a.owner,s.you):"#a6c9dc";
      c.lineWidth=live?2.5:1;
      c.globalAlpha=live?.9:.4;
      c.setLineDash(live?[]:[3,4]);c.stroke();
    }
    c.restore();
  }
  function drawOrders(c:CanvasRenderingContext2D,s:StateMsg,order:Order|null){
    if(!order)return;
    const home=hq(s.you);
    c.save();
    c.lineCap="round";c.lineWidth=2;c.globalAlpha=.96;
    const path=(points:Point[],ink:string)=>{
      c.strokeStyle=ink;c.setLineDash([7,5]);c.lineDashOffset=-s.tick%12;
      c.beginPath();c.moveTo(home.x,home.y);
      for(const p of points)c.lineTo(p.x,p.y);
      c.stroke();c.setLineDash([]);
      const {x,y}=points[points.length-1];
      c.beginPath();c.arc(x,y,16,0,Math.PI*2);c.stroke();
    };
    path(order.route,"#f0efff");
    if(order.decoy)path([order.decoy],"#cda2ff");
    c.restore();
  }
  function drawMap(s:StateMsg,canvas:HTMLCanvasElement,large:boolean){
    const c=canvas.getContext("2d")!;
    c.setTransform(canvas.width/520,0,0,canvas.height/800,0,0);
    c.drawImage(bg,0,0,520,800);
    c.strokeStyle="#8ebebe24";c.lineWidth=1;
    c.beginPath();
    for(let i=0;i<=800;i+=65){c.moveTo(0,i);c.lineTo(520,i);c.moveTo(i,0);c.lineTo(i,800);}
    c.stroke();
    if(large){
      drawSupplyLines(c,s);
      // A rally supersedes the field order. The preview still shows a draft route.
      const flag=activeRally(s);
      if(!flag||preview)drawOrders(c,s,preview??s.front.command.order);
      else {
        c.save();
        c.strokeStyle=gold;c.lineWidth=3;
        c.beginPath();c.arc(flag.x,flag.y,18,0,2*Math.PI);c.stroke();
        c.restore();
      }
    }
    for(const a of s.outposts){
      c.fillStyle=color(a.owner,s.you);
      c.fillRect(a.x-11,a.y-11,22,22);
      if(a.capProgress){c.fillStyle=color(a.capOwner,s.you);c.fillRect(a.x-48,a.y+29,96*a.capProgress,5);}
    }
    for(let i=0;i<3;i++){
      const a=bridge(i);
      c.fillStyle=s.front.bridges[i]?red:"#aabdc5";c.fillRect(a.x-6,a.y-19,12,38);
    }
    c.textAlign="center";c.font="bold 18px monospace";
    for(const p of [0,1]){
      const a=hq(p);c.fillStyle=color(p,s.you);c.fillRect(a.x-12,a.y-10,24,20);
      if(large)c.fillText(p===s.you?"YOUR HQ":"ENEMY HQ",a.x,a.y+(p?34:-24));
    }
    for(const u of s.units){
      c.fillStyle=u.isolated&&u.owner===s.you?gold:color(u.owner,s.you);
      c.fillRect(u.x-3,u.y-3,large?6:9,large?6:9);
    }
    for(const salvo of s.front.salvos??[]){
      if(s.tick>lastImpact(salvo))continue;
      c.save();
      c.fillStyle=c.strokeStyle=salvo.owner===s.you?gold:red;
      c.lineWidth=large?2:5;
      c.beginPath();c.arc(salvo.x,salvo.y,WEAPONS[salvo.weapon].radius,0,Math.PI*2);
      c.globalAlpha=.22;c.fill();c.globalAlpha=.95;c.stroke();c.restore();
    }
    const raid=incomingRaid(s);
    if(raid){
      c.save();
      c.strokeStyle=red;c.lineWidth=large?3:5;
      c.strokeRect(raid.site.x-RAID_RADIUS,raid.site.y-RAID_RADIUS,2*RAID_RADIUS,2*RAID_RADIUS);
      c.restore();
    }
    const {x,y,zoom}=camera();
    c.lineWidth=large?1:3;c.strokeStyle="#fff9";
    c.beginPath();
    for(const [i,j] of [[0,0],[1,0],[1,1],[0,1]]){
      const a=(i*stage.clientWidth-x)/(4.5*zoom),b=(j*stage.clientHeight-y)/(2.25*zoom);
      c.lineTo((b+a)/2,(b-a)/2);
    }
    c.closePath();c.stroke();
    if(!large)return;
    Array.from($("places").children).forEach((node,i)=>{
      const btn=node as HTMLButtonElement,a=s.outposts[i];
      btn.style.color=a?color(a.owner,s.you):s.front.bridges[i-8]?red:"#e6f8ff";
      btn.textContent=a?(a.ruinedUntil>s.tick?"Ruins":a.facility+(a.owner>=0&&!a.linked?" ×":"")):(i===8?"W Bridge":"E Bridge");
      const defense=a&&raidDefense(s,a);
      const inbound=a&&raid?.site===a;
      const detail=inbound?"Air raid inbound · "+raid.exposure+(defense?" · "+defense.label:""):defense?.label;
      btn.setAttribute("data-air",inbound?"inbound":defense&&!defense.covered?"open":"");
      btn.title=detail??"";
      btn.setAttribute("aria-label",detail?a.bonus.label+" · "+detail:btn.textContent);
      btn.setAttribute("aria-pressed",String(i===selected));
    });
  }
  function focus(a:Point,zoom=1.75,gain=1){
    if(!state)return;
    const c=camera(),z=c.zoom+(zoom-c.zoom)*gain;
    const y=(a.x+a.y)*2.25-elevationAt(a.x,a.y,state.seed,state.gridW,state.gridH);
    const x=(a.x-a.y)*4.5;
    // Ease the world-space center independently from the lens.
    const w=stage.clientWidth/2,h=stage.clientHeight/2;
    move({x:w-z*((w-c.x)/c.zoom*(1-gain)+x*gain),y:h-z*((h-c.y)/c.zoom*(1-gain)+y*gain),zoom:z});
  }
  let pendingRaid:"map"|"field"|null=null, riding:Flight|null=null,framing=1.45;
  function director(on:boolean){
    riding=null;
    watch=on;lastSwap=-100;target=null;
    $("director").setAttribute("aria-pressed",String(on));
    $("director").textContent=on?"Following":"Director";
  }
  function follow(s:StateMsg){
    const since=s.tick-lastSwap;
    if(target&&since>=0&&since<39)return;
    const big=s.front.command.reports.find(e=>e.weight>=4&&s.tick-e.tick<24);
    const clash:Point[]=[...s.shots.map(a=>({x:a.bx,y:a.by})),...s.deaths].slice(0,36);
    const intensity=(a:Point)=>clash.filter(b=>dist(a,b)<66).length;
    const siege=s.outposts.find(a=>a.capProgress>.15);
    const vanguard=s.units.filter(u=>u.owner===s.you).sort((a,b)=>dist(a,hq(1-s.you))-dist(b,hq(1-s.you)))[0];
    const focal=big??s.front.flights[0]??clash.sort((a,b)=>intensity(b)-intensity(a))[0]??siege??vanguard??hq(s.you);
    // Fit both ends of nearby volleys. Hold the framing between cuts so gaps in fire
    // don't pump the zoom. Every subject comes from the player's visible snapshot.
    const points:(Point & {lift?: number})[]=[focal];
    for(const a of s.shots.slice(0,36)){
      if(dist(focal,{x:a.bx,y:a.by})<=46)points.push({x:a.ax,y:a.ay,lift:flightHeight(a.kind)},{x:a.bx,y:a.by,lift:flightHeight(a.airTarget)});
    }
    const u=points.map(a=>(a.x-a.y)*4.5),v=points.map(a=>(a.x+a.y)*2.25-(a.lift??0));
    const left=Math.min(...u),right=Math.max(...u),top=Math.min(...v),bottom=Math.max(...v);
    target={x:(left+right)/18+(top+bottom)/9,y:(top+bottom)/9-(left+right)/18};
    framing=Math.max(.65,Math.min(big?2.08:points.length>1?1.85:1.46,
      stage.clientWidth/(right-left+260),stage.clientHeight/(bottom-top+212)));
    lastSwap=s.tick;
  }
  function choose(i:number){
    selected=i;
    $("op-result").textContent="";
    if(!dialog.open)dialog.showModal();
    update();
  }
  function toggle(){
    if(dialog.open){dialog.close();return;}
    if(!state||playing||over||$("doctrine")||$("standby"))return;
    const i=state.front.command.order?.focus??-1;
    // Follow the visible capture receipt only. Keep the current selection while
    // the player is already inspecting the map or responding to an alert.
    if(captured&&!preview&&!homeContacts(state)&&!incomingStrike(state)&&!incomingRaid(state)){
      choose(captured.index);
      $("site-name").focus();
    }else choose(selected>=0?selected:i>=0?i:state.you?0:6);
  }
  for(const id of ["ops-open","control-score","scope"])$(id).onclick=toggle;
  const dispatch=$("dispatch"),mapAlert=$("op-incoming");
  function viewStrike(){
    if(!state||over||playing||$("doctrine")||$("standby"))return false;
    const alert=incomingStrike(state);
    const raid=incomingRaid(state);
    if(!alert&&!raid)return false;
    if(dialog.open)dialog.close();
    director(false);
    if(!alert){
      // The four corners of the square project to the tips of a diamond.
      const fit=Math.min(stage.clientWidth/(19*RAID_RADIUS),stage.clientHeight/(11*RAID_RADIUS));
      focus(raid!.site,Math.max(.4,Math.min(1.36,fit)));
      return true;
    }
    // Fit the projected blast diameter and leave room for terrain and the countdown.
    const fit=Math.min(stage.clientWidth/(15*alert.radius),stage.clientHeight/(9*alert.radius));
    focus(alert.salvo,Math.max(.4,Math.min(1.36,fit)));
    return true;
  }
  const enemyButton=$("enemy-camera"),intel=$("op-enemy");
  function viewEnemy(){
    if(!state||over||playing||$("doctrine")||$("standby")||!enemyHQ(state))return false;
    if(dialog.open)dialog.close();
    director(false);
    focus(hq(1-state.you),1.36);
    return true;
  }
  const support=$("support-camera"),groupButton=$("op-group") as HTMLButtonElement;
  function viewGroup(){
    if(!state||over||playing||$("doctrine")||$("standby"))return false;
    const {group}=supportView(state);
    if(!group)return false;
    if(dialog.open)dialog.close();
    director(false);
    const radius=WEAPONS.cluster.radius;
    const fit=Math.min(stage.clientWidth/(15*radius),stage.clientHeight/(9*radius));
    focus(group,Math.max(.4,Math.min(1.36,fit)));
    return true;
  }
  support.onclick=groupButton.onclick=()=>{viewGroup();};
  enemyButton.onclick=intel.onclick=()=>{viewEnemy();};
  dispatch.onclick=()=>{if(!viewStrike())toggle();};
  mapAlert.onclick=()=>{viewStrike();};
  $("close-map").onclick=()=>dialog.close();
  $("director").onclick=()=>director(!watch&&!riding);
  $("home-camera").onclick=()=>{if(state){director(false);focus(hq(state.you),1.36);}};
  stage.addEventListener("pointerdown",e=>{if(e.target instanceof HTMLCanvasElement&&e.target!==mini)director(false);});
  stage.addEventListener("wheel",()=>director(false),{passive:true});
  window.addEventListener("keydown",e=>{
    if(e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLInputElement||e.metaKey||e.ctrlKey||e.altKey||e.repeat)return;
    const key=e.key.toLowerCase();
    if((key==="j"||key==="e"||key==="g")&&!e.shiftKey&&!e.defaultPrevented){
      if(!dialog.open&&document.querySelector?.("dialog[open]"))return;
      if(key==="j"?viewStrike():key==="g"?viewGroup():viewEnemy())e.preventDefault();
      return;
    }
    if(key==="m")toggle();
    if(dialog.open)return;
    if(key==="c")director(!watch);
    if(key==="h")$("home-camera").click();
  });
  function order(msg:Extract<ClientMsg,{type:"front"}>){
    if(msg.action==="strike"){
      if(pendingRaid)return;
      pendingRaid=dialog.open?"map":"field";
    }
    send(msg);
  }
  function action(action:"defend"|"secure"|"strike"|"demolish"|"auto"){
    order({type:"front",action,index:selected>=8?selected-8:selected});
    $("op-result").textContent="Order relayed";
  }
  $("op-action").onclick=()=>action(selected>=8?"demolish":state?.outposts[selected]?.owner===state?.you?"defend":"secure");
  const bomb=$("op-bomb") as HTMLButtonElement;
  bomb.title="Launch and follow the bomber. Pan or zoom to release the camera.";
  bomb.onclick=()=>{
    if(!state||!dialog.open||playing||over||bomb.disabled||bomb.hidden)return;
    action("strike");update();
  };
  const guardSite=$("op-site-rally") as HTMLButtonElement;
  guardSite.onclick=()=>{
    if(!state||!dialog.open||playing||over||guardSite.hidden)return;
    const msg=siteRally(state,selected);
    if(msg){
      send(msg);
      $("op-result").textContent="Rally order sent to "+state.outposts[selected].bonus.label;
    }
  };
  dialog.addEventListener("close",()=>{if(pendingRaid==="map")pendingRaid=null;});
  $("op-auto").onclick=()=>action("auto");
  function rallyHQ(home:boolean){
    if(!state)return;
    send({type:"setRally",...hq(home?state.you:1-state.you),supply:true});
  }
  $("op-guard").onclick=()=>rallyHQ(true);
  $("op-push").onclick=()=>rallyHQ(false);
  const convert=$("op-convert");
  convert.onclick=()=>{
    if(!state||!dialog.open||playing||over||preview)return;
    const action=rallyDuty(state).convert;
    if(action)send(action);
  };
  $("op-cancel").onclick=()=>send({type:"front",action:"cancelRally",index:0});
  $("op-see").onclick=()=>{
    if(!state)return;
    director(false);focus(state.outposts[selected]??bridge(selected-8));dialog.close();
  };
  $("op-flank").onclick=()=>{send(commandFor("Feint east, then flank west with tanks and attack HQ"));};
  $("op-cut").onclick=()=>{send(commandFor("Cut enemy supply lines"));};
  for(const b of $("leadership").querySelectorAll("button"))b.onclick=()=>send({type:"commander",name:b.textContent as Leader});
  function previewText(){
    const s=state,inp=$("order-input") as HTMLTextAreaElement|null;
    const text=previewOrder(inp?.value??"");
    preview=s&&tacticalWords.test(text)?plan(s.outposts,s.units,s.front.bridges,s.you,s.front.command,s.tick,text):null;
  }
  document.addEventListener("input",ev=>{if((ev.target as HTMLElement).id==="order-input"){previewText();update();}});
  function update(){
    const s=state;if(!s)return;
    const f=s.front,p=s.you,cmd=f.command;
    const home=s.bases.find(b=>b.owner===p);
    const hp=home?Math.max(0,Math.ceil(100*home.hp/home.maxHp))+"%":"—";
    const supplied=s.outposts.filter(a=>a.owner===p&&a.linked).length;
    const status="HQ "+hp+"   ·   "+supplied+"/"+s.outposts.length+" linked";
    $("control-score").textContent=status;
    $("conditions").textContent=timeCode(s.tick)+"  "+f.weather.light+(f.weather.rain?" / Rain":"");
    $("conditions").title="Sight "+Math.round(f.weather.vision*100)+"% · Accuracy "+Math.round(f.weather.accuracy*100)+"% · Ground speed "+Math.round(f.weather.speed*100)+"%";
    const contacts=homeContacts(s),homeButton=$("home-camera");
    const homeLabel="Focus your HQ (H)"+(contacts?" · "+contacts.label+" · "+contacts.detail:"");
    homeButton.title=homeLabel;
    homeButton.setAttribute("aria-label",homeLabel);
    homeButton.setAttribute("data-contacts",contacts?String(contacts.count):"");
    const enemy=enemyHQ(s);
    const report=enemy?"Enemy HQ · "+enemy.hp+" / "+enemy.maxHp+" HP · "+enemy.count+
      (enemy.count===1?" friendly unit nearby":" friendly units nearby"):"";
    enemyButton.hidden=intel.hidden=!enemy;
    $("enemy-percent").textContent=enemy?enemy.percent+"%":"";
    $("enemy-health").style.width=enemy?enemy.percent+"%":"";
    enemyButton.title=intel.title=enemy?"Focus (E) · "+report:"";
    enemyButton.setAttribute("aria-label",enemyButton.title);
    intel.textContent=enemy?"View "+report:"";
    const launcher=supportView(s),group=launcher.group;
    const caption=group?"View "+group.count+(group.count===1?" target":" targets")+" in barrage radius":"No visible ground targets";
    const help="Fire support · "+launcher.detail+" · "+caption+" · Right-click or hold to aim";
    $("op-support-status").textContent=launcher.detail;
    groupButton.textContent=caption;
    groupButton.disabled=!group;
    support.hidden=playing||over;
    support.title=help;
    support.setAttribute("aria-label",help);
    support.setAttribute("aria-disabled",String(!group));
    $("support-ready").textContent=launcher.status;
    $("support-view").textContent=group?"View "+group.count:"No targets";
    const op=preview??cmd.order;
    const flag=activeRally(s),rally=flag&&rallyLabel(s,flag);
    const incoming=incomingStrike(s)??incomingRaid(s),showContacts=!!contacts&&!incoming&&!preview;
    const receipt=captured&&!incoming&&!contacts&&!preview&&!playing&&!over?s.outposts[captured.index]:undefined;
    dispatch.classList.toggle("incoming",!!incoming);
    dispatch.classList.toggle("home-contact",showContacts);
    const heading=dispatch.querySelector("b")!,detail=dispatch.querySelector("span")!;
    mapAlert.hidden=!incoming;
    $("op-map-label").hidden=!!incoming;
    if(incoming){
      if("site" in incoming){
        heading.textContent="AIR RAID · "+incoming.site.bonus.label.toUpperCase();
        detail.textContent="Impact in "+incoming.seconds+"s · "+incoming.exposure;
        mapAlert.textContent="View raid · "+incoming.site.bonus.label+" · "+incoming.seconds+"s · "+incoming.exposure;
      }else{
        heading.textContent="INCOMING · "+incoming.label.toUpperCase();
        detail.textContent="Impact in "+incoming.seconds+"s · "+incoming.count+" in zone";
        mapAlert.textContent="View "+incoming.label.toLowerCase()+" · "+incoming.seconds+"s · "+incoming.count+" in zone";
      }
      mapAlert.title=dispatch.title=incoming.title;
      mapAlert.setAttribute("aria-label",incoming.title);
      dispatch.setAttribute("aria-label",incoming.title);
    }else if(receipt){
      heading.textContent=receipt.bonus.label.toUpperCase();
      detail.textContent=receipt.linked?"Taken · Hold or push · M":"Taken · Supply cut · M";
      dispatch.title="Open orders for "+receipt.bonus.label;
      dispatch.setAttribute("aria-label",dispatch.title+" · Captured · "+detail.textContent);
    }else{
      heading.textContent=showContacts?contacts.label.toUpperCase():(preview?"PLAN  /  ":"GEN. ")+cmd.leader.toUpperCase();
      detail.textContent=preview?[...op!.stages,...op!.queue].join(" · "):rally??op?.title??cmd.reports[0]?.text??"Open the map for orders";
      dispatch.title=cmd.reports[0]?.text??"Open Operations";
      dispatch.setAttribute("aria-label","Open Operations · "+heading.textContent+" · "+detail.textContent);
    }
    drawMap(s,mini,false);
    if(!dialog.open)return;
    drawMap(s,atlas,true);
    $("op-contacts").textContent=contacts?contacts.label+" · "+contacts.detail:"";
    $("op-score").textContent=status+"   ·   "+s.resources+" credits";
    const node=s.outposts[selected];
    const action=$("op-action") as HTMLButtonElement;
    bomb.hidden=!node||node.owner===p;
    const guard=siteRally(s,selected);
    guardSite.hidden=!guard;
    const posted=!!guard&&!!flag?.supply&&dist(guard,flag)===0;
    guardSite.setAttribute("aria-pressed",String(posted));
    guardSite.textContent=posted?"Refresh rally · 30s":"Combat rally · 30s";
    const danger=node&&node.owner!==p&&node.ruinedUntil<=s.tick?raidRisk(s,node):undefined;
    const defense=node&&raidDefense(s,node);
    const risk=$("op-risk");
    risk.classList.toggle("covered",!!defense?.covered);
    risk.textContent=danger?"Raid risk · "+danger.warning+". "+danger.advice:
      defense?(defense.active?"Air raid in "+defense.active.seconds+"s · ":"")+defense.label+". "+defense.advice:"";
    if(node){
      const ruined=node.ruinedUntil>s.tick;
      $("site-name").textContent=node.bonus.label+" · "+(ruined?"Ruins":node.owner<0?"Neutral":node.owner===p?"Friendly":"Hostile");
      $("site-info").textContent=(ruined?"Rebuilds in "+Math.ceil((node.ruinedUntil-s.tick)/10)+"s":node.owner<0?"Capture "+Math.floor(100*node.capProgress)+"%":(node.linked?"Supplied":"Isolated")+" · "+Math.ceil(node.hp)+" HP")+" · "+benefit[node.facility]+".";
      const impact=!ruined&&siteImpact(s,selected);
      if(impact)$("site-info").textContent+=" "+impact+".";
      if(receipt===node){
        $("site-info").textContent+=node.linked
          ?" Combat rally guards here for 30s. Push enemy HQ sends combat units ahead. Defend brings engineers too."
          :" Check the supply route to your HQ. Defend brings engineers too.";
      }else if(guard)$("site-info").textContent+=" Defend brings engineers too. Combat rally lets them claim neutral sites.";
      if(!flag&&!preview&&op?.secureSite&&op.focus===selected&&node.owner<0&&!ruined)
        $("site-info").textContent+=" An available engineer will follow this route.";
      action.textContent=node.owner===p?"Defend":"Secure";
      action.disabled=false;
      bomb.textContent=cmd.nextStrike>s.tick?"Rearm "+Math.ceil((cmd.nextStrike-s.tick)/10)+"s":"Air raid "+BOMB_COST;
      bomb.disabled=!!pendingRaid||ruined||node.owner===p||cmd.nextStrike>s.tick||s.resources<BOMB_COST;
    }else{
      const i=selected-8,down=f.bridges[i];
      $("site-name").textContent=flank(i)+" Bridge";
      const ready=controlsBridge(s.outposts,s.units,p,i,s.tick);
      $("site-info").textContent=down?"Reopens in "+Math.ceil(down/10)+"s":
        "Demolish for 45s. "+bridgeImpact(s,i)+"."+
        (ready?"":" Control a linked bridgehead or move active ground troops within 64 cells.");
      action.textContent="Demolish "+DEMO_COST;action.disabled=!!down||!ready||s.resources<DEMO_COST;
    }
    for(const b of $("leadership").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.textContent===cmd.leader));
    $("op-style").textContent=leaders[cmd.leader];
    for(const [id,owner] of [["op-guard",p],["op-push",1-p]] as const){
      $(id).setAttribute("aria-pressed",String(!!flag?.supply&&dist(flag,hq(owner))===0));
    }
    ($("op-cancel") as HTMLButtonElement).disabled=!flag;
    const {source,missing}=pushSupply(s);
    const site=missing[0],link=$("op-link") as HTMLButtonElement;
    const gap=missing.length?missing.length+(missing.length===1?" site needed":" sites needed"):"No open route";
    $("op-supply").textContent=source?"Your push · Supplied at enemy HQ by "+source:
      "Ground supply at enemy HQ · "+gap+" · "+isolationPenalty;
    $("op-supply").classList.toggle("isolated",!source);
    link.hidden=site===undefined;
    link.textContent=site===undefined?"":"View "+s.outposts[site].bonus.label;
    link.onclick=site===undefined?null:()=>{
      choose(site);
      $("site-name").focus();
    };
    const duty=rallyDuty(s);
    convert.hidden=!duty.convert||!!preview||playing||over;
    $("op-rally-hint").textContent=!convert.hidden
      ?(duty.open?duty.sites+" available. Keep this flag and release engineers.":"Keep this flag. Engineers can split off when a site opens.")
      :!flag&&!preview&&duty.open&&op?.manual&&op.focus===-3?"Push enemy HQ lets engineers claim neutral sites first for 30s."
      :!flag&&!preview&&op?.hold&&op.focus===-2?"Engineers are defending HQ. Guard our HQ lets them claim neutral sites for 30s."
      :flag?.supply&&[0,1].some(owner=>dist(flag,hq(owner))===0)?"Select the same HQ to refresh the timer.":"With Combat rally, engineers seek neutral sites first.";
    if(rally&&!preview){
      $("op-phase").textContent=rally;
      $("op-path").textContent=duty.description+(dist(flag,hq(1-p))===0?"":" "+rallySupply(s,flag)+".");
    }else{
      $("op-phase").textContent=op?(preview?"Preview · ":"")+op.title+"  "+(op.phase+1)+"/"+op.route.length:"Awaiting doctrine";
      $("op-path").textContent=op?(op.decoy?"Diversion · ":"")+[...op.stages.slice(op.phase),...op.queue].join(" / "):"";
    }
    $("op-units").textContent=forceSummary(s);
    $("reports").textContent=cmd.reports.slice(0,6).map(r=>timeCode(r.tick)+"  "+r.text).join("\n");
  }
  function receive(s:StateMsg){
    trackCapture(s);
    state=s;stamp=performance.now();
    if(s.seed!==seed)buildMap(s);
    const own=s.front.flights.find(f=>!f.shell&&f.owner===s.you);
    if(pendingRaid&&own){
      // Wait for the simulation to accept the order. A refused strike leaves
      // the map open so the player can see the reason and pick another site.
      if(pendingRaid==="map")dialog.close();
      pendingRaid=null;
      riding=own;
      $("director").setAttribute("aria-pressed","true");
      $("director").textContent="Following";
    }
    if(own&&riding?.start===own.start)riding=own;
    if(s.tick>lastRecorded){
      recordImpact(s,marks,lastRecorded);
      // Archive fog-filtered frames only. Thin older samples in very long matches.
      frames.push(s);
      if(frames.length>2000)frames.splice(0,1500,...frames.slice(0,1500).filter((_,i)=>i%2===0));
      for(const r of s.front.command.reports.slice().reverse()){
        if(r.tick>lastRecorded&&r.weight>=3)highlights.push(r);
      }
      if(s.deaths.length>=2&&s.tick-(highlights.at(-1)?.tick??-60)>50){
        const d=s.deaths[0];highlights.push({x:d.x,y:d.y,text:"Engagement",weight:3,tick:s.tick});
      }
      if(highlights.length>400)highlights.splice(0,highlights.length-400);
      lastRecorded=s.tick;
    }else if(s.tick===lastRecorded) frames[frames.length-1]=s;
    previewText();update();
  }
  function seek(to:number,jump=true){
    position=Math.min(frames[frames.length-1].tick,Math.max(frames[0].tick,to));
    if(jump){
      frameIndex=0;
      lastSwap=-100;
    }
    while(frameIndex<frames.length-1&&frames[frameIndex+1].tick<=position)frameIndex++;
    const s=frames[frameIndex];
    if(jump||s!==state){state=s;stamp=performance.now();replayFrame(s,jump);update();}
    timeline.value=String(position);
    $("reel-time").textContent=timeCode(position);
    if(position>=frames[frames.length-1].tick){paused=true;$("pause-reel").textContent="Restart";}
  }
  function replay(on:boolean){
    playing=on;paused=false;
    $("endscreen").style.display=on?"none":"";
    for(const id of ["controls","right","left","ops-open","dispatch","scope-wrap","control-score"])$(id).inert=on;
    document.body.classList.toggle("in-replay",on);
    playback.hidden=!on;
    timeline.max=String(frames[frames.length-1].tick);
    $("pause-reel").textContent="Pause";
    director(on);
    seek(on?0:Infinity);
    if(on)focus(hq(frames[0].you),1);
  }
  timeline.oninput=()=>{seek(Number(timeline.value));if(paused)$("pause-reel").textContent="Play";};
  $("pause-reel").onclick=()=>{
    if(position>=+timeline.max){seek(0);paused=false;}else paused=!paused;
    $("pause-reel").textContent=paused?"Play":"Pause";
  };
  $("reel-rate").onclick=()=>{speed=speed>=4?1:speed*2;$("reel-rate").textContent=speed+"×";};
  $("reel-next").onclick=()=>{
    const e=highlights.find(r=>r.tick>position+35)??highlights[0];if(!e)return;
    seek(e.tick-26);target=e;lastSwap=position;focus(e,1.22);
  };
  $("exit-reel").onclick=()=>replay(false);
  function results(){
    over=true;
    if(dialog.open)dialog.close();
    director(false);
    $("decision")?.remove();
    const el=$("endscreen");
    const s=state!;
    const text=document.createElement("div");text.className="result-stats";
    text.textContent=timeCode(s.tick)+"   ·   "+s.front.command.kills+" kills   ·   "+s.front.command.lost+" units lost";
    el.querySelector(".end2")!.after(text);
    const review=document.createElement("button");
    review.textContent="Watch replay";review.onclick=()=>replay(true);
    el.querySelector(".endbtns")!.prepend(review);
    const shots=document.createElement("div");shots.className="key-moments";
    const events=highlights.slice().sort((a,b)=>b.weight-a.weight||b.tick-a.tick);
    const picks:Report[]=[];
    for(const e of events)if(picks.length<3&&!picks.some(a=>Math.abs(a.tick-e.tick)<40))picks.push(e);
    for(const e of picks.sort((a,b)=>a.tick-b.tick)){
      const b=document.createElement("button");b.textContent=timeCode(e.tick)+"   "+e.text;
      b.onclick=()=>{replay(true);seek(e.tick-26);target=e;lastSwap=position;focus(e,1.3);};
      shots.appendChild(b);
    }
    el.appendChild(shots);
    $("reel-next").hidden=!highlights.length;
  }
  let aim:Aim|undefined;
  function frame(ms:number,tactical:boolean){
    const dt=Math.max(0,Math.min(80,ms-lastFrame));lastFrame=ms;
    if(playing&&!paused)seek(position+dt*speed/100);
    if(!state)return;
    const subtick=playing?position-state.tick:Math.min(over?36:1.99,Math.max(0,(ms-stamp)/100));
    const tick=state.tick+subtick;
    if(riding&&tick>riding.end+21)director(watch);
    if((riding||watch)&&(!playing||!paused)){
      const s=state;
      const raid=riding??s.front.flights.find(f=>!f.shell);
      if(raid){
        const shot=raidCamera(raid,tick,({x,y})=>[(x-y)*4.5,(x+y)*2.25-elevationAt(x,y,s.seed,s.gridW,s.gridH)],
          stage.clientWidth,stage.clientHeight);
        const gain=1-Math.exp(-dt/125),old=camera();
        move({x:old.x+(shot.x-old.x)*gain,y:old.y+(shot.y-old.y)*gain,zoom:old.zoom+(shot.zoom-old.zoom)*gain});
        target=raid;lastSwap=tick;
      }else{
        follow(s);
        if(target)focus(target,framing+.055*Math.min(1,Math.max(0,tick-lastSwap)/39),1-Math.exp(-dt/415));
      }
    }
    const c=camera();
    fx(ms,state,c.x,c.y,c.zoom,marks,tactical,subtick,aim);
  }
  return {
    frame,receive,results,choose,order,
    aim:(at?:Aim)=>{aim=at;},
    manual:()=>director(false),
    raidPending:()=>!!pendingRaid,
    notice:(text:string)=>{pendingRaid=null;if(dialog.open)$("op-result").textContent=text;}
  };
}
