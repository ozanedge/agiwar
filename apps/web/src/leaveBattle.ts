import "./leaveBattle.css";

// Stay in the match until the simulation has acknowledged a concession.
// Navigating earlier could leave the other player with a disconnect instead of a win.
export function leaveBattle(solo:boolean, surrender:()=>void, home:()=>void) {
  const button=document.getElementById("leave-battle")!;
  const dialog=document.createElement("dialog");
  dialog.id="leave-dialog";
  dialog.setAttribute("aria-labelledby","leave-title");
  dialog.setAttribute("aria-describedby","leave-detail");
  dialog.innerHTML=`
    <h2 id="leave-title">Leave battle?</h2>
    <p id="leave-detail"></p>
    <div class="leave-options">
      <button id="leave-results"><strong>Surrender</strong><span>End the battle and view results</span></button>
      <button id="leave-home"><strong>Quit to menu</strong><span></span></button>
    </div>
    <button id="leave-back" autofocus>Keep playing</button>
    <p id="leave-status" role="status" hidden>Sending surrender…</p>
  `;
  document.body.append(dialog);
  const back=dialog.querySelector<HTMLButtonElement>("#leave-back")!;
  const results=dialog.querySelector<HTMLButtonElement>("#leave-results")!;
  const quit=dialog.querySelector<HTMLButtonElement>("#leave-home")!;
  const status=dialog.querySelector<HTMLElement>("#leave-status")!;
  dialog.querySelector("#leave-detail")!.textContent=solo
    ? "Leaving ends this solo battle and clears its save. The battle continues while you decide."
    : "Either choice gives your opponent the win. The battle continues while you decide.";
  quit.querySelector("span")!.textContent=solo ? "Discard this battle and return home" : "Surrender and return home";
  let pending=false, quitAfter=false, finished=false;
  function open() {
    if(finished||dialog.open)return;
    dialog.showModal();
    back.focus();
  }
  function concede(quitNow:boolean) {
    if(pending||finished)return;
    pending=true;
    quitAfter=quitNow;
    back.disabled=results.disabled=quit.disabled=true;
    status.hidden=false;
    surrender();
  }
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.oncancel=e=>{ if(pending)e.preventDefault(); };
  back.onclick=()=>dialog.close();
  results.onclick=()=>concede(false);
  quit.onclick=()=>concede(true);
  button.onclick=open;
  function finish() {
    finished=true;
    if(dialog.open)dialog.close();
    button.hidden=true;
    if(quitAfter)home();
    return quitAfter;
  }
  return {open, finish, get finished(){return finished;}};
}
