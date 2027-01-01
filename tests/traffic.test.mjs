import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./shared/units";
  export * from "./server/src/sim";
  export {session} from "./server/src/session";
  export {checkpoint} from "./server/src/index";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const map=api.newGame(42,135);
function arena(x=324,y=600){
  const g={...map,tick:0,units:[],shots:[],deaths:[],nextUnitId:10,
    passGrid:new Uint8Array(map.passGrid.length).fill(1),dynFlow:new Map(),
    ...structuredClone({front:map.front,players:map.players,outposts:map.outposts,bases:map.bases})};
  for(const player of g.players){
    player.turretBudget=0;
    for(const c of player.camps)c.production.budgetPct=0;
  }
  g.players[0].rally={x,y,until:1000};
  return g;
}
function add(g,unit,x,y,scale=1,stop=false,owner=0){
  api.spawnUnit(g,owner,"aggressive",unit,{x,y});
  const u=g.units.at(-1);
  assert.deepEqual([u.x,u.y],[x,y]);
  u.scale=scale;
  if(stop)u.disabledUntil=1000;
  return u;
}
function tick(g){
  g.shots.length=0;
  api.step(g);
  for(const u of g.units){
    if(!api.UNIT_STATS[u.unit].flying)assert.equal(g.passGrid[u.y*api.GRID_W+u.x],1,"ground unit entered impassable terrain");
    for(const v of g.units){
      if(v.id<=u.id||api.occLayerOf(u.unit)!==api.occLayerOf(v.unit))continue;
      const clearance=api.footprintOf(u.unit,u.scale)+api.footprintOf(v.unit,v.scale);
      assert.ok(Math.hypot(u.x-v.x,u.y-v.y)>=clearance,"units overlapped");
    }
  }
}

test("rear gunship moves out from behind a firing ally and joins the fight",()=>{
  const g=arena(302,600);
  const lead=add(g,"gunship",271,600,1.35);
  const rear=add(g,"gunship",260,600,1.35);
  const target=add(g,"gunner",302,600,1,true,1);
  target.hp=target.maxHp=10000;
  const fired=new Set();
  let sidestep=0;
  for(let t=0;t<25;t++){
    tick(g);
    sidestep=Math.max(sidestep,Math.abs(rear.y-600));
    for(const s of g.shots)if(s.tid===target.id)fired.add(s.ax===lead.x&&s.ay===lead.y?"lead":"rear");
  }
  assert.deepEqual([lead.x,lead.y],[271,600]);
  assert.ok(sidestep>=6);
  assert.deepEqual(fired,new Set(["lead","rear"]));
});

test("a tank can back out of a pocket and pass a friendly line on its only open side",()=>{
  const g=arena();
  // The rock face on the north side and three friendly tanks form a pocket.
  g.passGrid.fill(0,0,600*api.GRID_W);
  const mover=add(g,"tank",260,600);
  for(const [x,y] of [[266,600],[266,606],[260,606]])add(g,"tank",x,y,1,true);
  let backedOut=false,passed=false;
  for(let t=0;t<140;t++){
    tick(g);
    backedOut ||= mover.x<260;
    passed ||= mover.y>=612;
  }
  assert.ok(backedOut && passed && mover.x>280,JSON.stringify([mover.x,mover.y]));
});

test("a sealed lane queues safely, then resumes when the blocker moves",()=>{
  const g=arena();
  g.passGrid.fill(0);
  g.passGrid.fill(1,600*api.GRID_W+210,600*api.GRID_W+400);
  const u=add(g,"gunner",260,600);
  const tank=add(g,"tank",264,600,1,true);
  for(let i=0;i<15;i++)tick(g);
  assert.deepEqual([u.x,u.y],[260,600]);
  g.units=g.units.filter(o=>o!==tank);
  for(let i=0;i<18;i++)tick(g);
  assert.ok(u.x>270);
});

test("new orders interrupt a detour and a changed lane is rechecked before the next step",()=>{
  for(const redirect of [false,true]){
    const g=arena();
    const u=add(g,"mammoth",260,600,2);
    add(g,"mammoth",272,600,2,true);
    for(let i=0;i<8&&!u.detour;i++)tick(g);
    assert.ok(u.detour?.steps.length);
    const x=u.x;
    if(redirect)g.players[0].rally={x:200,y:600,until:100};
    else g.passGrid[u.detour.steps.at(-1)]=0;
    for(let i=0;i<20;i++)tick(g);
    if(redirect)assert.ok(u.x<x);
    else assert.ok(u.x>x);
  }
});

