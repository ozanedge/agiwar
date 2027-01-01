import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./shared/units";
  export * from "./server/src/sim";
  export {strike,beforeTick} from "./server/src/campaign";
  export {raidRisk,raidDefense,incomingRaid} from "./apps/web/src/raidRisk";
  export {RAID_TICKS,hq} from "./shared/front";
  export {flightHeight} from "./apps/web/src/weapons";
  export {recordImpact} from "./apps/web/src/warfx";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const {UNIT_STATS,flightHeight}=api;
const types=Object.keys(UNIT_STATS);
const aircraft=types.filter(t=>UNIT_STATS[t].flying);
const launchers=types.filter(api.firesRockets);
const game=api.newGame(42,135);

function duel(kind,target,id=38,distance=4,slowMult=1){
  // Tick one uses a deterministic accuracy roll of .003 for id 38, .998 for id 87.
  const g={...game,tick:0,units:[],shots:[],deaths:[],nextUnitId:id,
    ...structuredClone({front:game.front,players:game.players,outposts:game.outposts,bases:game.bases})};
  g.players[0].rally={x:260,y:200,until:50};
  g.players[1].invest={...g.players[1].invest,armor:50,hp:50};
  api.spawnUnit(g,0,"aggressive",kind,{x:260,y:600});
  api.spawnUnit(g,1,"aggressive",target,{x:260,y:600-distance});
  const [source,victim]=g.units;
  source.slowMult=slowMult;
  victim.disabledUntil=100;
  victim.hp=victim.maxHp=10000;
  api.step(g);
  return {g,source,victim,shot:g.shots[0]};
}

test("each rocket, missile and MLRS launcher locks and downs every airborne class in one direct hit",()=>{
  assert.equal(aircraft.length,15);
  assert.deepEqual(launchers.slice().sort(),[
    "rocket","nod_rocket","nod_bike","nod_spitter","spore","nod_spore","nod_devourer","nod_siege",
    "jet","interceptor","wraith","firejet","dronewing","nod_jet","nod_interceptor","nod_wraith","nod_firejet"
  ].sort());
  for(const kind of launchers)for(const target of aircraft){
    const label=kind+" vs "+target;
    const {g,shot,victim}=duel(kind,target);
    assert.equal(shot?.tid,victim.id,label);
    assert.equal(shot.hit,true,label);
    assert.equal(shot.airTarget,target,label);
    assert.equal(victim.hp,0,label);
    assert.ok(!g.units.includes(victim),label);
    assert.deepEqual(g.deaths.map(d=>d.id),[victim.id],label);
    const marks=[];
    api.recordImpact({...g,front:{...g.front,command:g.front.commands[0]}},marks,0);
    assert.equal(marks[0].lift,flightHeight(target),label);
    assert.ok(marks[0].lift>=68,label);
  }
});

test("misses do no damage, reloads block repeat launches, ground combat and ordinary guns keep damage rules",()=>{
  for(const kind of launchers){
    const {g,source,victim,shot}=duel(kind,"nod_dronewing",87);
    assert.equal(shot?.hit,false,kind);
    assert.equal(victim.hp,victim.maxHp,kind);
    assert.equal(source.rocketReadyAt,g.tick+UNIT_STATS[kind].attackEvery);
    api.step(g);
    assert.equal(g.shots.length,1,kind);
    const land=duel(kind,"tank");
    if(UNIT_STATS[kind].airOnly)assert.equal(land.shot,undefined);
    else {
      assert.ok(land.shot?.hit,kind);
      assert.ok(land.victim.hp>0&&land.victim.hp<land.victim.maxHp,kind);
    }
  }
  assert.equal(duel("rocket","jet",38,80).shot,undefined);
  assert.equal(duel("gunner","jet").shot,undefined);
  const gun=duel("gunship","gunship",119);
  assert.ok(gun.shot?.hit && gun.victim.hp>0 && gun.victim.hp<gun.victim.maxHp);
  assert.equal(api.canTargetAir("drone"),false);
});

