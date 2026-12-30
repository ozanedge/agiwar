import "./dock.css";
import type {StateMsg} from "../../../shared/types";

export function commandDock(renderBudget:()=>void) {
  const el=(id:string)=>document.getElementById(id)!;
  const app=el("app"), dock=el("dock"), body=document.body;
  const tabs=[...document.querySelectorAll<HTMLButtonElement>("[data-opens]")];
  dock.prepend(el("dispatch"));
  const wide=window.matchMedia("(min-width: 900px) and (min-height: 520px)");
  let active="",hideTimer=0;
  function panel(id=""){
    // Large screens reserve space for all three panels. Dismissal events
    // (map clicks, operations, decisions) only close compact drawers.
    active=wide.matches?"":id;
    const pinned=wide.matches&&!body.classList.contains("cinema");
    for(const tab of tabs){
      const key=tab.dataset.opens!;
      const open=pinned||active===key;
      tab.setAttribute("aria-expanded",String(open));
      el(key).hidden=!open;
      el(key).setAttribute("aria-label",tab.textContent!.trim());
    }
    if(id==="controls")el("order-input")?.focus();
    else if(pinned&&id)el(id).focus({preventScroll:true});
    if(id==="left")renderBudget();
  }
  function layout(){
    app.dataset.layout=wide.matches?"panels":"compact";
    panel();
  }
  wide.addEventListener("change",layout);
  layout();
  for(const tab of tabs){
    tab.setAttribute("aria-controls",tab.dataset.opens!);
    tab.onclick=()=>panel(active===tab.dataset.opens?"":tab.dataset.opens);
  }
  el("credits").onclick=()=>panel(active==="left"?"":"left");
  el("stage").addEventListener("pointerdown",()=>{if(active)panel();});
  el("dispatch").addEventListener("click",()=>panel());
  el("ops-open").addEventListener("click",()=>panel());

  const restore=el("restore-hud");
  function reveal(){
    restore.classList.add("lit");
    clearTimeout(hideTimer);
    hideTimer=window.setTimeout(()=>restore.classList.remove("lit"),1900);
  }
  function cinema(on:boolean){
    body.classList.toggle("cinema",on);
    panel();
    restore.hidden=!on;
    if(on)reveal();
  }
  el("cinema").onclick=()=>cinema(true);
  restore.onclick=()=>cinema(false);
  app.addEventListener("pointermove",()=>{if(body.classList.contains("cinema"))reveal();});
  function blocked(){
    return !!document.querySelector("#doctrine,#standby,#matchmaking,#operations[open],#endscreen.show")
      && !body.classList.contains("in-replay");
  }
  window.addEventListener("keydown",e=>{
    if(e.repeat||e.metaKey||e.ctrlKey||e.altKey||document.querySelector("dialog[open]"))return;
    if(e.key==="Escape"){
      if(body.classList.contains("cinema"))cinema(false);
      else if(wide.matches&&e.target===el("order-input"))el("order-input").blur();
      else if(active){
        const tab=tabs.find(b=>b.dataset.opens===active);
        panel();tab?.focus();
      }
      return;
    }
    if(blocked()||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLInputElement)return;
    const key=e.key.toLowerCase();
    if(key==="f"){e.preventDefault();el("low-flash").click();return;}
    if(key==="i"){cinema(!body.classList.contains("cinema"));return;}
    if(body.classList.contains("in-replay")||body.classList.contains("cinema"))return;
    if(key==="m")panel();
    const tab=tabs.find(b=>b.accessKey===key);
    if(tab){e.preventDefault();tab.click();}
  });
  const credits=el("balance");
  return {
    update(s:StateMsg){
      credits.textContent=String(s.resources);
      el("credits").title="Income +"+s.incomePerSec+"/s · Budget (B)";
      app.dataset.leader=s.front.command.leader;
    },
    dismiss(){panel();},
    finish(){cinema(false);},
  };
}
