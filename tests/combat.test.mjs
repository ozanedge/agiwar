import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./shared/units";
  export * from "./shared/spec";
  export * from "./server/src/sim";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const {UNIT_STATS:stats,effectiveness,targetClass}=api;
const game=api.newGame(42,135);
const classes=["infantry","armor","air"];

test("only named specialists counter two classes and no unit counters all three",()=>{
  const dual=["rocket","nod_rocket","baseturret","wraith","nod_wraith","nod_siege","nod_devourer","gunship","nod_gunship"];
  assert.deepEqual(api.UNIT_TYPES.filter(api.isSpecialist).sort(),dual.sort());
  for(const [kind,s] of Object.entries(stats)){
    const strong=classes.filter(c=>effectiveness(kind,c)>=1);
    assert.equal(strong.length,!s.dmg ? 0 : dual.includes(kind) ? 2 : 1,kind);
    assert.equal(strong.includes("air"),api.canTargetAir(kind),kind);
    if(api.firesRockets(kind))assert.ok(strong.includes("air"),kind);
    for(const c of classes)if(!strong.includes(c))assert.ok(effectiveness(kind,c)<=0.1,kind);
    if(s.flying)assert.equal(targetClass(kind),"air",kind);
    if(s.building)assert.equal(targetClass(kind),"armor",kind);
  }
  for(const kind of ["gunner","nod_flamer","rocket","nod_rocket","spore"])assert.equal(targetClass(kind),"infantry");
  for(const kind of ["tank","nod_lighttank","humvee","railwalker","turret",undefined])assert.equal(targetClass(kind),"armor");
});

test("heavy weapons sacrifice durability, including both factions' strongest cannons and rapid-fire units",()=>{
  const hp=kind=>stats[kind].maxHp*api.UNIT_HP_MULT;
  const power=kind=>stats[kind].dmg/stats[kind].attackEvery;
  for(const kind of api.UNIT_TYPES){
    if(stats[kind].dmg>=20 || power(kind)>=3)assert.ok(hp(kind)<=54,kind);
  }
  for(const line of [["mammoth","tank","siege","railwalker"],["nod_mammoth","nod_lighttank","nod_warmech","nod_siege","nod_railwalker"],
      ["titan","warmech","tesla"],["humvee","gunner","nod_flamer"],["jet","interceptor"],["nod_jet","nod_interceptor"]]){
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i];
      assert.ok(power(a)<power(b) && hp(a)>hp(b),a+" vs "+b);
    }
  }
  assert.ok(hp("rocket")<hp("gunner") && hp("nod_rocket")<hp("nod_flamer"));
});

// Stable tick-one hits. Hold terrain, upgrades, position and morale constant across targets.
function volley(shooter,...targets){
  const g={...game,tick:0,units:[],shots:[],deaths:[],nextUnitId:119,
    ...structuredClone({front:game.front,players:game.players,outposts:game.outposts,bases:game.bases})};
  g.players[0].rally={x:260,y:200,until:50};
  api.spawnUnit(g,0,"aggressive",shooter,{x:260,y:600});
  const victims=targets.map(([kind,distance=4])=>{
    const pos={x:260,y:600-distance};
    let target;
    if(kind==="hq"||kind==="site"){
      target=kind==="hq"?g.bases[1]:g.outposts[0];
      Object.assign(target,pos,{owner:1});
    } else {
      api.spawnUnit(g,1,"aggressive",kind,pos);
      target=g.units.at(-1);
      target.disabledUntil=100;
    }
    target.hp=target.maxHp=10000;
    return target;
  });
  api.step(g);
  return {shot:g.shots[0],victims};
}

test("live shots multiply infantry and armor damage, including turrets, HQs and outposts",()=>{
  const damage=(kind,target)=>{
    const {shot,victims:[v]}=volley(kind,[target]);
    assert.ok(shot?.hit,kind+" vs "+target);
    return v.maxHp-v.hp;
  };
  const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+" != "+y);
  const chip=damage("gunner","tank");
  assert.ok(chip>0 && chip<1);
  close(damage("gunner","rocket"),20*chip);
  for(const kind of ["tank","turret","site","hq"]){
    close(damage("gunner",kind),chip);
    close(damage("tank",kind),16*damage("tank","gunner"));
  }
  close(damage("rocket","tank"),13.5*damage("rocket","gunner"));
  assert.equal(volley("tank",["jet"]).shot,undefined);
});

test("pick the best counter in reach, prefer brief air windows and keep firing at nearby threats",()=>{
  for(const [kind,near,far,distance,index] of [
    ["turret","tank","gunner",9,1],["railwalker","gunner","tank",9,1],
    ["rocket","tank","jet",6,1],["tank","gunner","tank",90,0],
    ["turret","gunner","rocket",8,0],["tank","jet","gunner",4,1]
  ]){
    const {shot,victims}=volley(kind,[near,2],[far,distance]);
    assert.equal(shot?.tid,victims[index].id,kind+" vs "+near+" & "+far);
  }
});

test("each faction trains launchers by default and understands explicit counter orders",()=>{
  for(const faction of api.FACTIONS){
    const g={...game,players:structuredClone(game.players)};
    api.setFaction(g,0,faction);
    api.applyArmyDoctrine(g,0,"balanced");
    const launcher=api.FACTION_EXTRA_UNIT[faction],unit=api.FACTION_ROLE_UNIT[faction].aggressive;
    assert.deepEqual(g.players[0].camps.find(c=>c.id==="aggressive").production.mix,{[unit]:70,[launcher]:30});
    for(const order of ["train anti-air","more rocket troops","missile squads","anti-tank","AA"]){
      assert.deepEqual(api.stubMix(order,faction),{[launcher]:100},order);
    }
    assert.deepEqual(api.stubMix("attack their HQ",faction),{});
  }
});