test("aircraft have twice their former cruise speed and at most quarter health at every size",()=>{
  // Baselines are [health before global HP scaling, ticks per coarse cell].
  const old={drone:[10,2],jet:[45,1],interceptor:[38,.67],wraith:[55,2],gunship:[130,3],dronewing:[14,2],
    firejet:[60,3],singularity:[120,9],nod_jet:[36,1],nod_interceptor:[30,1],nod_wraith:[44,2],
    nod_gunship:[104,3],nod_dronewing:[320,5],nod_firejet:[48,3],nod_singularity:[96,8]};
  const lightened={wraith:9,firejet:8,singularity:24,nod_wraith:7,nod_dronewing:17,nod_firejet:7,nod_singularity:20};
  for(const kind of aircraft){
    const [hp,period]=old[kind];
    assert.equal(UNIT_STATS[kind].maxHp,lightened[kind]??hp/4,kind);
    assert.ok(UNIT_STATS[kind].maxHp<=hp/4,kind);
    assert.equal(UNIT_STATS[kind].moveEvery,period/2,kind);
  }
  const {source}=duel("jet","tank",38,120);
  const baseline=duel("jet","tank",38,120,2).source;
  // Both fighters experience the same morale slowdown and fractional cell rounding.
  assert.ok(600-source.y >= 2*(600-baseline.y) && baseline.y<600);
  assert.equal(source.maxHp,23);
  assert.equal(flightHeight("tank"),0);
});

test("all launcher types also intercept strategic raids without bomb damage",()=>{
  for(const kind of launchers){
    const g={...game,...structuredClone({players:game.players,outposts:game.outposts,front:game.front}),units:[]};
    g.players[0].resources=500;
    const post=g.outposts[0];
    post.owner=1;post.hp=post.maxHp;
    assert.equal(api.strike(g,0,0),"");
    const f=g.front.flights[0];
    g.units.push({unit:kind,owner:1,hp:1,x:(post.x+f.origin.x)/2,y:(post.y+f.origin.y)/2});
    const defender={you:1,tick:0,front:g.front,...api.computeVisibleState(g,1)};
    assert.equal(api.raidDefense(defender,post).covered,true,kind);
    assert.equal(api.incomingRaid(defender).seconds,"4.0");
    for(g.tick=1;g.tick<=40;g.tick++)api.beforeTick(g);
    assert.equal(f.battery?.unit,kind);
    assert.ok(f.stopped);
    assert.equal(g.front.flights.length,0);
    assert.equal(post.hp,post.maxHp);
  }
});

test("public radar forecasts match bomber interception across all targets and both starts",()=>{
  for(const you of [0,1])for(const mask of [0,1,2,3])for(let i=0;i<game.outposts.length;i++){
    const g={...game,tick:0,units:[],...structuredClone({players:game.players,outposts:game.outposts,front:game.front})};
    const radars=g.outposts.filter(a=>a.facility==="Radar");
    assert.equal(radars.length,2);
    radars.forEach((a,j)=>Object.assign(a,{owner:1-you,linked:!!(mask&(1<<j))}));
    g.players[you].resources=500;
    const post=g.outposts[i];
    post.owner=1-you;
    const cover=api.raidDefense({you:1-you,tick:g.tick,front:g.front,...api.computeVisibleState(g,1-you)},post);
    const hint=api.raidRisk({you,tick:g.tick,...api.computeVisibleState(g,you)},g.outposts[i]);
    assert.equal(api.strike(g,you,i),"");
    const f=g.front.flights[0];
    for(g.tick=1;g.tick<=api.RAID_TICKS;g.tick++)api.beforeTick(g);
    assert.equal(cover.covered,f.stopped,"defender sees current radar coverage");
    assert.equal(!!hint,f.stopped,`seat ${you} radar ${mask} target ${i}`);
  }
});

