import {CAP,leaders,tacticalWords} from "../../shared/front.js";
import {demolish,intel,issue,link,review,strike} from "./campaign.js";
// One isolated simulation per game. Friends apply the same ordered inputs at the same ticks.
import { gameClock } from "./time";
type Receiver = (msg: ServerMsg) => void;
import type { Camp, ClientMsg, ServerMsg } from "../../shared/types.js";
import { GameState, applyBridges, supportBeacons, restoreBeacons, GRID_W, GRID_H, INCOME_PER_TICK, applyArmyDoctrine, applyFieldOrder, clearFieldOrder, computeVisibleState, visibleShots, visibleDeaths, visibleUfx, forgeUltimate, boosterCost, newGame, playerBonus, spawnUnit, setFaction, step } from "./sim.js";
import { ULTIMATES } from "../../shared/ultimates.js";
import { DEFAULT_BUILD_RADIUS, UNIT_STATS, INVESTMENTS, investCost, GRID_SCALE, type Faction, type UnitType, FACTIONS, FACTION_TURRET, trainableFor, ultUnitFor } from "../../shared/units.js";
import { isPassable } from "../../shared/terrain.js";
import { compilePolicies } from "./compiler.js";
import { FieldGeneralRunner, createFieldGeneral } from "./fieldgeneral.js";
import { AdvisorRunner, createAdvisor } from "./advisor.js";
import { DecisionRunner, createDecisionRunner } from "./decisions.js";
import { ARMY_DOCTRINES } from "../../shared/doctrine.js";

const TICK_HZ = Number(process.env.TICK_HZ ?? 10);
const NET_HZ = Number(process.env.NET_HZ ?? 5); // broadcast rate (<= TICK_HZ) — caps egress
const NET_EVERY = Math.max(1, Math.round(TICK_HZ / NET_HZ));
const COOLDOWN_MS = Number(process.env.COOLDOWN_MS ?? 3 * 60 * 1000); // 3-minute prompt cooldown
// DEV art review: DEV_SPAWN=tank,nod_jet,… spawns those unit types for every human at battle start (defensive camp, near base).
const DEV_SPAWN = (process.env.DEV_SPAWN ?? "").split(",").map((t) => t.trim()).filter((t) => t in UNIT_STATS) as UnitType[];
// DEV_ENEMY=… spawns those types for the opponent just beyond the DEV_SPAWN grid (aggressive), so a fight starts at once.
const DEV_ENEMY = (process.env.DEV_ENEMY ?? "").split(",").map((t) => t.trim()).filter((t) => t in UNIT_STATS) as UnitType[];
const DOCTRINE_WAIT_MS = Number(process.env.DOCTRINE_WAIT_MS ?? 20_000); // backstop: auto-start if a human hasn't picked a doctrine (client picker is 15s)
const BUILD_RADIUS = Number(process.env.BUILD_RADIUS ?? DEFAULT_BUILD_RADIUS); // buildings must be placed within this many tiles of your base

const wallClock = () => gameClock.now;

