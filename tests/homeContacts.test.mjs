import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({entryPoints:["apps/web/src/homeContacts.ts"],bundle:true,format:"esm",write:false});
const {homeContacts}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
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
}