test("a hidden flak tower can still stop a raid without being exposed by the warning",()=>{
  for(const you of [0,1]){
    const g={...game,tick:0,units:[],...structuredClone({players:game.players,outposts:game.outposts,front:game.front})};
    const idx=you?7:0,post=g.outposts[idx],home=api.hq(you);
    g.players[you].resources=500;
    g.units.push({unit:"flakTower",owner:1-you,hp:10,id:1,x:(post.x+home.x)/2,y:(post.y+home.y)/2});
    const view=api.computeVisibleState(g,you);
    assert.equal(view.units.length,0);
    assert.equal(api.raidRisk({you,tick:g.tick,...view},post),undefined);
    assert.equal(api.strike(g,you,idx),"");
    const f=g.front.flights[0];
    for(g.tick=1;g.tick<=api.RAID_TICKS;g.tick++)api.beforeTick(g);
    assert.equal(f.battery?.unit,"flakTower");
  }
});

test("an inbound bomber can only be stopped on the remaining route",()=>{
  for(const you of [0,1]){
    const outposts=structuredClone(game.outposts),site=outposts[you?0:7];
    site.owner=you;
    const origin=api.hq(1-you),flight={origin,owner:1-you,x:site.x,y:site.y,start:10,end:50,stopped:false};
    const guard={unit:"rocket",hp:1,owner:you,...origin};
    const view={you,tick:10,units:[guard],outposts,front:{flights:[flight]}};
    const cover=()=>api.raidDefense(view,site);
    const alert=()=>api.incomingRaid(view);
    assert.equal(cover().covered,true);
    view.tick=35;
    assert.equal(cover().covered,false,"bomber has passed this launcher");
    assert.equal(alert().seconds,"1.5");
    Object.assign(guard,{x:site.x,y:site.y,disabledUntil:51});
    assert.equal(cover().covered,false);
    guard.disabledUntil=50;
    assert.equal(cover().covered,true,"recovers on the final flight tick");
    guard.hp=0;
    assert.equal(cover().covered,false);
    guard.hp=1;guard.owner=1-you;
    assert.equal(cover().covered,false,"enemy fire cannot intercept its own bomber");
    for(const tick of [9,50,53]){
      view.tick=tick;
      assert.equal(alert(),undefined);
    }
    view.tick=49;
    assert.equal(alert().seconds,"0.1");
    for(const change of [{owner:you},{shell:true},{stopped:true}]){
      view.front.flights=[{...flight,...change}];
      assert.equal(alert(),undefined);
    }
    view.front.flights=[flight];
    site.owner=-1;
    assert.equal(alert(),undefined);
    assert.equal(cover(),undefined);
  }
});

test("neutral bomber warning matches ground damage on the open square including its corners",()=>{
  for(const you of [0,1]){
    const g={...game,tick:0,...structuredClone({players:game.players,outposts:game.outposts,front:game.front})};
    const site=g.outposts[3];
    site.owner=-1;
    const unit=(name,x,y)=>({unit:name,x:site.x+x,y:site.y+y,hp:200,owner:you,disabledUntil:100});
    const inside=unit("gunner",53,53),edge=unit("gunner",54,0),tower=unit("turret",-53,-53);
    const plane=unit("gunship",0,0),dead={...unit("gunner",0,0),hp:0},enemy={...unit("gunner",0,0),owner:1-you};
    g.units=[inside,edge,tower,plane,dead,enemy];
    g.players[1-you].resources=500;
    assert.equal(api.strike(g,1-you,3),"");
    const view={you,tick:0,front:g.front,outposts:g.outposts,units:g.units};
    const alert=()=>api.incomingRaid(view);
    assert.equal(alert().units,2);
    assert.equal(alert().seconds,"4.0");
    view.units=[plane,edge,dead,enemy];
    assert.equal(alert(),undefined);
    site.owner=you;
    assert.equal(alert().units,0);
    site.owner=1-you;
    assert.equal(alert(),undefined);
    view.units=[tower];
    assert.equal(alert().units,1,"ownership change does not protect troops");
    for(g.tick=1;g.tick<=40;g.tick++)api.beforeTick(g);
    assert.ok(inside.hp<200&&tower.hp<200);
    assert.deepEqual([edge.hp,plane.hp,enemy.hp],[200,200,200]);
    assert.equal(alert(),undefined);
  }
});
