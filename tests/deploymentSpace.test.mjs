import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./apps/web/src/deployment";
  export {ALL_ULTIMATES} from "./shared/ultimates";
  export {ARMIES} from "./shared/doctrine";
  export {forgePlan} from "./shared/armory";
  export {CAP} from "./shared/front";
  export {newGame,applyArmyDoctrine,forgeUltimate,step} from "./server/src/sim";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const {CAP,waveSpace,waveHeading,forceSummary}=api;

for(const you of [0,1])test("only own units occupy slots, including disabled units and buildings on side "+you,()=>{
  const unit={owner:you,hp:10,unit:"nod_bike"};
  const s={you,front:{strength:3,command:{lost:9},isolated:1},units:[
    unit,{...unit,unit:"flakTower"},{...unit,unit:"tank",disabledUntil:600},
    {...unit,owner:1-you,unit:"baseturret"}
  ]};
  assert.equal(forceSummary(s),"3/"+CAP+" deployed · 2 mobile · 1 defense · 1 isolated · 9 lost");
  s.units[0]={...unit,unit:"railTower"};
  assert.match(forceSummary(s),/1 mobile · 2 defenses/);
});

test("current room tracks the selected recipe across all four armies",()=>{
  for(const army of api.ARMIES)for(const ult of api.ALL_ULTIMATES){
    const {count}=api.forgePlan(ult.id,army.id,army.roster);
    for(let free=0;free<=count;free++){
      const text=waveSpace(CAP-free,count);
      if(free===count)assert.equal(text,"");
      else {
        if(free)assert.ok(text.includes(free+" of "+count));
        else assert.match(text,/Army full/);
        assert.match(text,/both cards/);
      }
    }
  }
});

test("active wave heading handles no waves, partial room, full capacity and replay seeks",()=>{
  assert.equal(waveHeading(CAP,0),"Active Ultimates");
  assert.equal(waveHeading(CAP-1,1),"Active Ultimates");
  assert.equal(waveHeading(CAP-1,2),"Waves · 1 slot free");
  assert.equal(waveHeading(CAP-3,7),"Waves · 3 slots free");
  assert.equal(waveHeading(CAP,7),"Waves · Army full");
  assert.equal(waveHeading(CAP-7,7),"Active Ultimates");
});

test("a real capped wave spends both cards, deploys only what fits and schedules another wave",()=>{
  for(const free of [0,1,2]){
    const g=api.newGame(732,135);
    api.applyArmyDoctrine(g,0,"citadel");
    const template=g.units.find(u=>u.owner===0);
    g.units=Array.from({length:CAP-free},(_,i)=>({...template,id:i+1,disabledUntil:500}));
    g.nextUnitId=CAP+1;
    const me=g.players[0],before=me.artifacts[0];
    const size=api.forgePlan("0-0","citadel",me.faction).count;
    assert.equal(size,2);
    assert.equal(!!waveSpace(g.units.length,size),free<size);
    assert.ok(api.forgeUltimate(g,0,0,0));
    assert.equal(me.artifacts[0],before-2);
    api.step(g);
    assert.equal(g.units.filter(u=>u.owner===0&&u.forgeId==="0-0").length,free);
    assert.ok(me.ultimates[0].nextFire>g.tick);
  }
});
