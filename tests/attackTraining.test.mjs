import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./apps/web/src/attackTraining";
  export {ARMIES,unitCost} from "./shared/doctrine";
  export {trainableFor,UNIT_STATS} from "./shared/units";
  export {stubMix} from "./shared/spec";`},
  bundle:true,loader:{".css":"empty"},format:"esm",write:false});
const {attackTraining,attackChanges,orderLabel,ARMIES,unitCost,trainableFor,UNIT_STATS,stubMix}=
  await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

for(const {id,roster,attackMix} of ARMIES){
  test(id+" training orders stay within the player's Attack roster",()=>{
    const allowed=trainableFor(roster);
    for(const order of ["Train rockets","Train tanks","Train infantry and rockets","Train tanks and rockets"]){
      const requested=stubMix(order,roster);
      const mix={...attackMix};
      for(const msg of attackChanges(roster,mix,requested)){
        assert.equal(msg.camp,"aggressive");
        assert.equal(msg.type,"setMix");
        assert.ok(allowed.includes(msg.unit));
        mix[msg.unit]=msg.weight;
        assert.ok(allowed.some(u=>mix[u]>0),"never empty the camp between messages");
      }
      for(const u of allowed)assert.equal(mix[u]||0,requested[u]||0);
    }
    for(const invalid of [attackMix,{}, {tank:-1},{tank:0},{tank:101},{gunner:1.5},{gunner:NaN},{siegeTower:50}, {gunner:50,nod_flamer:50}]){
      assert.deepEqual(attackChanges(roster,attackMix,invalid),[]);
    }
  });
}

test("the staff label distinguishes all-camp training, budgets and field maneuvers",()=>{
  const label=text=>orderLabel(text,"anthropic").label;
  assert.equal(label("Train rockets"),"Train in all camps");
  assert.equal(label("Train tanks\nSave income"),"Relay order");
  assert.equal(label("Flank west with tanks and attack HQ"),"Move forces");
  assert.equal(label("Attack HQ and train tanks"),"Train in all camps");
  assert.equal(label(""),"Relay order");
});

class Element{
  nodes=new Map();
  children=[];
  querySelector(key){
    if(!this.nodes.has(key))this.nodes.set(key,new Element());
    return this.nodes.get(key);
  }
  appendChild(el){this.children.push(el);}
  replaceChildren(){this.children=[];}
  setAttribute(k,v){this[k]=v;}
  showModal(){this.open=true;}
  close(){this.open=false;}
  click(){if(!this.disabled)this.onclick();}
}

test("dialog previews cost and split, handles cancel, default, stale orders and end of battle",t=>{
  const old=globalThis.document;
  t.after(()=>{globalThis.document=old;});
  globalThis.document={body:new Element(),createElement:()=>new Element()};
  const army=ARMIES.find(a=>a.id==="ember");
  const [flamer,,tank,,rocket]=trainableFor(army.roster);
  const snapshot={state:{faction:army.roster,armyDoctrine:army.id},attack:{mix:{...army.attackMix},budgetPct:44}};
  const button=new Element(),sent=[];
  const finish=attackTraining(button,()=>snapshot,cmd=>sent.push(cmd));
  const dialog=document.body.children[0];
  const part=k=>dialog.querySelector(".training-"+k);
  const row=i=>part("options").children[i];
  const apply=part("apply");
  button.click();
  assert.ok(apply.disabled);
  assert.equal(row(0).querySelector("strong").textContent,UNIT_STATS[flamer].label);
  assert.ok(row(0).querySelector("small").textContent.endsWith(unitCost(flamer,army.id)+" credits"));
  assert.match(row(0).querySelector("b").textContent,/70%/);
  row(0).click();row(4).click();
  assert.ok(apply.disabled);
  row(2).click();
  assert.match(row(2).querySelector("b").textContent,/100%/);
  part("cancel").click();
  assert.deepEqual(sent,[]);
  button.click();row(0).click();row(2).click();
  assert.match(row(4).querySelector("b").textContent,/50%/);
  apply.click();
  assert.equal(dialog.open,false);
  assert.deepEqual(sent,attackChanges(army.roster,army.attackMix,{[rocket]:100,[tank]:100}));
  sent.length=0;
  snapshot.attack.mix={[tank]:100};
  button.click();part("reset").click();apply.click();
  assert.deepEqual(sent,attackChanges(army.roster,{[tank]:100},army.attackMix));
  sent.length=0;
  button.click();row(0).click();
  snapshot.attack.mix={[rocket]:100};
  apply.click();
  assert.match(part("status").textContent,/Orders changed/);
  assert.equal(dialog.open,true);
  finish();
  assert.equal(dialog.open,false);
  assert.deepEqual(sent,[]);
});
