import { FORGE_SPLASH, waveName, type ForgePlan } from "../../../shared/armory";
import { armyFor, modsFor, unitHpFactor } from "../../../shared/doctrine";
import "./forgePreview.css";
import { UNIT_STATS, UNIT_HP_MULT, roleName } from "../../../shared/units";
import { lowFlash } from "./lighting";
import { loadSheet } from "./unitSheets";
import { drawPlatform, drawProjection, modelBounds } from "./unitProjection";

type Recipe = ForgePlan & {
  armyId?: string; seconds: number;
  icon: string; colors: [string,string]; forge: () => void;
};

export function forgePreview(host: HTMLElement, recipe: Recipe) {
  const {unit, count, seconds, colors, icon} = recipe;
  const name = waveName(recipe);
  const army = armyFor(recipe.armyId);
  const stats = UNIT_STATS[unit];
  const role = roleName(unit);
  const rail = document.getElementById("right")!;
  host.classList.add("forge-ready");
  host.setAttribute("aria-live","polite");
  host.innerHTML = `
    <button class="forge-inspect" aria-label="Inspect ${name}" aria-haspopup="dialog">
      <span class="forge-placeholder">${icon}</span>
      <canvas width="640" height="400" aria-hidden="true" hidden></canvas>
      <svg class="forge-zoom" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/></svg>
    </button>
    <strong>${name}</strong><span class="forge-role">${role}</span>`;
  const note = document.createElement("span");
  note.className = "forge-warning";
  note.hidden = true;
  host.appendChild(note);
  const inspect = host.querySelector("button")!;
  const canvas = host.querySelector("canvas")!;
  const placeholder = host.querySelector<HTMLElement>(".forge-placeholder")!;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let disposed = false, paused = false, last = -1, elapsed = 0, turns = 0;
  let dialog: HTMLDialogElement | undefined;
  let paint: (() => void) | undefined;

  function fallback(error: unknown) {
    if (disposed) return;
    console.warn("Forge projection unavailable", error);
    paint = undefined;
    placeholder.hidden = false;
    canvas.hidden = true;
    dialog?.querySelector(".forge-spin")?.remove();
  }

  // Rely on the existing game clock. Never schedule a second render loop.
  function frame(time: number) {
    if (!paint || disposed || (rail.hidden && !dialog?.open) || document.hidden || paused || lowFlash || reduced.matches) {
      last = -1;
      return;
    }
    if (last < 0) last = time;
    if (time - last < 1000 / 24) return;
    const dt = Math.min(100, time-last)/1000;
    last = time;
    elapsed += dt;
    if (elapsed > .75) turns += dt / 5.2;
    paint();
  }

  loadSheet(unit).then(sheet => {
    if (disposed) return;
    const base = document.createElement("canvas");
    base.width = canvas.width; base.height = canvas.height;
    const bg = base.getContext("2d"), c = canvas.getContext("2d");
    if (!bg || !c) throw new Error("Canvas not available");
    drawPlatform(bg, colors);
    const fit = modelBounds(sheet.j);
    paint = () => {
      try { drawProjection(c, base, sheet, fit, colors, turns, elapsed, count); }
      catch(error) { fallback(error); }
    };
    placeholder.hidden = true;
    canvas.hidden = false;
    const controls = dialog?.querySelector<HTMLElement>(".forge-spin");
    if (controls) controls.hidden = false;
    paint();
  }).catch(fallback);

  // Reparent the projection into the larger viewer so it keeps the same pose.
  inspect.onclick = () => {
    if (disposed || dialog) return;
    const view = dialog = document.createElement("dialog");
    view.className = "forge-viewer";
    view.setAttribute("aria-labelledby","forge-title");
    const traits = [];
    if (FORGE_SPLASH[unit]) traits.push("Ground splash · "+FORGE_SPLASH[unit]+" cell radius");
    const pct = (factor:number) => (factor>1 ? "+" : "")+Math.round((factor-1)*100)+"%";
    if (recipe.hpMult!==1) traits.push(pct(recipe.hpMult)+" HP");
    if (recipe.dmgMult!==1) traits.push(pct(recipe.dmgMult)+" damage");
    if (recipe.slowMult!==1) traits.push(pct(1/recipe.slowMult)+" speed");
    if (recipe.regen) traits.push("Repairs "+Number((recipe.regen*10).toFixed(2))+" HP/s");
    const baseHp = Math.round(stats.maxHp * UNIT_HP_MULT * unitHpFactor(unit,modsFor(recipe.armyId)));
    const location = stats.building ? "Fortifies your furthest connected outpost, or your HQ." : "";
    view.innerHTML = `
      <header><div><small>${army ? army.name+" · "+army.specialty : "Ultimate preview"}</small><h2 id="forge-title">${name}</h2></div>
        <button class="forge-close" aria-label="Close preview" autofocus>×</button></header>
      <div class="forge-stage"></div>
      <div class="forge-spin">
        <button aria-label="Rotate left">↶</button>
        <button>Pause rotation</button>
        <button aria-label="Rotate right">↷</button>
      </div>
      <div class="forge-info">
        <strong>${role}</strong>
        <p>${stats.label} · ${stats.blurb}. ${location}</p>
        ${traits.length ? '<p class="forge-traits">'+traits.join(" · ")+'</p>' : ""}
        <dl><div><dt>Per wave</dt><dd>${count}</dd></div>
        <div><dt>Base HP each</dt><dd>${Math.round(baseHp * recipe.hpMult)}</dd></div>
        <div><dt>Cycle</dt><dd>${seconds}s</dd></div></dl>
        <button class="forge-confirm">Forge ${recipe.name}</button>
      </div>`;
    view.querySelector(".forge-info")!.prepend(note.cloneNode(true));
    const spin = view.querySelector<HTMLElement>(".forge-spin")!;
    const [left, toggle, right] = spin.querySelectorAll("button");
    const stage = view.querySelector<HTMLElement>(".forge-stage")!;
    function pause(value: boolean) {
      paused = value;
      toggle.textContent = paused ? "Resume rotation" : "Pause rotation";
    }
    function rotate(amount: number) {
      pause(true);
      turns += amount;
      paint?.();
    }
    pause(paused);
    toggle.hidden = lowFlash || reduced.matches;
    if (canvas.hidden) spin.hidden = true;
    left.onclick = () => rotate(-1/16);
    right.onclick = () => rotate(1/16);
    toggle.onclick = () => pause(!paused);
    let grab: {x:number; start:number} | null = null;
    stage.onpointerdown = e => {
      if (e.button || !paint) return;
      grab = {x:e.clientX, start:turns};
      stage.setPointerCapture(e.pointerId);
    };
    stage.onpointermove = e => {
      if (!grab) return;
      pause(true);
      turns = grab.start + (e.clientX-grab.x)/stage.clientWidth;
      paint?.();
    };
    stage.onlostpointercapture = () => { grab = null; };
    view.onkeydown = e => {
      e.stopPropagation();
      if (paint && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault(); rotate(e.key === "ArrowLeft" ? -1/16 : 1/16);
      }
    };
    view.querySelector<HTMLButtonElement>(".forge-close")!.onclick = () => view.close();
    view.querySelector<HTMLButtonElement>(".forge-confirm")!.onclick = recipe.forge;
    view.onclick = e => { if (e.target === view) view.close(); };
    view.onclose = () => {
      if (!disposed && dialog === view) {
        inspect.prepend(placeholder,canvas);
        dialog = undefined;
      }
      view.remove();
    };
    document.body.append(view);
    stage.append(placeholder, canvas);
    view.showModal();
  };
  return { frame, warning(text:string) {
    for (const el of [note,dialog?.querySelector<HTMLElement>(".forge-warning")]) {
      if (el) { el.hidden = !text; el.textContent = text; }
    }
  }, destroy() {
    disposed = true;
    paint = undefined;
    if (dialog?.open) dialog.close();
    dialog?.remove();
  }};
}
