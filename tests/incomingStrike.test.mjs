import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({entryPoints:["apps/web/src/incomingStrike.ts"],bundle:true,format:"esm",write:false});
const {incomingStrike}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
for(const you of [0,1]){
  const point={x:200,y:200},own={...point,hp:10,owner:you};
  const strike={...point,owner:1-you,weapon:"siege",start:100};
  const state={you,tick:100,units:[],outposts:[],front:{salvos:[strike]}};
  test("count only exposed friendly ground units, towers and sites for seat "+you,()=>{
    const tank={...own,unit:"tank"};
    const s={...state,units:[tank,{...tank,x:244,disabledUntil:220},{...tank,x:245},{...tank,x:240,y:240},
        {...tank,owner:1-you},{...tank,hp:0},{...own,unit:"baseturret"},{...own,unit:"gunship"}],
      outposts:[own,{...own,hp:0},{...own,owner:-1},{...own,owner:1-you},{...own,y:245}]};
    const info=incomingStrike(s);
    assert.equal(info.count,4);
    assert.equal(info.units,3);
    assert.equal(info.sites,1);
    assert.equal(info.seconds,"3.5");
    assert.match(info.title,/3 units and 1 outpost/);
    assert.equal(incomingStrike(state).count,0,"still warn if all targets have moved");
    assert.equal(incomingStrike({...s,tick:134}).seconds,"0.1");
    assert.equal(incomingStrike({...s,tick:135}),undefined);
  });
  test("count down to each barrage wave and clear on expiry or rewind for seat "+you,()=>{
    const front={salvos:[{...strike,owner:you},{...strike,start:40},{...strike,weapon:"cluster"}]};
    const at=tick=>incomingStrike({...state,front,tick})?.seconds;
    assert.deepEqual([99,100,124,125,132,133,140,141,190,101].map(at),
      [undefined,"2.5","0.1","0.8","0.1","0.8","0.1",undefined,undefined,"2.4"]);
    assert.equal(incomingStrike({...state,front:{}}),undefined);
    assert.equal(incomingStrike({...state,front:{salvos:[{...strike,owner:you}]}}),undefined);
  });
}