interface Member { ws: Receiver; player: number }
interface Room {
  id: number;
  game: GameState;
  members: Member[];
  runners: (FieldGeneralRunner | null)[]; // index = player; null for the bot
  advisors: (AdvisorRunner | null)[]; // investment advisor per player
  decisions: (DecisionRunner | null)[]; // strategic-fork engine per player
  bot: boolean;
  botForges: number[];
  netTick: number;
  over: boolean;
  started: boolean; // the sim is PAUSED until every human has picked an army doctrine (or the backstop fires)
  chosen: boolean[]; // per player: has an army doctrine been selected? (bots are pre-chosen)
}
const send = (receive: Receiver, msg: ServerMsg) => receive(msg);
const sendState = (ws: Receiver, g: GameState, player: number, includeShots = false) => {
  const b = playerBonus(g, player);
  send(ws, {
    type: "state", tick: g.tick, gridW: GRID_W, gridH: GRID_H, seed: g.seed,
    resources: Math.floor(g.players[player].resources), incomePerSec: INCOME_PER_TICK * TICK_HZ * b.income,
    bonuses: b, invest: g.players[player].invest, queuedInvest: g.players[player].queuedInvest,
    morale: g.players[player].morale, boosterCost: boosterCost(g, player),
    armyDoctrine: g.players[player].armyDoctrine,
    faction: g.players[player].faction, factions: g.players.map((p) => p.faction),
    rally: g.players[player].rally ? { x: g.players[player].rally!.x, y: g.players[player].rally!.y } : null,
    front:intel(g,player),
    shots: includeShots ? visibleShots(g, player) : [],
    deaths: includeShots ? visibleDeaths(g, player) : [],
    ufx: includeShots ? visibleUfx(g, player) : [],
    drops: g.drops.filter((d) => d.owner === player), // you only see (and can harvest) your own
    artifacts: g.players[player].artifacts.slice(),
    ultimates: g.players[player].ultimates.map((a) => {
      const iv = (ULTIMATES[a.id]?.intervalSec ?? 15) * TICK_HZ;
      return { id: a.id, cooldown: Math.max(0, Math.min(1, 1 - (a.nextFire - g.tick) / iv)) };
    }),
    ...computeVisibleState(g, player), you: player,
  });
};
const sendOwnCamps = (ws: Receiver, g: GameState, player: number) =>
  send(ws, { type: "camps", camps: g.players[player].camps, fieldGeneral: g.players[player].fieldGeneral, advisor: g.players[player].advisor, turretBudget: g.players[player].turretBudget, activeOrder: g.players[player].fieldOrder?.label ?? null });

// every user message APPENDS to a commander's memory (kept to the last ~14 lines)
const appendMemory = (cur: string, msg: string): string => {
  const add = msg.trim();
  if (!add) return cur;
  return (cur + "\n• " + add).split("\n").map((s) => s.trim()).filter(Boolean).slice(-14).join("\n").slice(-4000);
};

// A newer order can finish locally while an older Bedrock request is still in flight.
const pending = new WeakMap<Camp, symbol>();
async function recompileCamps(ws: Receiver, g: GameState, player: number, camps: Camp[], cooldownMs: number) {
  const request = Symbol();
  for (const camp of camps) {
    pending.set(camp, request);
    camp.compiling = true;
    camp.cooldownUntil = wallClock() + cooldownMs;
  }
  sendOwnCamps(ws, g, player);
  const trainable = trainableFor(g.players[player].faction);
  const results = await compilePolicies(camps.map(({ id, prompt }) => ({ id, prompt })), g.players[player].faction);
  camps.forEach((camp, i) => {
    if (pending.get(camp) !== request) return;
    pending.delete(camp);
    camp.compiling = false;
    const { spec, mix } = results[i];
    camp.spec = spec;
    if (mix && trainable.some(u => (mix[u] ?? 0) > 0)) camp.production.mix = mix;
    if(camps.length===1)send(ws,{type:"notice",level:"info",text:camp.label+" updated."});
  });
  sendOwnCamps(ws, g, player);
}

// Spawn a player's opening forces — uses their (already-set) faction's turret + roster units.
function seed(g: GameState, player: number, bot: boolean) {
  const b = g.bases[player];
  spawnUnit(g, player, null, FACTION_TURRET[g.players[player].faction], { x: b.x, y: b.y + (player === 0 ? -1 : 1) * 3 * GRID_SCALE }); // starting strongpoint, toward the field
  if (bot) { for (let i = 0; i < 4; i++) spawnUnit(g, player, "aggressive"); return; }
  for (const c of ["aggressive", "recon", "defensive"] as const) { spawnUnit(g, player, c); spawnUnit(g, player, c); }
}
const randFaction = (): Faction => FACTIONS[Math.floor(Math.random() * FACTIONS.length)];

// Unscaled unit health in v2 saves, for chassis changed by the combat rebalance.
const previousHP: Partial<Record<UnitType, number>> = {
  gunner: 30, rocket: 30, humvee: 16, turret: 160, baseturret: 400,
  wraith: 13.75, firejet: 15, mammoth: 260, siege: 230, warmech: 170,
  titan: 200, tesla: 60, railwalker: 65, spitter: 30, devourer: 55,
  singularity: 30, nod_flamer: 24, nod_rocket: 22, nod_buggy: 14, nod_turret: 130,
  nod_wraith: 11, nod_dronewing: 80, nod_firejet: 12, nod_mammoth: 208, nod_siege: 184,
  nod_warmech: 136, nod_titan: 160, nod_tesla: 48, nod_railwalker: 52, nod_spitter: 24,
  nod_devourer: 44, nod_singularity: 24,
};

