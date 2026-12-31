import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {readFileSync} from "node:fs";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./shared/armory";
  export * from "./shared/units";
  export * from "./shared/ultimates";
  export * from "./shared/doctrine";
  export {CAP} from "./shared/front";
  export {GRID_W, newGame, applyArmyDoctrine, forgeUltimate, step, computeVisibleState} from "./server/src/sim";
  export {link} from "./server/src/campaign";
  export {session} from "./server/src/session";
  export {checkpoint} from "./server/src/index";
  export {formation} from "./apps/web/src/unitProjection";
  export {isForgeTower} from "./apps/web/src/forgeTowers";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const {UNIT_STATS,ALL_ULTIMATES,forgePlan,step,forgeUltimate}=api;
const models=JSON.parse(readFileSync("apps/web/public/units/manifest.json","utf8")).types;
const template=api.newGame(732,135);
function battle(army){
  const g={...template,units:[],shots:[],deaths:[],ufx:[],drops:[],dynFlow:new Map(),
    ...structuredClone({players:template.players,front:template.front,bases:template.bases,outposts:template.outposts})};
  api.applyArmyDoctrine(g,0,army);
  return g;
}
const elite=g=>g.units.filter(u=>u.forgeId);
const classes={
  kestrel:s=>s.flying,
  ember:s=>s.family==="gunner",
  ironclad:s=>["tank","humvee"].includes(s.family)&&!s.flying,
  citadel:s=>s.stationary&&s.building,
};

for(const army of api.ARMIES){
  test(army.name+" has 15 distinct pairs that preview and repeatedly deploy only its specialty",()=>{
    const payouts=new Set();
    for(const ult of ALL_ULTIMATES){
      const [a,b]=ult.pair;
      const plan=forgePlan(api.ultimateKey(b,a),army.id,army.roster);
      const {unit,count,scale,name,...tuning}=plan;
      const stats=UNIT_STATS[unit];
      assert.ok(classes[army.id](stats),name);
      assert.ok(models.includes(stats.model??unit)||api.isForgeTower(unit),name);
      assert.equal(api.formation(count).length,count);
      payouts.add(JSON.stringify({unit,count,...tuning}));
      const g=battle(army.id);
      assert.ok(forgeUltimate(g,0,b,a));
      assert.deepEqual(g.players[0].artifacts,[0,1,2,3,4].map(i=>2-Number(i===a)-Number(i===b)));
      step(g);
      const wave=elite(g);
      assert.equal(wave.length,count,name);
      const base=Math.round(stats.maxHp*api.UNIT_HP_MULT*api.unitHpFactor(unit,api.modsFor(army.id)));
      for(const u of wave){
        assert.equal(u.unit,unit);
        assert.equal(u.forgeId,ult.id);
        assert.equal(u.scale,scale);
        assert.equal(u.maxHp,Math.round(base*tuning.hpMult));
        assert.equal(u.dmgMult,tuning.dmgMult);
        assert.equal(u.regen,tuning.regen);
        assert.equal(u.slowMult,tuning.slowMult);
        assert.equal(u.camp,stats.building?null:"aggressive");
      }
      assert.equal(elite(api.computeVisibleState(g,0)).length,count);
      g.tick=599;
      step(g);
      assert.equal(elite(g).length,count);
      step(g);
      assert.equal(elite(g).length,count*2);
      assert.ok(elite(g).every(u=>u.unit===unit&&u.forgeId===ult.id));
    }
    assert.equal(payouts.size,15);
  });
}

test("Citadel fortifies its most advanced linked site, remains stationary, then falls back to HQ after a cut",()=>{
  const g=battle("citadel");
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  for(const index of [4,6])g.outposts[index].owner=0;
  api.link(g);
  assert.ok(g.outposts[4].linked);
  assert.ok(forgeUltimate(g,0,0,0));
  step(g);
  const placed=elite(g);
  assert.equal(placed.length,2);
  for(const u of placed){
    assert.ok(dist(u,g.outposts[4])<=34);
    assert.ok(g.passGrid[u.y*api.GRID_W+u.x]);
  }
  const points=placed.map(({x,y})=>[x,y]);
  assert.notDeepEqual(points[0],points[1]);
  g.outposts[6].owner=-1;
  api.link(g);
  assert.ok(!g.outposts[4].linked);
  g.tick=600;
  step(g);
  assert.deepEqual(placed.map(({x,y})=>[x,y]),points);
  assert.equal(elite(g).length,4);
  assert.ok(elite(g).slice(2).every(u=>dist(u,g.bases[0])<=34));
});

test("both seats resolve the same paid pair independently and replay it identically",async()=>{
  const armies=["kestrel","citadel"];
  const orders=armies.map((id,player)=>({id:player+1,elapsed:0,player,payload:JSON.stringify([{type:"chooseArmyDoctrine",id}])}));
  for(const player of [0,1])orders.push({id:player+3,elapsed:150,player,
    payload:JSON.stringify([{type:"forgeUltimate",a:1,b:1,armyDoctrine:"ember"}])});
  const snapshots=[];
  for(const seat of [0,1]){
    const messages=[],match=api.session(732,10000,seat,false,m=>messages.push(m));
    match.add(orders);
    await match.advance(900);
    const g=match.room.game;
    assert.deepEqual(elite(g).map(u=>[u.owner,u.unit]),[[0,"nod_dronewing"],[1,"turret"],[1,"turret"]]);
    assert.ok(messages.some(m=>m.type==="notice"&&m.text.includes(seat?"Twin Bunkers":"Heavy Gunship")));
    snapshots.push(elite(g));
  }
  assert.deepEqual(snapshots[0],snapshots[1]);
});

test("resuming preserves waves and the solo opponent uses its own army",async()=>{
  const match=api.session(732,10000,0,true,()=>{});
  await match.local({type:"chooseArmyDoctrine",id:"ember"});
  await match.local({type:"forgeUltimate",a:2,b:4});
  await match.advance(6000,60);
  const saved=JSON.parse(JSON.stringify(api.checkpoint(match.room)));
  const g=api.session(732,10000,0,true,()=>{},saved).room.game;
  const bot=g.players[1].armyDoctrine;
  assert.notEqual(bot,"ember");
  assert.ok(elite(g).some(u=>u.owner===1));
  assert.ok(elite(g).filter(u=>u.owner===1).every(u=>classes[bot](UNIT_STATS[u.unit])));
  const before=g.nextUnitId;
  g.tick=g.players[0].ultimates[0].nextFire-1;
  step(g);
  assert.equal(elite(g).filter(u=>u.id>=before&&u.owner===0&&u.unit==="marksman").length,2);
});

test("invalid or spent ingredients never buy an extra wave, and a capped force stays capped",()=>{
  const g=battle("ironclad");
  assert.ok(!forgeUltimate(g,0,"0",0));
  assert.ok(!forgeUltimate(g,0,1,5));
  assert.ok(forgeUltimate(g,0,1,1));
  assert.ok(!forgeUltimate(g,0,1,1));
  assert.equal(g.players[0].ultimates.length,1);
  g.units=Array.from({length:api.CAP},(_,i)=>({...template.units[0],id:i+1,owner:0,disabledUntil:500}));
  step(g);
  assert.equal(g.units.length,api.CAP);
  assert.equal(elite(g).length,0);
  assert.ok(g.units.every(u=>u.scale==null));
});
