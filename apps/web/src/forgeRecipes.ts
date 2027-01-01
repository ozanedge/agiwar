import { forgePlan, waveName } from "../../../shared/armory";
import { armyFor } from "../../../shared/doctrine";
import type { StateMsg } from "../../../shared/types";
import { ALL_ULTIMATES, ARTIFACTS, ultimateFor, type Ultimate } from "../../../shared/ultimates";
import { effectiveness, roleName, type TargetClass } from "../../../shared/units";
import { forgeStock } from "./forgeStock";
import "./forgeRecipes.css";

type Hand = Pick<StateMsg, "artifacts" | "armyDoctrine" | "faction">;
type Filter = TargetClass | "all";

// The bench reserves cards locally. Inventory still includes the selected card.
export function forgeRecipes(hand: Hand, pinned: number | null = null, target: Filter = "all") {
  return ALL_ULTIMATES.flatMap(ult => {
    const [a,b] = ult.pair;
    if (pinned !== null && pinned !== a && pinned !== b) return [];
    const plan = forgePlan(ult.id, hand.armyDoctrine, hand.faction);
    if (!plan || (target !== "all" && effectiveness(plan.unit, target) <= 1)) return [];
    const ready = !!forgeStock(hand.artifacts,a,b);
    const missing = ready ? [] : [...new Set(ult.pair)].flatMap(i => {
      const count = (a === b ? 2 : 1) - (hand.artifacts[i] ?? 0);
      return count > 0 ? [count+" "+ARTIFACTS[i].name] : [];
    });
    return [{ ult, ready, missing, wave:waveName(plan), role:roleName(plan.unit) }];
  }).sort((a,b) => Number(b.ready) - Number(a.ready));
}

// Warn only when this choice removes the last possible counter in hand.
// A wave already forged (or on this bench) continues to cover its targets.
export function lostCounters(hand: Hand & Pick<StateMsg,"ultimates">, a:number, b:number) {
  const stock = forgeStock(hand.artifacts,a,b);
  if (!stock) return [];
  const active = new Set((hand.ultimates ?? []).map(u=>u.id));
  active.add(ultimateFor(a,b).id);
  const options = ALL_ULTIMATES.flatMap(ult=>{
    const plan = forgePlan(ult.id,hand.armyDoctrine,hand.faction);
    if (!plan) return [];
    const [x,y] = ult.pair;
    return [{
      unit:plan.unit,
      before:!!forgeStock(hand.artifacts,x,y),
      after:active.has(ult.id) || !!forgeStock(stock.free,x,y),
    }];
  });
  return (["armor","infantry","air"] as const).filter(target=>{
    const counters = options.filter(o=>effectiveness(o.unit,target)>1);
    return counters.some(o=>o.before) && !counters.some(o=>o.after);
  });
}

export function recipeBrowser(read: () => Hand | null, icon: (u:Ultimate) => string,
                              preview: (a:number,b:number) => void) {
  const dialog = document.createElement("dialog");
  dialog.id = "forge-recipes";
  dialog.setAttribute("aria-labelledby", "recipes-heading");
  dialog.innerHTML = `
    <header><h2 id="recipes-heading"></h2><button type="button" class="recipes-close">Close</button></header>
    <p>Filter by enemy type, then preview a pair. Battle continues.</p>
    <div class="recipes-filters" role="group" aria-label="Effective against"></div>
    <p class="recipes-status" role="status"></p>
    <div class="recipes-list"></div>`;
  dialog.onkeydown = e => e.stopPropagation();
  document.body.appendChild(dialog);
  const list = dialog.querySelector<HTMLElement>(".recipes-list")!;
  const filters = dialog.querySelector<HTMLElement>(".recipes-filters")!;
  const close = () => { if (dialog.open) dialog.close(); };
  dialog.querySelector<HTMLButtonElement>(".recipes-close")!.onclick = close;
  let target: Filter = "all", pinned: number | null = null;
  const tabs = (["all","infantry","armor","air"] as const).map(key => {
    const button = document.createElement("button");
    button.textContent = {all:"All",infantry:"Infantry",armor:"Armor & bases",air:"Air"}[key];
    button.onclick = () => {
      target = key;
      render();
      list.scrollTop = 0;
    };
    filters.appendChild(button);
    return {key,button};
  });

  function render() {
    const hand = read();
    if (!hand) return close();
    const army = armyFor(hand.armyDoctrine);
    dialog.querySelector("h2")!.textContent = army ? army.name + " recipes" : "Forge recipes";
    for (const {key,button} of tabs) button.setAttribute("aria-pressed",String(key === target));
    const rows = forgeRecipes(hand,pinned,target);
    const ready = rows.filter(r => r.ready).length;
    const scope = pinned === null ? "" : " · With "+ARTIFACTS[pinned].name;
    dialog.querySelector(".recipes-status")!.textContent = (rows.length
      ? ready+" of "+rows.length+" recipes available"
      : "No matching recipes") + scope;
    const focused = list.querySelector<HTMLButtonElement>(":focus")?.dataset.recipe;
    const top = list.scrollTop;
    list.replaceChildren();
    for (const {ult,ready,missing,wave,role} of rows) {
      const row = document.createElement("button");
      row.dataset.recipe = ult.id;
      row.disabled = !ready;
      row.innerHTML = '<span class="recipes-gem">'+icon(ult)+'</span>'+
        '<span><strong></strong><small></small><span class="recipes-cost"></span></span><b></b>';
      row.querySelector("strong")!.textContent = wave;
      row.querySelector("small")!.textContent = role;
      row.querySelector(".recipes-cost")!.textContent = ult.pair.map(i=>ARTIFACTS[i].name).join(" + ");
      row.querySelector("b")!.textContent = ready ? "Preview ›" : "Need "+missing.join(" + ");
      row.onclick = () => {
        const live = read();
        if (!dialog.open || !live) return close();
        const [a,b] = ult.pair;
        if (live.armyDoctrine !== hand.armyDoctrine || live.faction !== hand.faction ||
            !forgeStock(live.artifacts,a,b)) return render();
        close();
        preview(a,b);
      };
      list.appendChild(row);
      if (focused === ult.id && ready) row.focus({preventScroll:true});
    }
    list.scrollTop = top;
  }
  return {
    open(card:number|null) {
      if (dialog.open || !read()) return;
      pinned = card;
      target = "all";
      render();
      dialog.showModal();
      list.scrollTop = 0;
    },
    refresh() { if (dialog.open) render(); },
    close,
  };
}
