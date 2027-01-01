import {armyFor,unitCost} from "../../../shared/doctrine";
import {pushIntent,splitHint} from "./noRetreat";
import {commandFor} from "../../../shared/front";
import {stubMix} from "../../../shared/spec";
import type {Camp,ClientMsg,StateMsg} from "../../../shared/types";
import {roleName,trainableFor,UNIT_STATS,type Faction,type UnitType} from "../../../shared/units";
import "./attackTraining.css";

type Mix=Camp["production"]["mix"];
type Snapshot={state:Pick<StateMsg,"faction"|"armyDoctrine">,attack:Camp["production"]};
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

export function attackTraining(button:HTMLButtonElement,read:()=>Snapshot|undefined,send:(cmd:Change)=>void){
  const dialog=document.createElement("dialog");
  dialog.id="attack-training";
  dialog.setAttribute("aria-labelledby","training-heading");
  dialog.innerHTML=`
    <h2 id="training-heading">Attack training</h2>
    <p class="training-budget"></p>
    <p>Choose one or more units to split spending evenly. Intel, Defense and Builder keep their orders.</p>
    <div class="training-options"></div>
    <p class="training-status" role="status"></p>
    <footer><button class="training-reset">Army default</button><button class="training-cancel">Cancel</button><button class="training-apply">Apply to Attack</button></footer>`;
  dialog.onkeydown=e=>e.stopPropagation();
  document.body.appendChild(dialog);
  const get=<T extends HTMLElement=HTMLElement>(name:string)=>dialog.querySelector<T>(".training-"+name)!;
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
        refresh();
      };
      options.appendChild(row);
      return row;
    });
    function refresh(){
      const total=roster.reduce((sum,u)=>sum+(mix[u]??0),0);
      rows.forEach((row,i)=>{
        const weight=mix[roster[i]]??0;
        row.setAttribute("aria-pressed",String(weight>0));
        row.querySelector("b")!.textContent=weight?"✓ "+Math.round(weight/total*100)+"%":"Add";
      });
      apply.disabled=!attackChanges(faction,before,mix).length;
      get("status").textContent=total?"Battle continues. Staff orders can change training later.":"Select at least one unit.";
    }
    reset.disabled=!army||army.roster!==faction;
    reset.onclick=()=>{if(army){mix=army.attackMix;refresh();}};
    apply.onclick=()=>{
      const live=read();
      if(!live||live.state.armyDoctrine!==armyDoctrine||live.state.faction!==faction||
        live.attack.budgetPct!==budget||roster.some(u=>(live.attack.mix[u]??0)!==(before[u]??0))){
        apply.disabled=true;
        get("status").textContent="Orders changed. Reopen Attack training to see the latest mix.";
        return;
      }
      const changes=attackChanges(faction,before,mix);
      if(!changes.length)return;
      changes.forEach(cmd=>send(cmd));
      dialog.close();
    };
    refresh();
    dialog.showModal();
  };
  return ()=>{if(dialog.open)dialog.close();};
}
