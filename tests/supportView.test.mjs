import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:
  "export {supportView} from './apps/web/src/supportView'; export {fieldOrders} from './apps/web/src/fieldOrders';"},
  bundle:true,format:"esm",write:false});
const {supportView,fieldOrders}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
const base={faction:"anthropic",armyDoctrine:"ironclad",seed:1,tick:500,resources:400,units:[],outposts:[],front:{command:{}},gridW:520,gridH:800,bases:[]};

test("launcher readiness follows shared cooldown and each credit threshold",()=>{
  const status=(resources,nextSalvo)=>supportView({...base,you:0,resources,front:{command:{nextSalvo}}});
  assert.equal(status(300,1100).status,"60s");
  assert.equal(status(380,501).status,"1s");
  assert.equal(status(380,500).status,"Ready");
  assert.equal(status(299).status,"Need 1");
  assert.equal(status(300).status,"Barrage");
  assert.match(status(379).detail,/1 more credit for siege/);
});

for(const you of [0,1]){
  const enemy={unit:"tank",owner:1-you,x:240,y:290,hp:20};
  test("support centers a spotted group using the field menu radius for seat "+you,()=>{
    const units=[{...enemy,x:25},enemy,{...enemy,unit:"gunner",disabledUntil:550,x:304},
      {...enemy,unit:"gunship"},{...enemy,unit:"turret",x:239}];
    const s={...base,units,you,outposts:[{...enemy,x:176}]};
    const {group}=supportView(s);
    assert.deepEqual(group,{x:240,y:290,count:4});
    const model=fieldOrders(s,{kind:"ground",point:group},undefined,false);
    assert.match(model.rows.find(r=>r.icon==="cluster").hint,/^4 in zone/);
    assert.match(model.rows.find(r=>r.icon==="siege").hint,/^2 in zone/);
  });
  test("fog clears the group and public hostile sites remain eligible for seat "+you,()=>{
    const s={...base,you,units:[enemy,{...enemy,owner:you},{...enemy,unit:"gunship"},{...enemy,hp:0}],
      outposts:[{...enemy,owner:you},{...enemy,owner:-1},{...enemy,hp:0}]};
    assert.equal(supportView(s).group.count,1);
    const fog={...s,units:s.units.slice(1)};
    assert.equal(supportView(fog).group,undefined);
    assert.deepEqual(supportView({...fog,outposts:[{...enemy,x:310}]}).group,{x:310,y:290,count:1});
  });
}
