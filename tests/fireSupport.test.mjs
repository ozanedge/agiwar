import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./server/src/sim";
  export * from "./server/src/campaign";
  export * from "./shared/fireSupport";
  export {session} from "./server/src/session";
  export {checkpoint} from "./server/src/index";
  export {fieldOrders} from "./apps/web/src/fieldOrders";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const {WEAPONS,fireSupport,step,spawnUnit,beforeTick,afterTick,blastScale}=api;
const at={x:260,y:600};
const base=api.newGame(42,135);
function fixture(){
  const g={...base,...structuredClone({players:base.players,front:base.front,outposts:base.outposts,bases:base.bases}),
    units:[],shots:[],deaths:[],drops:[],ufx:[],nextUnitId:119};
  for(const p of g.players){
    p.resources=1000;p.turretBudget=0;
    for(const camp of p.camps)camp.production.budgetPct=0;
  }
  return g;
}
function add(g,unit,x=0,y=0,owner=1){
  const u=spawnUnit(g,owner,"aggressive",unit,{x:at.x+x,y:at.y+y});
  return Object.assign(u,{x:at.x+x,y:at.y+y,disabledUntil:1000});
}

test("cluster barrage lands in three pulses, hits moving targets only while inside and counts losses once",()=>{
  const g=fixture(),mob=[];
  for(let x=-15;x<=15;x+=6)for(let y=-15;y<=15;y+=6)mob.push(add(g,"gunner",x,y));
  const runner=add(g,"gunner",-30),late=add(g,"rocket",100),plane=add(g,"drone"),tank=add(g,"tank",30);
  const friend=add(g,"gunner",0,30,0);
  assert.equal(fireSupport(g,0,g.units,{...at,weapon:"cluster"}),"");
  assert.equal(g.players[0].resources,700);
  for(let i=0;i<24;i++)step(g);
  assert.ok(mob.every(u=>u.hp===u.maxHp));
  step(g);
  assert.ok(mob.every(u=>u.hp===u.maxHp-44));
  const hp=runner.hp;
  runner.x=at.x-90;
  while(g.tick<33)step(g);
  assert.equal(g.front.commands[0].kills,36);
  late.x=at.x+25;
  while(g.tick<80)step(g);
  assert.equal(runner.hp,hp);
  assert.ok(late.hp<=0);
  assert.ok(tank.hp>0&&tank.hp<tank.maxHp);
  assert.equal(plane.hp,plane.maxHp);
  assert.equal(friend.hp,friend.maxHp);
  assert.equal(g.front.commands[0].kills,37);
  assert.equal(g.front.commands[1].lost,37);
  assert.deepEqual(g.front.salvos,[]);
});

test("siege missile destroys clustered tanks, forts and an enemy site without hitting HQ or captured sites",()=>{
  const g=fixture();
  const targets=[add(g,"turret",-18),add(g,"baseturret",18),add(g,"tank",0,12),add(g,"tank",0,-12)];
  const infantry=add(g,"gunner",6),rim=add(g,"tank",44),outside=add(g,"tank",33,33);
  const hq=Object.assign(g.bases[1],at);
  const site=Object.assign(g.outposts[0],at,{owner:1}),flip=Object.assign(g.outposts[1],at,{owner:1});
  assert.equal(fireSupport(g,0,[],{...at,weapon:"siege"}),"");
  flip.owner=0;
  for(g.tick=1;g.tick<35;g.tick++)beforeTick(g);
  assert.ok(targets.every(u=>u.hp===u.maxHp));
  beforeTick(g);afterTick(g,()=>[]);
  assert.ok(targets.every(u=>u.hp<=0));
  assert.ok(infantry.hp>0);
  assert.ok(rim.hp>0&&rim.hp<rim.maxHp);
  assert.equal(outside.hp,outside.maxHp);
  assert.equal(site.owner,-1);
  assert.equal(site.ruinedUntil,155);
  assert.equal(flip.hp,flip.maxHp);
  assert.equal(hq.hp,hq.maxHp);
  assert.equal(blastScale(at,at,44),1);
  assert.equal(blastScale(at,outside,44),0);
});

