import {armyFor,unitCost} from "../../../shared/doctrine";
import {pushIntent,splitHint} from "./noRetreat";
import {CAP,commandFor} from "../../../shared/front";
import {stubMix} from "../../../shared/spec";
import type {Camp,ClientMsg,StateMsg} from "../../../shared/types";
import {targetClass,roleName,trainableFor,UNIT_STATS,type Faction,type UnitType} from "../../../shared/units";
import "./attackTraining.css";

type Mix=Camp["production"]["mix"];
type TrainingView=Pick<StateMsg,"faction"|"armyDoctrine"|"units"|"you"|"incomePerSec"|"bonuses"|"outposts"|"front"|"queuedInvest">;
type Snapshot={state:TrainingView,attack:Camp["production"]};
type Change=Extract<ClientMsg,{type:"setMix"}>;

export function orderLabel(text:string,faction:Faction){
  const intent=pushIntent(text);
  if(intent==="split")return {label:"Split order",title:splitHint};
  if(intent)return {label:"Choose camp",title:"Review the risks and choose who fights without retreating"};
  if("maneuver" in commandFor(text))return {label:"Move forces",title:"Keep current training and budget"};
  // The local staff interprets the final line in its order history.
  const latest=text.trim().split("\n").map(s=>s.replace(/^[•\-\s]+/,"").trim()).filter(Boolean).at(-1);
  if(latest&&Object.keys(stubMix(latest,faction)).length)return {
    label:"Train in all camps",title:"Replaces training for Attack, Intel, Defense and Builder. Use Attack training in Budget for just one camp."
  };
  return {label:"Relay order",title:"Send this order to the entire staff"};
}

// Change only the player's Attack mix. Additions first keep production open if
// the network delivers the changes across two simulation steps.
export function attackChanges(faction:Faction,from:Mix,to:Mix):Change[]{
  const roster=trainableFor(faction);
  const keys=Object.keys(to) as UnitType[];
  if(!keys.some(u=>(to[u]??0)>0))return [];
  for(const unit of keys){
    const weight=to[unit];
    if(!roster.includes(unit)||weight===undefined||!Number.isInteger(weight)||weight<0||weight>100)return [];
  }
  return roster.filter(u=>(from[u]??0)!==(to[u]??0))
    .map<Change>(unit=>({type:"setMix",camp:"aggressive",unit,weight:to[unit]??0}))
    .sort((a,b)=>b.weight-a.weight);
}

// Only the player's current fog-filtered view. Do not infer hidden units
// from past sightings, HQ positions or public territory ownership.
export function trainingContacts(s:Pick<StateMsg,"units"|"you">){
  const counts={infantry:0,armor:0,air:0,rocketTeams:0,mobile:0,retreating:0};
  for(const u of s.units){
    if(u.hp<=0)continue;
    if(u.owner===s.you){
      if(!UNIT_STATS[u.unit].stationary)counts.mobile++;
      if(u.retreating)counts.retreating++;
    }else if(u.owner===1-s.you){
      counts[targetClass(u.unit)]++;
      if(u.unit==="rocket"||u.unit==="nod_rocket")counts.rocketTeams++;
    }
  }
  return counts;
}

// Express a selected pair in percentage points. Leave other allocations
// alone, rounding fractional shares only when tuning a non-percent mix.
export function splitPair(mix:Mix,left:UnitType,right:UnitType){
  const active=(Object.keys(mix) as UnitType[]).filter(u=>(mix[u]??0)>0);
  if(left===right||!active.includes(left)||!active.includes(right))return;
  const total=active.reduce((sum,u)=>sum+mix[u]!,0);
  const fixed:Mix={};
  let available=100;
  for(const u of active)if(u!==left&&u!==right){
    const share=Math.max(1,Math.round(mix[u]!*100/total));
    fixed[u]=share;
    available-=share;
  }
  if(available<2)return;
  const initial=Math.max(1,Math.min(available-1,Math.round(mix[right]!*100/total)));
  return {available,initial,adjust:(value:number):Mix=>{
    if(!Number.isInteger(value)||value<1||value>=available||value===initial)return mix;
    return {...fixed,[left]:available-value,[right]:value};
  }};
}