test("a column passes a parked heavy unit deterministically without stacking",()=>{
  const run=()=>{
    const g=arena();
    add(g,"mammoth",270,600,2,true);
    const column=Array.from({length:8},(_,i)=>add(g,"gunner",263-2*i,600));
    const frames=[];
    for(let i=0;i<80;i++){
      tick(g);
      frames.push(column.map(u=>[u.x,u.y]));
    }
    assert.ok(column.every(u=>u.x>280),JSON.stringify(frames.at(-1)));
    return frames;
  };
  assert.deepEqual(run(),run());
});

test("troops deep in a line of five parked heavy tanks can find either end",()=>{
  const g=arena(342,594);
  const infantry=add(g,"gunner",276,594);
  for(let i=-2;i<=2;i++)add(g,"mammoth",280,600+12*i,2,true);
  for(let i=0;i<110;i++)tick(g);
  assert.ok(infantry.x>295);
});

test("a busy first army can't starve later units of route searches",()=>{
  const g=arena(324,600);
  // Keep the first army's units in isolated pockets. They have no exit and retry.
  g.passGrid.fill(0,400*api.GRID_W);
  for(let i=0;i<144;i++){
    const x=130+4*(i%12),y=550+4*Math.floor(i/12);
    g.passGrid[y*api.GRID_W+x]=1;
    add(g,"gunner",x,y);
  }
  g.players[1].rally={x:324,y:150,until:1000};
  add(g,"mammoth",270,150,2,true,1);
  const waiting=add(g,"gunner",263,150,1,false,1);
  for(let i=0;i<70;i++)api.step(g);
  assert.ok(waiting.x>280);
});

for (const [unit,wall,otherLayer] of [
  ["gunner","mammoth","gunship"],
  ["gunship","gunship","tank"]
]) {
  test(unit+" takes a long detour around a same-layer wall at the edge",()=>{
    const g=arena(80,600);
    const mover=add(g,unit,12,600);
    // Close the straight route. The row ends are 18 cells off the axis.
    const parked=[-18,-6,6,18].map(d=>add(g,wall,19,600+d,2,true));
    add(g,otherLayer,12,600,2,true);
    let offset=0;
    for(let i=0;i<120;i++){
      tick(g);
      offset=Math.max(offset,Math.abs(mover.y-600));
      assert.ok(mover.x>=0);
    }
    assert.ok(offset>=18);
    assert.ok(mover.x>35);
    assert.deepEqual(parked.map(u=>u.x),[19,19,19,19]);
  });
}

test("a long blocked route opens after one disabled unit leaves the formation",()=>{
  const g=arena(324,600);
  g.passGrid.fill(0);
  for(let y=574;y<=626;y++)g.passGrid.fill(1,y*api.GRID_W+210,y*api.GRID_W+400);
  const mover=add(g,"gunner",260,600);
  const line=[-24,-12,0,12,24].map(d=>add(g,"mammoth",267,600+d,2,true));
  for(let i=0;i<16;i++){ tick(g); assert.ok(mover.x<267); }
  g.units=g.units.filter(u=>u!==line[2]);
  for(let i=0;i<40;i++)tick(g);
  assert.ok(mover.x>275);
});