test("field menu and simulation agree on visible contacts, funds and the shared 60s reload",()=>{
  const g=fixture(),u=add(g,"gunner",54),jet=add(g,"jet");
  const s={gridW:520,gridH:800,tick:0,seed:135,resources:1000,you:0,faction:"anthropic",
    units:[jet],outposts:g.outposts,bases:g.bases,front:api.intel(g,0)};
  const row=key=>api.fieldOrders(s,{kind:"ground",point:at},undefined,false).rows.find(r=>r.icon===key);
  assert.ok(row("cluster").blocked);
  assert.ok(fireSupport(g,0,s.units,row("cluster").action));
  s.units.push(u);
  assert.ok(!row("cluster").blocked);
  assert.ok(row("siege").blocked);
  u.x=at.x;
  s.resources=g.players[0].resources=379;
  assert.match(row("siege").blocked,/Need 1 /);
  assert.ok(fireSupport(g,0,s.units,row("siege").action));
  assert.equal(g.players[0].resources,379);
  s.resources=g.players[0].resources=1000;
  assert.equal(fireSupport(g,0,s.units,row("siege").action),"");
  assert.match(row("cluster").blocked,/60s/);
  assert.equal(api.intel(g,1).salvos[0].weapon,"siege");
  assert.match(api.intel(g,1).command.reports[0].text,/Incoming/);
  s.tick=g.tick=599;
  assert.ok(fireSupport(g,0,s.units,row("cluster").action));
  assert.equal(g.players[0].resources,620);
  s.tick=g.tick=600;
  assert.ok(!row("cluster").blocked);
  assert.equal(fireSupport(g,0,s.units,row("cluster").action),"");
  assert.equal(g.players[0].resources,320);
});

test("malformed or blind orders cannot spend credits, and save/resume preserves an inbound missile",async()=>{
  const game=api.session(732,10000,0,true,()=>{});
  await game.local({type:"chooseArmyDoctrine",id:"citadel"});
  const g=game.room.game;
  g.players[0].resources=820;
  const order={type:"fireSupport",weapon:"siege",x:144,y:144};
  await game.local(order);
  assert.equal(g.players[0].resources,820);
  g.outposts[0].owner=1;
  for(const extra of [{weapon:"constructor"},{x:-1},{x:144.2},{x:"144"},{x:520},{y:800}]){
    await game.local({...order,...extra});
    assert.equal(g.players[0].resources,820);
  }
  await game.local({...order,owner:1});
  assert.equal(g.front.salvos[0].owner,0);
  const saved=JSON.parse(JSON.stringify(api.checkpoint(game.room)));
  const restored=api.session(732,20000,0,true,()=>{},saved).room.game;
  assert.deepEqual(restored.front.salvos,g.front.salvos);
  assert.equal(restored.front.commands[0].nextSalvo,600);
  assert.equal(restored.players[0].resources,440);
  for(let i=0;i<35;i++)step(restored);
  assert.equal(restored.outposts[0].owner,-1);
});

test("bot spends on visible concentrations only, choosing the weapon by target class",()=>{
  for(const [kind,number,weapon] of [["gunner",8,"cluster"],["tank",4,"siege"],["turret",2,"siege"]]){
    const g=fixture();
    for(let i=0;i<number;i++)add(g,kind,i*3);
    g.tick=1000;
    api.review(g,0,()=>[],true);
    assert.ok(!g.front.salvos);
    g.tick=g.front.commands[0].nextReview;
    api.review(g,0,()=>g.units,true);
    assert.equal(g.front.salvos[0].weapon,weapon);
    assert.equal(g.players[0].resources,1000-WEAPONS[weapon].cost);
  }
});

test("forged artillery hits neighbors according to their own class, never double hits the primary",()=>{
  function shoot(forged){
    const g=fixture();
    const cannon=add(g,"siegeTower",0,0,0);
    cannon.disabledUntil=0;
    if(forged)cannon.forgeId="4-4";
    const direct=add(g,"tank",0,-10),neighbor=add(g,"tank",10,-10),infantry=add(g,"gunner",-10,-10);
    const friendly=add(g,"tank",0,10,0),air=add(g,"jet",9,-8),far=add(g,"tank",0,-40);
    const post=Object.assign(g.outposts[0],{x:at.x+14,y:at.y-10,owner:1});
    step(g);
    const damage=u=>u.maxHp-u.hp;
    assert.equal(g.shots[0]?.tid,direct.id);
    assert.ok(g.shots[0].hit);
    assert.equal(g.shots[0].splash,forged?24:undefined);
    assert.equal(damage(friendly)+damage(air)+damage(far),0);
    if(forged){
      assert.ok(damage(post)>0&&damage(neighbor)>0);
      assert.ok(Math.abs(damage(neighbor)-16*damage(infantry))<1e-8);
    }else assert.equal(damage(neighbor)+damage(post),0);
    return damage(direct);
  }
  assert.equal(shoot(true),shoot(false));
});

test("a forged missile intercept downs one aircraft and leaves the formation below intact",()=>{
  const g=fixture(),launcher=add(g,"nod_siege",0,0,0);
  Object.assign(launcher,{forgeId:"4-4",disabledUntil:0});
  const jet=add(g,"jet",0,-9),wing=add(g,"jet",0,-22),tank=add(g,"tank",0,-9);
  step(g);
  assert.ok(g.shots[0].hit);
  assert.equal(g.shots[0].tid,jet.id);
  assert.equal(g.shots[0].splash,undefined);
  assert.equal(jet.hp,0);
  assert.equal(wing.hp,wing.maxHp);
  assert.equal(tank.hp,tank.maxHp);
});