// Save only mutable solo state. The large terrain grid and routing fields
// are rebuilt from the original map seed, and visual effects expire on reload.
export function checkpoint(room:Room) {
  if (!room.bot || !room.started || room.over) return null;
  const {flow,passGrid,dynFlow,shots,deaths,ufx,...game}=room.game;
  return {version:3,seed:room.id,game,beacons:supportBeacons(),botForges:room.botForges,
    advisor:room.advisors[0]?.checkpoint()};
}
export type Snapshot = NonNullable<ReturnType<typeof checkpoint>>;
export function createRoom(humans: Receiver[], bot: boolean, mapSeed: number, saved?:Snapshot) {
  const game = newGame(mapSeed,saved?.game.seed);
  const members: Member[] = humans.map((ws, i) => ({ ws, player: i }));
  const runners: (FieldGeneralRunner | null)[] = [createFieldGeneral(0), bot ? null : createFieldGeneral(1)];
  const advisors: (AdvisorRunner | null)[] = [createAdvisor(0,saved?.advisor), bot ? null : createAdvisor(1)];
  const decisions: (DecisionRunner | null)[] = [createDecisionRunner(0), bot ? null : createDecisionRunner(1)];

  // the sim stays PAUSED until every HUMAN picks a doctrine + faction; non-human (bot) slots are pre-chosen.
  const isHuman = [false, false];
  for (const m of members) isHuman[m.player] = true;
  const chosen = [0, 1].map((i) => !isHuman[i]);
  // Bots get a random faction + opening forces now; humans are seeded when they pick (see chooseArmyDoctrine).
  if (!saved) for (const i of [0, 1]) if (!isHuman[i]) { setFaction(game, i, randFaction()); seed(game, i, true); }

  restoreBeacons(saved?.beacons ?? []);
  if (saved) {
    // Upgrade v1 saves from before the river map. Keep armies and economies.
    const old=game.outposts;
    Object.assign(game, saved.game);
    if(!saved.game.front) game.outposts=old;
    if (saved.version < 3) {
      // Preserve upgrade bonuses, damage fraction and any airstrip repair in progress.
      for (const u of game.units) {
        const stats = UNIT_STATS[u.unit];
        if (u.regen) {
          for (const {effect} of Object.values(ULTIMATES)) {
            if (effect.kind === "spawn" && ultUnitFor(effect.unit, game.players[u.owner].faction) === u.unit) {
              u.regen = effect.regen;
              break;
            }
          }
        }
        const old = previousHP[u.unit] ?? stats.maxHp;
        const factor = (saved.version === 1 && stats.flying ? 0.25 : 1) * stats.maxHp / old;
        if (factor === 1) continue;
        const maxHp = Math.max(1, Math.round(u.maxHp * factor));
        const ratio = maxHp / u.maxHp;
        u.hp *= ratio;
        u.maxHp = maxHp;
        const parked = u as typeof u & { _landHp?: number };
        if (parked._landHp != null) parked._landHp *= ratio;
      }
    }
    applyBridges(game);
    link(game);
    chosen.fill(true);
  }
  const room: Room = {
    id: mapSeed, game, members, runners, advisors, decisions, bot, botForges: saved?.botForges ?? [], netTick: game.tick, over: false,
    started: !!saved, chosen,
  };
  for (const m of members) {

    if (saved) {
      sendOwnCamps(m.ws,game,m.player);
      sendState(m.ws,game,m.player);
      send(m.ws,{type:"notice",level:"info",text:"Solo battle resumed from this tab."});
      continue;
    }
    send(m.ws, { type: "notice", level: "info", text: `Matched — you are Player ${m.player + 1} (vs ${bot ? "bot" : "human"}). Pick your doctrine to begin.` });
    sendOwnCamps(m.ws, game, m.player);
    sendState(m.ws, game, m.player);
    send(m.ws, { type: "doctrineOffer", current: game.players[m.player].armyDoctrine, faction: game.players[m.player].faction }); // pick a faction + build identity (sim is paused until chosen)
  }
  return room;
}

