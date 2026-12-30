import "./dock.css";
import type {StateMsg} from "../../../shared/types";

export function commandDock(renderBudget:()=>void) {
  const el=(id:string)=>document.getElementById(id)!;
  const app=el("app"), dock=el("dock"), body=document.body;
  const tabs=[...document.querySelectorAll<HTMLButtonElement>("[data-opens]")];
  dock.prepend(el("dispatch"));
  let active="",hideTimer=0;
  function panel(id=""){
    active=id;
    for(const tab of tabs){
      const key=tab.dataset.opens!;
      const open=id===key;
      tab.setAttribute("aria-expanded",String(open));
      el(key).hidden=!open;
      el(key).setAttribute("aria-label",tab.textContent!.trim());
    }
    if(id==="controls")el("order-input")?.focus();
    if(id==="left")renderBudget();
  }
  panel();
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
    panel();
    body.classList.toggle("cinema",on);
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
      else if(active){
        const tab=tabs.find(b=>b.dataset.opens===active);
        panel();tab?.focus();
      }
      return;
    }
    if(blocked()||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLInputElement)return;
    const key=e.key.toLowerCase();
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
      el("credits").title="Income +"+s.incomePerSec+"/s · Open budget";
      app.dataset.leader=s.front.command.leader;
    },
    dismiss(){panel();},
    finish(){cinema(false);},
  };
}
