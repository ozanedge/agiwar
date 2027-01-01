import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({entryPoints:["apps/web/src/homeContacts.ts"],bundle:true,format:"esm",write:false});
const {homeContacts,enemyHQ}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
for(const you of [0,1]){
  const y=you?20:780;
  const enemy=(unit,patch={})=>({owner:1-you,x:260,y,hp:40,unit,...patch});
  const read=(units,tick=80)=>homeContacts({you,units,tick});
  test("HQ proximity counts visible threats for side "+you,()=>{
    const nearby=[enemy("tank",{x:171}),enemy("gunner"),enemy("wraith"),enemy("baseturret")];
    assert.deepEqual(read(nearby),{count:4,label:"4 enemies near HQ",detail:"1 infantry · 2 armor · 1 air"});
    assert.equal(read([enemy("tank",{x:170}),enemy("gunner",{y:you?110:690}),enemy("tank",{y:800-y})]),undefined);
    assert.equal(read([]),undefined);
  });
  test("HQ contacts exclude friends, scouts, air-only jets and units out of action on side "+you,()=>{
    const tank=enemy("tank",{disabledUntil:230});
    assert.equal(read([enemy("gunner",{owner:you}),enemy("drone"),enemy("firejet"),enemy("nod_firejet"),
      enemy("wraith",{repairing:true}),enemy("tank",{hp:0}),tank]),undefined);
    assert.equal(read([tank],229),undefined);
    assert.deepEqual(read([tank],230),{count:1,label:"1 enemy near HQ",detail:"1 armor"});
    assert.equal(read([tank],81),undefined,"a seek must not carry a later warning back");
  });
  test("enemy HQ readout respects sight and action state on side "+you,()=>{
    const away=800-y;
    const base={owner:1-you,x:260,y:away,hp:199.4,maxHp:500};
    const own={...base,owner:you,y};
    const ally=(unit,patch={})=>enemy(unit,{owner:you,y:away,...patch});
    const units=[ally("tank"),ally("gunner",{x:349}),ally("wraith"),ally("tank",{x:350}),
      ally("gunner",{disabledUntil:100}),ally("firejet"),ally("tank",{hp:0}),
      ally("wraith",{repairing:true}),enemy("gunner",{y:away})];
    const view=(bases,tick=80)=>enemyHQ({bases,you,tick,units});
    assert.equal(view([own]),undefined);
    assert.equal(view([{...base,hp:0},own]),undefined);
    assert.deepEqual(view([base,own]),{percent:40,hp:200,maxHp:500,count:3});
    assert.equal(view([own,base],100).count,4);
    assert.equal(view([{...base,hp:.01}]).percent,1);
    assert.equal(view([base],79).count,3,"a replay does not retain the later count");
    assert.equal(view([own]),undefined,"no stale HP after fog returns");
  });
}
