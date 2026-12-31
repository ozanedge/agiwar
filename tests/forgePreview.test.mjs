import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./shared/units";
  export * from "./shared/ultimates";
  export * from "./apps/web/src/unitProjection";
  export {newGame, setFaction, forgeUltimate, step} from "./server/src/sim";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const assets="apps/web/public/units/";
const read=id=>JSON.parse(readFileSync(assets+id+".json","utf8"));

test("each preview matches the faction, number and scale of units actually forged",()=>{
  const game=api.newGame(42,135);
  assert.equal(api.ALL_ULTIMATES.length,15);
  for(const faction of api.FACTIONS)for(const ult of api.ALL_ULTIMATES){
    const [a,b]=ult.pair;
    const reversed=api.ultimateFor(b,a);
    const {unit,count,scale}=api.resolveSpawn(reversed.effect,faction);
    const g={...game,units:[],shots:[],deaths:[],
      ...structuredClone({players:game.players,front:game.front,bases:game.bases,outposts:game.outposts})};
    api.setFaction(g,0,faction);
    assert.equal(api.factionOfUnit(unit),faction);
    assert.equal(api.formation(count).length,count,unit);
    assert.ok(api.forgeUltimate(g,0,a,b));
    api.step(g);
    const spawned=g.units.filter(u=>u.owner===0&&u.scale!=null);
    assert.equal(spawned.length,count,unit);
    assert.ok(spawned.every(u=>u.unit===unit&&u.scale===scale),unit);
    assert.equal(g.players[0].ultimates[0].nextFire,g.tick+ult.intervalSec*10);
  }
  const swarm=api.ultimateFor(0,3).effect;
  assert.equal(api.resolveSpawn(swarm,"anthropic").count,5);
  assert.equal(api.resolveSpawn(swarm,"openai").count,1);
});

test("all preview directions and animation frames fit the stage using the shipped model sheets",()=>{
  const {types}=read("manifest");
  for(const faction of api.FACTIONS)for(const ult of api.ALL_ULTIMATES){
    const {unit,count}=api.resolveSpawn(ult.effect,faction);
    assert.ok(types.includes(unit),unit);
    const j=read(unit);
    assert.equal(j.dirs,32,unit);
    assert.equal(j.f.length,j.frames*j.dirs,unit);
    const fit=api.modelBounds(j);
    for(const f of j.f){
      assert.ok(existsSync(assets+j.pages[f.page]),unit);
      for(const [x,y,size] of api.formation(count)){
        const left=x+size*(fit.x+f.tx*fit.scale-160),top=y+size*(fit.y+f.ty*fit.scale-100);
        const bob=j.flyer?3*size:0;
        assert.ok(left>=0 && left+f.w*fit.scale*size<=320,unit);
        assert.ok(top>=bob && top+f.h*fit.scale*size<=200-bob,unit);
      }
    }
  }
});

test("ultimate tanks remain larger than regular tanks without dwarfing them",()=>{
  const width=unit=>{
    const model=read(unit);
    return Math.max(...model.f.map(f=>f.w))/model.res;
  };
  for(const faction of api.FACTIONS){
    const regular=api.FACTION_ROLE_UNIT[faction].defensive;
    for(const pair of ["1-1","1-4"]){
      const {unit,scale}=api.resolveSpawn(api.ULTIMATES[pair].effect,faction);
      // Unit geometry and the parent container both use the spawn scale.
      const ratio=width(unit)*scale**2/width(regular);
      assert.ok(ratio>=1.5 && ratio<=2.1,unit+" relative width "+ratio);
    }
  }
});