// Show the steady training cycle, not the ETA of a unit. Training is
// staggered by unit type and a missed funding window does not queue a spawn.
export function trainingRate(s:TrainingView){
  const factories=s.outposts.filter(a=>a.owner===s.you&&a.linked&&a.facility==="Factory").length;
  // Income upgrades fund more purchases. Only linked factories speed the
  // production schedule. Remove the bonus included in the displayed income.
  return s.incomePerSec/s.bonuses.income*(1+0.2*factories);
}

export function cycleSeconds(rate:number,cost:number,budget:number,share:number){
  if(!(rate>0&&budget>0&&share>0))return null;
  return Math.max(1,Math.round(cost/(rate/10*(budget/100*share))))/10;
}

function paceText(seconds:number){
  const n=Math.max(1,Math.round(seconds));
  return n<120?n+"s":Math.floor(n/60)+"m"+(n%60?" "+n%60+"s":"");
}

export function attackTraining(button:HTMLButtonElement,read:()=>Snapshot|undefined,send:(cmd:Change)=>void){
  const dialog=document.createElement("dialog");
  dialog.id="attack-training";
  dialog.setAttribute("aria-labelledby","training-heading");
  dialog.innerHTML=`
    <h2 id="training-heading">Attack training</h2>
    <p class="training-budget"></p>
    <section class="training-intel" aria-label="Battlefield">
      <strong>Enemy in sight</strong>
      <div class="training-contacts">
        <div><b class="training-infantry"></b>Infantry<small class="training-teams"></small></div>
        <div><b class="training-armor"></b>Armor &amp; defenses</div>
        <div><b class="training-air"></b>Aircraft</div>
      </div>
      <div class="training-force"></div>
    </section>
    <p>Adding or removing a unit splits spending evenly. Adjust a pair below. Battle continues.</p>
    <div class="training-options"></div>
    <section class="training-tune" aria-label="Adjust spending">
      <select class="training-pair" aria-label="Units to adjust"></select>
      <div class="training-labels"><span class="training-left"></span><span class="training-right"></span></div>
      <input type="range" min="1" step="1" class="training-slider">
    </section>
    <p class="training-status" role="status"></p>
    <footer><button class="training-reset">Army default</button><button class="training-cancel">Cancel</button><button class="training-apply">Apply to Attack</button></footer>`;
  dialog.onkeydown=e=>e.stopPropagation();
  document.body.appendChild(dialog);
  const get=<T extends HTMLElement=HTMLElement>(name:string)=>dialog.querySelector<T>(".training-"+name)!;
  let updatePace:(state:TrainingView)=>void=()=>{};
  function update(state:TrainingView){
    if(!dialog.open)return;
    updatePace(state);
    const {infantry,armor,air,rocketTeams,mobile,retreating}=trainingContacts(state);
    const teams=rocketTeams+" rocket "+(rocketTeams===1?"team":"teams");
    function show(key:string,value:string|number){
      const node=get(key);
      if(node.textContent!==String(value))node.textContent=String(value);
    }
    show("infantry",infantry);
    show("armor",armor);
    show("air",air);
    show("teams",teams);
    show("force","Your mobile units · "+mobile+" total · "+retreating+" retreating");
  }
  const apply=get<HTMLButtonElement>("apply");
  const reset=get<HTMLButtonElement>("reset");
  get("cancel").onclick=()=>dialog.close();
  button.onclick=()=>{
    const snapshot=read();
    if(!snapshot||dialog.open)return;
    const {attack,state:{faction,armyDoctrine}}=snapshot;
    const roster=trainableFor(faction);
    const army=armyFor(armyDoctrine);
    const budget=attack.budgetPct;
    let rate=trainingRate(snapshot.state);
    let stale=false;
    const before={...attack.mix};
    let mix=before;
    const options=get("options");
    options.replaceChildren();
    get("budget").textContent="Attack budget · "+attack.budgetPct+"% of income";
    const rows=roster.map(unit=>{
      const row=document.createElement("button");
      row.innerHTML='<span><strong></strong><small></small></span><b></b>';
      row.querySelector("strong")!.textContent=UNIT_STATS[unit].label;
      row.querySelector("small")!.textContent=roleName(unit)+" · "+unitCost(unit,armyDoctrine)+" credits";
      row.onclick=()=>{
        const active=roster.filter(u=>u===unit ? !mix[u] : !!mix[u]);
        mix=Object.fromEntries(active.map(u=>[u,100]));
        setPairs();
      };
      options.appendChild(row);
      return row;
    });
    const select=get<HTMLSelectElement>("pair"),slider=get<HTMLInputElement>("slider");
    function setPairs(){
      refresh();
      const active=roster.filter(u=>mix[u]);
      const pairs:[UnitType,UnitType][]=[];
      select.replaceChildren();
      for(const [i,left] of active.entries())for(const right of active.slice(i+1)){
        const option=document.createElement("option");
        option.textContent=UNIT_STATS[left].label+" / "+UNIT_STATS[right].label;
        option.value=String(pairs.length);
        select.appendChild(option);
        pairs.push([left,right]);
      }
      const tune=get("tune");
      tune.hidden=!pairs.length;
      select.hidden=pairs.length<=1;
      if(!pairs.length){select.onchange=null;slider.oninput=null;return;}
      // Start with rockets and the basic infantry if both are in training.
      select.value=String(Math.max(0,pairs.findIndex(([l,r])=>l===roster[0]&&r===roster[4])));
      function choose(){
        const [left,right]=pairs[Number(select.value)];
        const split=splitPair(mix,left,right);
        if(!split){slider.disabled=true;slider.oninput=null;return;}
        slider.disabled=false;
        slider.max=String(split.available-1);
        slider.value=String(split.initial);
        const a=UNIT_STATS[left].label,b=UNIT_STATS[right].label;
        slider.setAttribute("aria-label","Adjust spending between "+a+" and "+b);
        function labels(){
          const total=roster.reduce((sum,u)=>sum+(mix[u]??0),0);
          const l=a+" "+Math.round(100*mix[left]!/total)+"%";
          const r=b+" "+Math.round(100*mix[right]!/total)+"%";
          get("left").textContent=l;
          get("right").textContent=r;
          slider.setAttribute("aria-valuetext",l+", "+r);
        }
        slider.oninput=()=>{mix=split.adjust(slider.valueAsNumber);labels();refresh();};
        labels();
      }
      select.onchange=choose;
      choose();
    }
    function blocked(state:TrainingView){
      if(!budget)return "Attack has no funding.";
      if(state.front.strength>=CAP)return "Army full. Training needs a free slot.";
      if(state.queuedInvest)return "Saving for research. Training is paused.";
      return "";
    }
    let pause=blocked(snapshot.state);
    updatePace=state=>{
      if(stale)return;
      const next=trainingRate(state),message=blocked(state);
      if(next===rate&&message===pause)return;
      rate=next;
      pause=message;
      refresh();
    };
    function refresh(){
      const total=roster.reduce((sum,u)=>sum+(mix[u]??0),0);
      rows.forEach((row,i)=>{
        const weight=mix[roster[i]]??0;
        row.setAttribute("aria-pressed",String(weight>0));
        const cycle=weight&&cycleSeconds(rate,unitCost(roster[i],armyDoctrine),budget,weight/total);
        const pace=cycle?"\n~1 per "+paceText(cycle):"";
        row.querySelector("b")!.textContent=weight?"✓ "+Math.round(weight/total*100)+"%"+pace:"Add";
      });
      apply.disabled=stale||!attackChanges(faction,before,mix).length;
      if(stale)return;
      get("status").textContent=!total?"Select at least one unit.":
        pause||"Estimated pace needs credits and space. Staff can change training.";
    }
    reset.disabled=!army||army.roster!==faction;
    reset.onclick=()=>{if(army){mix=army.attackMix;setPairs();}};
    apply.onclick=()=>{
      const live=read();
      if(!live||live.state.armyDoctrine!==armyDoctrine||live.state.faction!==faction||
        live.attack.budgetPct!==budget||roster.some(u=>(live.attack.mix[u]??0)!==(before[u]??0))){
        stale=true;
        apply.disabled=true;
        get("status").textContent="Orders changed. Reopen Attack training to see the latest mix.";
        return;
      }
      const changes=attackChanges(faction,before,mix);
      if(!changes.length)return;
      changes.forEach(cmd=>send(cmd));
      dialog.close();
    };
    setPairs();
    dialog.showModal();
    update(snapshot.state);
  };
  return {close(){if(dialog.open)dialog.close();},update};
}
