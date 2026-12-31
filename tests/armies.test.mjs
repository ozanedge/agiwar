import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./shared/units";
  export * from "./shared/doctrine";
  export {step,INCOME_PER_TICK} from "./server/src/sim";
  export {session} from "./server/src/session";
  export {checkpoint} from "./server/src/index";
  export {fieldOrders} from "./apps/web/src/fieldOrders";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const choice=id=>({type:"chooseArmyDoctrine",id});
const own=(game,type)=>game.units.filter(u=>u.owner===0&&u.unit===type);
async function deploy(id) {
  const events=[],match=api.session(732,10000,0,true,e=>events.push(e));
  await match.local(choice(id));
  return {match,g:match.room.game,s:events.findLast(m=>m.type==="state")};
}

test("one army sets the opening troops, budget and roster, with a different solo opponent",async()=>{
  assert.deepEqual(api.ARMIES.map(a=>a.specialty),["Air","Infantry","Vehicles","Buildings"]);
  for(const a of api.ARMIES){
    const {match,g,s}=await deploy(a.id);
    const p=g.players[0];
    assert.ok(match.room.started);
    assert.equal(p.faction,a.roster);
    assert.equal(s.armyDoctrine,a.id);
    assert.ok(api.armyFor(s.armies[1]));
    assert.notEqual(s.armies[1],a.id);
    for(const c of p.camps)assert.equal(c.production.budgetPct,a.budget[c.id]);
    assert.equal(p.turretBudget,a.budget.turret);
    assert.deepEqual(p.camps.find(c=>c.id==="aggressive").production.mix,a.attackMix);
    const size=g.units.length;
    g.bases[0].hp=10;
    await match.local(choice("citadel"));
    assert.equal(g.bases[0].hp,10);
    assert.equal(p.armyDoctrine,a.id);
    assert.equal(g.units.length,size);
  }
});

test("Kestrel delivers a free gunship after 90s and preserves the timer on resume",async()=>{
  const {match,g,s}=await deploy("kestrel");
  assert.equal(own(g,"gunship").length,1);
  assert.equal(s.nextAirSupport,900);
  g.tick=898;
  g.players[0].resources=0;
  api.step(g);
  assert.equal(own(g,"gunship").length,1);
  const saved=JSON.parse(JSON.stringify(api.checkpoint(match.room)));
  const resumed=api.session(732,10000,0,true,()=>{},saved).room.game;
  api.step(resumed);
  assert.equal(own(resumed,"gunship").length,2);
  assert.equal(resumed.players[0].nextAirSupport,1800);
  assert.equal(resumed.players[0].resources,2*api.INCOME_PER_TICK);
  api.step(resumed);
  assert.equal(own(resumed,"gunship").length,2);
});

test("Ember discounts and accelerates both infantry types without boosting armor",async()=>{
  const {g}=await deploy("ember"),mods=api.modsFor("ember");
  assert.equal(own(g,"nod_flamer").length,3);
  assert.equal(own(g,"nod_rocket").length,2);
  for(const type of ["nod_flamer","nod_rocket"]){
    assert.equal(api.unitCost(type,"ember"),api.UNIT_STATS[type].cost*.8);
    assert.equal(api.unitSpeedFactor(type,mods),1.15);
  }
  assert.equal(api.unitCost("nod_lighttank","ember"),api.UNIT_STATS.nod_lighttank.cost);
  assert.equal(api.unitSpeedFactor("nod_lighttank",mods),1);
});

test("Ironclad boosts ground vehicles and starts with frontline tanks",async()=>{
  const {g}=await deploy("ironclad");
  assert.equal(own(g,"tank").length,2);
  assert.equal(own(g,"tank").find(t=>t.camp==="aggressive").hp,200);
  assert.equal(own(g,"humvee")[0].hp,95);
  for(const type of ["rocket","drone","turret"]){
    assert.equal(own(g,type)[0].hp,api.UNIT_STATS[type].maxHp*api.UNIT_HP_MULT);
  }
});

test("Citadel fortifies buildings and charges the displayed discount for both turret orders and auto-builds",async()=>{
  const {match,g,s}=await deploy("citadel"),p=g.players[0];
  assert.equal(g.bases[0].maxHp,500);
  assert.equal(own(g,"nod_turret").length,2);
  assert.equal(own(g,"baseturret")[0].hp,145);
  p.resources=s.resources=500;
  const target={kind:"ground",point:{x:288,y:745}};
  const row=api.fieldOrders(s,target,undefined,false).rows.find(r=>r.icon==="tower");
  assert.equal(parseInt(row.detail),143);
  await match.local(row.action);
  assert.equal(p.resources,357);
  assert.equal(own(g,"nod_turret").length,3);
  for(const c of p.camps)c.production.budgetPct=0;
  g.tick=Math.round(143*100/(api.INCOME_PER_TICK*p.turretBudget))-1;
  api.step(g);
  assert.equal(p.resources,357+api.INCOME_PER_TICK-143);
  assert.equal(own(g,"nod_turret").length,4);
  for(const turret of own(g,"nod_turret"))assert.equal(turret.maxHp,135);
});

test("both multiplayer seats replay the same armies and a missing choice falls back to Ironclad",async()=>{
  for(const seat of [0,1]){
    const m=api.session(732,10000,seat,false,()=>{});
    const orders=[["unknown",0],["ember",1],["citadel",1],["kestrel",0]];
    m.add(orders.map(([id,player],i)=>({id:i+1,player,elapsed:100*i,payload:JSON.stringify([choice(id)])})));
    await m.advance(300);
    assert.equal(m.room.started,false);
    await m.advance(500);
    assert.ok(m.room.started);
    assert.deepEqual(m.room.game.players.map(p=>p.armyDoctrine),["kestrel","ember"]);
  }
  const m=api.session(732,10000,0,false,()=>{});
  await m.local(choice("citadel"));
  await m.advance(20200,202);
  assert.deepEqual(m.room.game.players.map(p=>p.armyDoctrine),["citadel","ironclad"]);
  assert.equal(m.room.game.bases[0].maxHp,500);
});
