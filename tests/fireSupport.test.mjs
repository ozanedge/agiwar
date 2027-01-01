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

test("each blast disables only surviving enemy ground targets in its radius",()=>{
  for(const weapon of ["siege","cluster"]){
    const g=fixture(),w=WEAPONS[weapon],r=w.radius;
    const inside=add(g,"gunner",r),tower=add(g,"baseturret",0,-r);
    const outside=add(g,"tank",r,1),friendly=add(g,"tank",-10,0,0),jet=add(g,"jet");
    const longer=add(g,"tank",0,r);
    for(const u of [inside,tower,outside,friendly,jet])delete u.disabledUntil;
    assert.equal(fireSupport(g,0,g.units,{...at,weapon}),"");
    for(const delay of w.impacts){
      g.tick=delay-1;beforeTick(g);
      if(delay===w.impacts[0])assert.equal(inside.disabledUntil,undefined);
      g.tick=delay;beforeTick(g);
      for(const u of [inside,tower]){
        assert.ok(u.hp>0);
        assert.equal(u.disabledUntil,g.tick+150);
      }
      for(const u of [outside,friendly,jet])assert.equal(u.disabledUntil,undefined);
      assert.equal(longer.disabledUntil,1000);
    }
  }
});

test("turrets and mobile rocket troops cannot shoot from impact until the exact recovery tick",()=>{
  for(const [weapon,unit] of [["siege","rocket"],["cluster","baseturret"]]){
    const g=fixture(),w=WEAPONS[weapon];
    // A base cannon fires every eight ticks. Align a loaded shot with recovery.
    if(unit==="baseturret")g.nextUnitId=121;
    const defender=add(g,unit),invader=add(g,"tank",8,0,0);
    delete defender.disabledUntil;
    assert.equal(fireSupport(g,0,g.units,{...at,weapon}),"");
    g.tick=w.impacts[0]-1;
    const end=w.impacts.at(-1)+150;
    while(g.tick<end-1){
      step(g);
      assert.equal(g.shots.length,0);
      assert.equal(defender.x,at.x);
      assert.equal(defender.y,at.y);
    }
    const view=api.computeVisibleState(g,0);
    const visible=view.units.find(u=>u.id===defender.id);
    assert.equal(visible.disabledUntil,end);
    const describe=()=>api.fieldOrders({...view,tick:g.tick,you:0,front:api.intel(g,0),gridW:520,gridH:800},
      {kind:"unit",point:at,id:defender.id},undefined,false);
    assert.match(describe().status,/Disabled 1s/);
    step(g);
    assert.equal(g.shots[0]?.tid,invader.id,unit+" at tick "+g.tick);
    assert.doesNotMatch(describe().status,/Disabled/);
  }
});

test("a unit ordered forward stays put through all waves and resumes on its own",()=>{
  const g=fixture(),mover=add(g,"tank");
  delete mover.disabledUntil;
  g.players[1].rally={x:at.x,y:at.y+90,until:400};
  assert.equal(fireSupport(g,0,g.units,{...at,weapon:"cluster"}),"");
  g.tick=24;
  while(g.tick<190)step(g);
  assert.deepEqual([mover.x,mover.y],[at.x,at.y]);
  while(g.tick<205)step(g);
  assert.notDeepEqual([mover.x,mover.y],[at.x,at.y]);
});

test("disabled survivors cannot intercept a raid or contest a capture until they recover",()=>{
  const g=fixture(),defender=add(g,"rocket"),invader=add(g,"gunner",8,0,0);
  delete defender.disabledUntil;
  delete invader.disabledUntil;
  const site=Object.assign(g.outposts[0],at);
  assert.equal(fireSupport(g,0,g.units,{...at,weapon:"siege"}),"");
  const flight={owner:0,origin:at,...at,start:34,end:200,stopped:false};
  g.front.flights.push(flight);
  g.tick=35;beforeTick(g);afterTick(g,()=>[]);
  assert.equal(flight.stopped,false);
  assert.equal(site.capOwner,0);
  const progress=site.capProgress;
  g.tick=185;beforeTick(g);afterTick(g,()=>[]);
  assert.ok(flight.stopped);
  assert.ok(site.capProgress<progress);
});

test("cluster barrage resolves three pulses against current positions and counts losses once",()=>{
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

test("a shortfall during order delivery reports the missing credits and leaves the launcher ready",()=>{
  for(const [weapon,short,label] of [["siege",6,"Siege missile"],["cluster",.25,"Cluster barrage"]]){
    const g=fixture(),cmd=g.front.commands[0],w=WEAPONS[weapon];
    add(g,"tank");
    const order={...at,weapon};
    const available=w.cost-short;
    g.players[0].resources=available;
    const before=structuredClone(g.front);
    const missing=Math.ceil(short);
    const result=fireSupport(g,0,g.units,order);
    assert.equal(result,label+" not launched. "+missing+(missing===1?" credit":" credits")+" short. No reload started.");
    assert.deepEqual(g.front,before);
    assert.equal(g.players[0].resources,available);
    g.players[0].resources=w.cost;
    assert.equal(fireSupport(g,0,g.units,order),"");
    assert.equal(g.players[0].resources,0);
    assert.equal(cmd.nextSalvo,g.tick+api.RELOAD_TICKS);
  }
});
