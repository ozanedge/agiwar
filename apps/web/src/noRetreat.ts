import {commandFor} from "../../../shared/front";
import type {ClientMsg, StateMsg} from "../../../shared/types";

const camps = {aggressive:"Attack", recon:"Recon", defensive:"Defense", all:"All camps"};
type Target = keyof typeof camps;
type Push = "keep" | "assault";
type Intent = Push | "split" | null;

// Inspect new player input only. Commands already in a multiplayer log must
// still replay exactly as they did when the player sent them.
const negated = /\b(?:never|no|don['’]?t|do\s+not|without|stop)[\s-]+(?:ever\s+)?(?:retreat(?:ing)?|withdraw(?:ing)?|fall(?:ing)?\s+back)\b/i;
export function pushIntent(text:string):Intent {
  if (!negated.test(text)) return null;
  // Support one unambiguous destination. Never discard a condition, turn a
  // training request into an attack, or guess which of two routes was meant.
  const words = text.toLowerCase().replace(negated, "@")
    .replace(/[,.!;:\s–—-]+/g," ").trim();
  if (text.includes("@")) return "split";
  if (words === "@" || words === "please @") return "keep";
  const route = words.replace(/^@ (?:and )?| (?:and )?@$/,"");
  if (route !== words && /^(?:attack|push|breach|assault) (?:the )?(?:enemy )?(?:hq|headquarters|base)$/.test(route)) return "assault";
  return "split";
}

export function previewOrder(text:string) {
  const intent = pushIntent(text);
  return intent === "assault" ? "Attack HQ" : intent ? "" : text;
}

export function pushCommands(intent:Push,target:Target):ClientMsg[] {
  // A maneuver replaces tactics, so it must precede the push. The existing
  // field-order protocol keeps a push in force until canceled or replaced.
  const orders:ClientMsg[] = intent === "assault" ? [commandFor("Attack HQ")] : [];
  orders.push({type:"fieldOrder",order:{kind:"push",target,durationTicks:0,label:camps[target]+" · No retreat"}});
  return orders;
}

export function retreatCounts(state:Pick<StateMsg,"units"|"you">) {
  const counts = {aggressive:0, recon:0, defensive:0, all:0};
  for (const u of state.units) {
    if (u.owner !== state.you || !u.retreating || u.hp <= 0 || !u.camp || u.camp === "builder") continue;
    counts[u.camp]++;
    counts.all++;
  }
  return counts;
}

export const splitHint = "Send “No retreat” on its own or with “Attack HQ”. Give other instructions separately.";

export function choosePush(state:StateMsg,intent:Push,apply:(orders:ClientMsg[])=>void) {
  const dialog = document.createElement("dialog");
  dialog.id = "no-retreat";
  dialog.setAttribute("aria-labelledby","push-heading");
  dialog.setAttribute("aria-describedby","push-risk");
  dialog.innerHTML = `
    <header>FIELD GENERAL</header>
    <h2 id="push-heading">No retreat</h2>
    <p class="push-route">${intent==="assault" ? "Attack enemy HQ. This replaces the current route and rally for the whole army." : "Keep the current route and rally."}</p>
    <p id="push-risk">Choose who fights on even when wounded. They’ll pursue enemies more aggressively until the tactic changes. Defenders may leave your HQ exposed.</p>
    <div class="push-targets"></div>
    <p class="push-note">This replaces your field tactic. Training stays the same. Use × on the Field General card to cancel.</p>
    <button type="button" class="push-back" autofocus>Go back</button>`;
  const counts = retreatCounts(state);
  for (const target of Object.keys(camps) as Target[]) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.target = target;
    button.innerHTML = `<strong>${camps[target]}</strong><span>${counts[target]} retreating</span>`;
    button.onclick = ()=>{
      dialog.close();
      apply(pushCommands(intent,target));
    };
    dialog.querySelector(".push-targets")!.append(button);
  }
  dialog.querySelector<HTMLButtonElement>(".push-back")!.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