// Begin the match once doctrines are locked in — unpauses the sim loop. Idempotent.
export function startMatch(room: Room) {
  if (room.started || room.over) return;
  // backstop: any human who never picked gets seeded now with the default faction so they aren't empty.
  const human = [false, false]; for (const m of room.members) human[m.player] = true;
  for (let i = 0; i < room.chosen.length; i++) if (human[i] && !room.chosen[i]) { seed(room.game, i, false); room.chosen[i] = true; }
  room.started = true;
  if(room.bot)room.game.front.commands[1].leader=(["Vance","Reyes","Mercer"] as const)[room.game.seed%3];
  for (const m of room.members) DEV_SPAWN.forEach((t, i) => { // laid out in a grid out in the open, in front of the base
    const b = room.game.bases[m.player], dir = m.player === 0 ? -1 : 1;
    const x = Math.max(0, Math.min(GRID_W - 1, Math.round(b.x + ((i % 6) - 2.5) * 4 * GRID_SCALE)));
    const y = Math.max(0, Math.min(GRID_H - 1, Math.round(b.y + dir * (12 + Math.floor(i / 6) * 4) * GRID_SCALE)));
    spawnUnit(room.game, m.player, null, t, { x, y });
  });
  for (const m of room.members) DEV_ENEMY.forEach((t, i) => {
    const b = room.game.bases[m.player], dir = m.player === 0 ? -1 : 1, foe = 1 - m.player;
    const x = Math.max(0, Math.min(GRID_W - 1, Math.round(b.x + ((i % 6) - 2.5) * 4 * GRID_SCALE)));
    const y = Math.max(0, Math.min(GRID_H - 1, Math.round(b.y + dir * (30 + Math.floor(i / 6) * 4) * GRID_SCALE)));
    spawnUnit(room.game, foe, "aggressive", t, { x, y });
  });
  for (const m of room.members) send(m.ws, { type: "notice", level: "info", text: "▸ Doctrine locked — battle begins." });
}

export function tickRoom(room: Room) {
  if (room.over || !room.started) return; // PAUSED until doctrines are picked — sim does not advance
  const g = room.game;
  while (room.botForges.length && room.botForges[0] <= g.tick) {
    room.botForges.shift();
    const a=Math.floor(Math.random()*5), b=Math.floor(Math.random()*5);
    const inventory=g.players[1].artifacts;
    inventory[a]=Math.max(inventory[a],a===b?2:1);
    inventory[b]=Math.max(inventory[b],1);
    forgeUltimate(g,1,a,b);
  }
  for(let p=0;p<2;p++) review(g,p,()=>computeVisibleState(g,p).units,room.bot&&p===1);
  step(g);

  // each human player's field general evaluates (event-gated); notices go only to that player
  for (const m of room.members) {
    const log = (text: string) => send(m.ws, { type: "fieldlog", text, tick: g.tick });
    const refresh = () => sendOwnCamps(m.ws, g, m.player);
    room.runners[m.player]?.maybe(g, applyFieldOrder, log);
    room.advisors[m.player]?.maybe(g, log, refresh);
    room.decisions[m.player]?.maybe(g, (d) => send(m.ws, d), log, refresh);
  }

  // win check
  const dead = g.bases.find((b) => b.hp <= 0);
  if (dead) {
    room.over = true;
    const draw = g.bases.every(b => b.hp <= 0);
    for (const m of room.members) {
      sendState(m.ws, g, m.player, true);
      send(m.ws, { type: "gameover", won: !draw && m.player !== dead.owner, draw });
    }
    return;
  }

  if (++room.netTick % NET_EVERY === 0) {
    for (const m of room.members) sendState(m.ws, g, m.player, true); // egress: NET_HZ, fogged per player (incl. shots)
    g.shots.length = 0; // shots consumed by this broadcast
    g.deaths.length = 0; // deaths consumed by this broadcast
    g.ufx.length = 0; // ultimate FX consumed by this broadcast
  }
}

