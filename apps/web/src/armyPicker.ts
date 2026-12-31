import "./armyPicker.css";
import { ARMIES, DEFAULT_ARMY, type Army } from "../../../shared/doctrine";
import { illustrateArmy, insignia } from "./armyArt";

export function showArmyPicker(select:(army:Army)=>void, leave:()=>void) {
  const el=document.createElement("section");
  el.id="doctrine";
  el.setAttribute("role","dialog");
  el.setAttribute("aria-modal","true");
  el.setAttribute("aria-labelledby","army-title");
  el.innerHTML=`
    <div class="army-panel">
      <header>
        <div><h2 id="army-title">Choose your army</h2>
          <p>Pick one to deploy. Destroy the enemy HQ to win.</p></div>
        <div class="army-countdown">
          <span>Auto-pick<strong>${DEFAULT_ARMY.name}</strong></span>
          <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19"/>
            <circle class="army-ring" cx="22" cy="22" r="19" pathLength="100"/></svg>
          <b>15</b>
        </div>
        <button class="army-exit" title="Surrender or quit" aria-label="Surrender or quit" aria-haspopup="dialog">×</button>
      </header>
      <div class="army-grid"></div>
    </div>`;
  const grid=el.querySelector<HTMLElement>(".army-grid")!;
  const number=el.querySelector("b")!;
  const ring=el.querySelector<SVGCircleElement>(".army-ring")!;
  let locked=false;
  function close(){
    locked=true;
    window.clearInterval(timer);
    el.remove();
  }
  function choose(army:Army){
    if(locked)return;
    close();
    select(army);
  }
  const cards=ARMIES.map(army=>{
    const button=document.createElement("button");
    button.className="army-card";
    button.dataset.army=army.id;
    button.style.setProperty("--army",army.color);
    button.innerHTML=`
      <canvas width="520" height="324" aria-hidden="true"></canvas>
      <span class="army-body">
        <span class="army-class"><svg viewBox="0 0 32 22" aria-hidden="true"><path fill-rule="evenodd" d="${insignia[army.id]}"/></svg>${army.specialty}</span>
        <strong>${army.name}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6"/></svg></strong>
        <span class="army-perk">${army.perk}</span>
        <span class="army-forges"><svg viewBox="0 0 18 20" aria-hidden="true"><path d="M9 1 17 8 9 19 1 8zM1 8h16M9 1 6 8l3 11 3-11z"/></svg>Forges ${army.forges}</span>
      </span>`;
    button.onclick=()=>choose(army);
    grid.append(button);
    illustrateArmy(button.querySelector("canvas")!,army).catch(error=>console.warn("Army illustration unavailable",error));
    return button;
  });
  // The selection clock also runs when the game is waiting for the other seat.
  const duration=15000, end=performance.now()+duration;
  const timer=window.setInterval(()=>{
    const left=Math.max(0,end-performance.now());
    number.textContent=String(Math.ceil(left/1000));
    ring.style.strokeDashoffset=String(100-left*100/duration);
    if(!left)choose(DEFAULT_ARMY);
  },100);
  const exit=el.querySelector<HTMLButtonElement>(".army-exit")!;
  exit.onclick=leave;
  const controls=[...cards,exit];
  el.onkeydown=e=>{
    if(e.key!=="Tab") return;
    const i=controls.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    controls[i<0 ? 0 : (i+controls.length+(e.shiftKey?-1:1))%controls.length].focus();
  };
  document.body.append(el);
  cards.find(b=>b.dataset.army===DEFAULT_ARMY.id)?.focus({preventScroll:true});
  return close;
}