// Reproduce a wounded formation closing all eight adjacent steps at HQ.
function jam(owner,disabled=false) {
  const g=arena(), home=g.bases[owner], away=g.bases[1-owner];
  g.players[0].rally=null;
  g.players[owner].rally={x:away.x,y:away.y,until:1000,supply:true};
  g.players[owner].camps.find(c=>c.id==="aggressive").spec.retreatHealthPct=.25;
  const recruit=add(g,"gunner",home.x,home.y,1,false,owner);
  const allies=[[2,0],[-2,0],[0,-2],[0,2]].map(([x,y])=>{
    const ally=add(g,"gunner",home.x+x,home.y+y,1,false,owner);
    ally.hp=1;
    if(disabled)ally.disabledUntil=150;
    return ally;
  });
  return {g,home,recruit,allies};
}
for(const owner of [0,1]){
  test("a recruit can leave a sealed HQ without pushing through wounded allies on side "+owner,()=>{
    const {g,home,recruit,allies}=jam(owner);
    for(let i=0;i<90;i++)tick(g);
    assert.ok((recruit.y-home.y)*(owner?1:-1)>14,"reinforcement stayed inside the pocket");
    assert.ok(allies.every(u=>u.hp===1));
    assert.ok(allies.some(u=>(u.y-home.y)*(owner?1:-1)<-4));
  });

  test("disabled allies stay in place until the full 15 seconds have elapsed on side "+owner,()=>{
    const {g,home,recruit,allies}=jam(owner,true);
    const original=allies.map(u=>[u.x,u.y]);
    for(let i=0;i<149;i++)tick(g);
    assert.deepEqual(allies.map(u=>[u.x,u.y]),original);
    assert.deepEqual([recruit.x,recruit.y],[home.x,home.y]);
    for(let i=0;i<90;i++)tick(g);
    assert.ok((recruit.y-home.y)*(owner?1:-1)>14);
  });
}
test("an open training lane needs no help from wounded allies",()=>{
  const {g,allies,recruit,home}=jam(0);
  const front=allies.find(u=>u.y<home.y);
  g.units=g.units.filter(u=>u!==front);
  const back=allies.filter(u=>u!==front);
  const original=back.map(u=>[u.x,u.y]);
  for(let i=0;i<60;i++)tick(g);
  assert.ok(recruit.y<home.y-14);
  assert.deepEqual(back.map(u=>[u.x,u.y]),original);
});
test("a saved game resumes a blocked HQ exit without losing the retreat or revealing routing state",async()=>{
  const {g,allies,recruit}=jam(1);
  const match=api.session(42,10000,0,true,()=>{});
  await match.local({type:"chooseArmyDoctrine",id:"citadel"});
  match.room.game=g;
  for(let i=0;i<60&&!allies.some(u=>u.clearingHQ);i++)tick(g);
  assert.ok(allies.some(u=>u.clearingHQ));
  const saved=JSON.parse(JSON.stringify(api.checkpoint(match.room)));
  const restored=api.session(42,10000,0,true,()=>{},saved).room.game;
  assert.ok(restored.units.some(u=>u.clearingHQ));
  assert.ok(api.computeVisibleState(restored,1).units.every(u=>!("clearingHQ" in u)));
  const positions=s=>s.units.map(u=>[u.id,u.x,u.y,u.hp,u.clearingHQ]);
  for(let i=0;i<45;i++){tick(g);tick(restored);assert.deepEqual(positions(g),positions(restored));}
  assert.ok(recruit.y>g.bases[1].y+14);
});

test("an HQ jam cannot redirect active fighters, builders or turrets",()=>{
  const {g,allies}=jam(0);
  allies[0].camp="builder";
  allies[1].hp=allies[1].maxHp;
  allies[2].unit="turret";
  allies[2].x=g.bases[0].x;
  allies[2].y=g.bases[0].y-4;
  allies[3].disabledUntil=150;
  for(let i=0;i<24;i++)tick(g);
  assert.ok(allies.every(u=>!u.clearingHQ));
});
test("retreat status follows the active threshold and stays private even in sight",()=>{
  const {g,allies}=jam(0);
  const u=allies[0];
  add(g,"gunner",u.x+7,u.y,1,false,1);
  const view=p=>api.computeVisibleState(g,p).units.find(v=>v.id===u.id);
  assert.equal(view(0).retreating,true);
  assert.ok(view(1));
  assert.equal(view(1).retreating,undefined);
  api.applyFieldOrder(g,0,"push","all",40,"push");
  assert.equal(view(0).retreating,undefined);
  api.clearFieldOrder(g,0);
  assert.equal(view(0).retreating,true);
  u.disabledUntil=g.tick+150;
  assert.equal(view(0).retreating,undefined);
  u.disabledUntil=undefined;
  u.hp=u.maxHp*.25;
  assert.equal(view(0).retreating,undefined);
  u.hp=1;
  u.camp="builder";
  assert.equal(view(0).retreating,undefined);
  for(const unit of ["turret","gunship"]){
    u.camp="aggressive";u.unit=unit;
    assert.equal(view(0).retreating,undefined);
  }
});