export async function handle(room: Room, ws: Receiver, msg: ClientMsg) {
  if (room.over) return;
  const member = room.members.find((m) => m.ws === ws);
  if (!member) return;
  const g = room.game;
  const player = member.player;

  const visible=()=>computeVisibleState(g,player).units;
  if(msg.type==="commander"){
    if(!Object.hasOwn(leaders,msg.name)||typeof msg.name!=="string")return;
    const cmd=g.front.commands[player];
    cmd.leader=msg.name;
    g.players[player].fieldGeneral.label="Field Gen. "+cmd.leader;
    sendOwnCamps(ws,g,player);
    if(!cmd.order?.manual)issue(g,player,visible());
    else cmd.nextReview=g.tick;
    return;
  }
  if(msg.type==="front"){
    const i=msg.index;
    if(!room.started||!Number.isInteger(i))return;
    let error="";
    if(msg.action==="cancelRally"){
      // The underlying operation and its route are still in effect.
      g.players[player].rally=null;
    } else if(msg.action==="defendHQ"||msg.action==="attackHQ"){
      g.players[player].rally=null;
      issue(g,player,visible(),msg.action==="defendHQ"?"defend HQ":"attack HQ");
    } else if(msg.action==="demolish"){
      error=demolish(g,player,i);
      if(!error)applyBridges(g);
    } else if(msg.action==="strike")error=strike(g,player,i);
    else if(msg.action==="auto"||((msg.action==="secure"||msg.action==="defend")&&g.outposts[i])){
      g.players[player].rally=null;
      if(msg.action==="auto")issue(g,player,visible());
      else issue(g,player,visible(),msg.action==="defend"?"hold":"secure",i);
    }
    if(error)send(ws,{type:"notice",level:"error",text:error});
    return;
  }
  if (msg.type === "setBudget") {
    const camp = g.players[player].camps.find((c) => c.id === msg.camp);
    if (!camp) return;
    camp.production.budgetPct = Math.max(0, Math.min(100, Math.round(msg.budgetPct) || 0));
    sendOwnCamps(ws, g, player);
    return;
  }
  if (msg.type === "setTurretBudget") {
    g.players[player].turretBudget = Math.max(0, Math.min(100, Math.round(msg.budgetPct) || 0));
    sendOwnCamps(ws, g, player);
    return;
  }
  if (msg.type === "setMix") {
    const camp = g.players[player].camps.find((c) => c.id === msg.camp);
    const stats = UNIT_STATS[msg.unit];
    if (!camp || !stats || stats.building) return; // trainable units only
    camp.production.mix[msg.unit] = Math.max(0, Math.min(100, Math.round(msg.weight) || 0));
    sendOwnCamps(ws, g, player);
    return;
  }

  if (msg.type === "build") {
    const stats = UNIT_STATS[msg.unit];
    if (!room.started || msg.unit !== FACTION_TURRET[g.players[player].faction]) return;
    if (g.units.filter(u=>u.owner===player).length>=CAP) {
      send(ws,{type:"notice",level:"error",text:"Unit limit reached."});
      return;
    }
    const x = Math.round(msg.x), y = Math.round(msg.y);
    if (!(x >= 0 && x < GRID_W && y >= 0 && y < GRID_H)) return;
    if (!isPassable(x, y, g.seed, GRID_W, GRID_H)) {
      send(ws, { type: "notice", level: "error", text: "Can't build on water or mountains." });
      return;
    }
    const myBase = g.bases[player];
    if (Math.max(Math.abs(x - myBase.x), Math.abs(y - myBase.y)) > BUILD_RADIUS) {
      send(ws, { type: "notice", level: "error", text: `Build closer to your base (within ${BUILD_RADIUS} tiles).` });
      return;
    }
    const p = g.players[player];
    if (p.resources < stats.cost) {
      send(ws, { type: "notice", level: "error", text: `Not enough resources for ${stats.label} — need ${stats.cost}, have ${Math.floor(p.resources)}.` });
      return;
    }
    p.resources -= stats.cost;
    spawnUnit(g, player, null, msg.unit, { x, y });
    send(ws, { type: "notice", level: "info", text: `${stats.label} placed.` });
    return;
  }

  if (msg.type === "invest") {
    const inv = INVESTMENTS.find((i) => i.kind === msg.kind);
    if (!inv) return;
    const p = g.players[player];
    const level = p.invest[inv.kind];
    const cost = investCost(inv.base, level);
    if (p.resources < cost) {
      send(ws, { type: "notice", level: "error", text: `Not enough resources for ${inv.label} Lv${level + 1} — need ${cost}.` });
      return;
    }
    p.resources -= cost;
    p.invest[inv.kind] = level + 1;
    send(ws, { type: "notice", level: "info", text: `Invested in ${inv.label} → Lv${level + 1} (${inv.effect}).` });
    return;
  }

  if (msg.type === "queueInvest") {
    const inv = INVESTMENTS.find((i) => i.kind === msg.kind);
    if (!inv) return;
    const p = g.players[player];
    p.queuedInvest = inv.kind;
    const cost = investCost(inv.base, p.invest[inv.kind]);
    sendState(ws, g, player);
    send(ws, { type: "notice", level: "info", text: `Queued ${inv.label} Lv${p.invest[inv.kind] + 1} (${cost}) — pausing other spending to save up.` });
    return;
  }

  if (msg.type === "buyBooster") {
    const p = g.players[player];
    const cost = boosterCost(g, player);
    if (p.resources < cost) {
      send(ws, { type: "notice", level: "error", text: `Not enough resources to rally the troops — need ${cost}, have ${Math.floor(p.resources)}.` });
      return;
    }
    p.resources -= cost;
    p.moraleBoost = Math.min(0.45, p.moraleBoost + 0.35); // temporary lift (decays over ~30s)
    send(ws, { type: "notice", level: "info", text: "Morale booster deployed — the troops rally!" });
    return;
  }

  if (msg.type === "cancelInvest") {
    g.players[player].queuedInvest = null;
    sendState(ws, g, player);
    send(ws, { type: "notice", level: "info", text: "Upgrade queue cleared — spending resumed." });
    return;
  }

  if (msg.type === "captureOutpost") {
    const a = g.outposts.find((a) => a.id === msg.id);
    if (!a || a.owner !== -1) return; // neutral only
    g.players[player].rally=null;
    issue(g,player,visible(),"secure",a.id-1);
    send(ws,{type:"notice",level:"info",text:"Capture ordered · "+a.bonus.label});
    return;
  }

  if (msg.type === "editAdvisor") {
    const a = g.players[player].advisor;
    a.prompt = appendMemory(a.prompt, msg.prompt);
    room.advisors[player]?.resetGate();
    sendOwnCamps(ws, g, player);
    send(ws, { type: "notice", level: "info", text: `${a.label} noted it — applies on next economic review.` });
    return;
  }

  if (msg.type === "editFieldGeneral") {
    const fgn = g.players[player].fieldGeneral;
    fgn.prompt = appendMemory(fgn.prompt, msg.prompt);
    room.runners[player]?.resetGate(); // apply on next decision (still bounded by the three-minute floor)
    sendOwnCamps(ws, g, player);
    send(ws, { type: "notice", level: "info", text: `${fgn.label} noted it — applies on next field decision.` });
    return;
  }

  if (msg.type === "fieldOrder") {
    const o = msg.order;
    applyFieldOrder(g, player, o.kind, o.target, o.durationTicks, o.label);
    sendOwnCamps(ws, g, player); // surface the active tactic in the field general's card
    send(ws, { type: "notice", level: "info", text: `Field order: ${o.label}` });
    return;
  }

  if (msg.type === "cancelFieldOrder") {
    clearFieldOrder(g, player);
    sendOwnCamps(ws, g, player);
    send(ws, { type: "notice", level: "info", text: `${g.players[player].fieldGeneral.label}: tactic cancelled — back to doctrine.` });
    return;
  }

  if (msg.type === "chooseArmyDoctrine") {
    const d = ARMY_DOCTRINES.find((x) => x.id === msg.id);
    if (!d) return;
    const firstPick = !room.chosen[player]; // seed opening forces once, on the first pick
    if (msg.faction === "anthropic" || msg.faction === "openai") setFaction(g, player, msg.faction); // faction BEFORE seeding/doctrine so the roster is right
    applyArmyDoctrine(g, player, d.id); // sets build identity AND seeds the opening budget to match
    if (firstPick) seed(g, player, false); // spawn this human's faction-correct opening forces
    // single-player: force the bot to the OPPOSITE faction (so the matchup is always visibly asymmetric,
    // not a same-color mirror). Re-seed its opening forces since the match is still paused (no ticks yet).
    if (firstPick && room.bot) {
      const foe = player === 0 ? 1 : 0;
      if (!room.members.some((m) => m.player === foe)) {
        setFaction(g, foe, g.players[player].faction === "anthropic" ? "openai" : "anthropic");
        g.units = g.units.filter((u) => u.owner !== foe); // drop the bot's random-faction seed units
        seed(g, foe, true); // reseed with the opposite faction's roster
      }
    }
    sendState(ws, g, player);
    sendOwnCamps(ws, g, player); // push the doctrine-aligned camp budgets so the Sankey reflects them
    const fac = g.players[player].faction === "openai" ? "OpenAI" : "Anthropic";
    send(ws, { type: "notice", level: "info", text: `${fac} · ${d.label} — ${d.hint}.` });
    // gate: the match only begins once EVERY human has locked a doctrine (solo → just this player;
    // PvP → both). Until then the sim stays paused in tickRoom.
    room.chosen[player] = true;
    if (!room.started && room.chosen.every(Boolean)) startMatch(room);
    return;
  }

  if (msg.type === "decide") {
    const log = (text: string) => send(ws, { type: "fieldlog", text, tick: g.tick });
    room.decisions[player]?.answer(g, msg.id, msg.key, log, () => sendOwnCamps(ws, g, player));
    return;
  }

  if (msg.type === "setRally") {
    const x = Math.round(msg.x), y = Math.round(msg.y);
    if (!(x >= 0 && x < GRID_W && y >= 0 && y < GRID_H)) return;
    g.players[player].rally = { x, y, until: g.tick + 30 * TICK_HZ }; // manual rally lasts 30s
    send(ws, { type: "notice", level: "info", text: "Rally point set — forces will concentrate there." });
    return;
  }

  if (msg.type === "forgeUltimate") {
    const ult = ULTIMATES[`${Math.min(msg.a, msg.b)}-${Math.max(msg.a, msg.b)}`];
    if (forgeUltimate(g, player, msg.a, msg.b)) {
      sendState(ws, g, player); // refresh inventory + ultimates
      send(ws, { type: "notice", level: "info", text: `⚡ Forged ULTIMATE: ${ult?.name ?? "?"}.` });
      // single-player: 5s later the bot opponent forges a RANDOM ultimate from its own army, so the AI keeps pace.
      const foe = player === 0 ? 1 : 0;
      if (room.bot && !room.members.some((m) => m.player === foe)) {
        room.botForges.push(g.tick + 5*TICK_HZ);
      }
    } else {
      send(ws, { type: "notice", level: "error", text: "Not enough artifacts to forge that ultimate." });
    }
    return;
  }

  if (msg.type === "editPrompt") {
    const camp = g.players[player].camps.find((c) => c.id === msg.camp);
    if (!camp) return;
    camp.prompt = appendMemory(camp.prompt, msg.prompt); // always add to memory
    const now = wallClock();
    if (now < camp.cooldownUntil) {
      sendOwnCamps(ws, g, player); // memory updated; recompile deferred
      send(ws, { type: "notice", level: "info", text: `Noted for ${camp.label} — doctrine recompiles in ${Math.ceil((camp.cooldownUntil - now) / 1000)}s.` });
      return;
    }
    await recompileCamps(ws, g, player, [camp], COOLDOWN_MS);
    return;
  }

  // Broadcasts update the whole staff immediately, bypassing the individual edit cooldown.
  if (msg.type === "command") {
    const text = String(msg.text ?? "").trim();
    if (!text) return;
    const p = g.players[player];
    if(tacticalWords.test(text)){
      p.rally=null;
      clearFieldOrder(g,player);
      issue(g,player,visible(),text);
    }
    p.advisor.prompt = appendMemory(p.advisor.prompt, text); room.advisors[player]?.resetGate(); // economy + production mix re-decide next tick
    p.fieldGeneral.prompt = appendMemory(p.fieldGeneral.prompt, text); room.runners[player]?.resetGate(); // field tactics re-decide next tick
    for (const camp of p.camps) camp.prompt = appendMemory(camp.prompt, text);
    sendOwnCamps(ws, g, player); // memory now visible on every commander card
    send(ws, { type: "notice", level: "info", text: `▸ EXECUTIVE ORDER to all commanders: "${text.length > 70 ? text.slice(0, 70) + "…" : text}"` });
    await recompileCamps(ws, g, player, p.camps, 0);
    return;
  }
}
