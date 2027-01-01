import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./apps/web/src/attackTraining";
  export {ARMIES,unitCost} from "./shared/doctrine";
  export {trainableFor,UNIT_STATS} from "./shared/units";
  export {stubMix} from "./shared/spec";`},
  bundle:true,loader:{".css":"empty"},format:"esm",write:false});
const {attackTraining,attackChanges,splitPair,trainingContacts,trainingRate,cycleSeconds,orderLabel,ARMIES,unitCost,trainableFor,UNIT_STATS,stubMix}=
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

const economy={incomePerSec:20,bonuses:{income:1},front:{strength:20},outposts:[],queuedInvest:null};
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
  const snapshot={state:{...economy,faction:army.roster,armyDoctrine:army.id,units:[],you:0},attack:{mix:{...army.attackMix},budgetPct:44}};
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
  finish.close();
  assert.equal(dialog.open,false);
  assert.deepEqual(sent,[]);
});

test("Ironclad can change the rocket share without dropping tanks or emptying Attack",()=>{
  const army=ARMIES.find(a=>a.id==="ironclad");
  const before=Object.freeze({...army.attackMix});
  const split=splitPair(before,"gunner","rocket");
  assert.equal(split.initial,25);
  assert.equal(split.available,65);
  for(const value of [0,65,70,-1,25,0.1,NaN])assert.equal(split.adjust(value),before);
  assert.equal(splitPair(before,"tank","tank"),undefined);
  assert.equal(splitPair(before,"gunner","drone"),undefined);
  assert.deepEqual(split.adjust(50),{gunner:15,rocket:50,tank:35});
  assert.deepEqual(attackChanges(army.roster,before,split.adjust(50)),[
    {type:"setMix",camp:"aggressive",unit:"rocket",weight:50},
    {type:"setMix",camp:"aggressive",unit:"gunner",weight:15},
  ]);
});

test("all army rosters can tune any active pair without changing the chosen units",()=>{
  for(const {roster} of ARMIES){
    const all=trainableFor(roster);
    for(let mask=1;mask<1<<all.length;mask++){
      const chosen=all.filter((_,i)=>mask&(1<<i));
      const mix=Object.freeze(Object.fromEntries(chosen.map(u=>[u,100])));
      for(const [i,left] of chosen.entries())for(const right of chosen.slice(i+1)){
        const split=splitPair(mix,left,right);
        assert.equal(split.adjust(split.initial),mix);
        for(const n of [1,split.available-1]){
          const tuned=split.adjust(n);
          assert.equal(Object.values(tuned).reduce((a,b)=>a+b),100);
          assert.equal(tuned[right],n);
          assert.equal(tuned[left],split.available-n);
          assert.equal(Object.keys(tuned).length,chosen.length);
          assert.ok(chosen.every(u=>tuned[u]>0));
          assert.ok(attackChanges(roster,mix,tuned).every(a=>chosen.includes(a.unit)&&a.camp==="aggressive"));
        }
      }
    }
  }
});

test("training separates visible enemy classes and counts only friendly retreats on each seat",()=>{
  for(const you of [0,1]){
    const unit=(owner,unit,extra={})=>({owner,unit,hp:20,...extra});
    const enemy=(type,extra)=>unit(1-you,type,extra);
    const units=[
      unit(you,"nod_flamer",{retreating:true}),unit(you,"nod_turret"),
      unit(you,"tank",{disabledUntil:500}), unit(you,"rocket",{hp:0,retreating:true}),
      enemy("gunship"),enemy("rocket"),enemy("nod_rocket",{disabledUntil:30}),
      enemy("gunner",{retreating:true}),enemy("flakTower"),enemy("tank"),enemy("drone",{hp:0}),
      unit(-1,"humvee")
    ];
    assert.deepEqual(trainingContacts({units,you}),{infantry:3,armor:2,air:1,rocketTeams:2,mobile:2,retreating:1});
    assert.deepEqual(trainingContacts({units:[],you}),{infantry:0,armor:0,air:0,rocketTeams:0,mobile:0,retreating:0});
  }
});

test("receiving new sightings preserves a pending split, supports pair changes and blocks stale submission",t=>{
  const old=globalThis.document;
  t.after(()=>{globalThis.document=old;});
  globalThis.document={body:new Element(),createElement:()=>new Element()};
  const army=ARMIES.find(a=>a.id==="ironclad");
  const state={...economy,faction:army.roster,armyDoctrine:army.id,units:[],you:1};
  const snapshot={state,attack:{mix:{...army.attackMix},budgetPct:36}};
  const button=new Element(),sent=[];
  const panel=attackTraining(button,()=>snapshot,cmd=>sent.push(cmd));
  const dialog=document.body.children[0],part=k=>dialog.querySelector(".training-"+k);
  button.click();
  const selector=part("pair"),slider=part("slider");
  assert.equal(selector.children.length,3);
  assert.equal(selector.hidden,false);
  assert.equal(slider.max,"64");
  assert.equal(slider.value,"25");
  slider.valueAsNumber=50;
  slider.oninput();
  assert.match(slider["aria-valuetext"],/15%.*50%/);
  assert.equal(part("apply").disabled,false);
  panel.update({...state,you:1,units:[{owner:0,unit:"nod_rocket",hp:9}]});
  assert.equal(part("infantry").textContent,"1");
  assert.equal(part("teams").textContent,"1 rocket team");
  panel.update(state);
  assert.equal(part("infantry").textContent,"0");
  assert.equal(part("teams").textContent,"0 rocket teams");
  assert.match(slider["aria-valuetext"],/15%.*50%/);
  selector.value="0";
  selector.onchange();
  assert.equal(slider.max,"49");
  slider.valueAsNumber=30;
  slider.oninput();
  part("apply").click();
  assert.deepEqual(sent,attackChanges(army.roster,army.attackMix,{gunner:20,tank:30,rocket:50}));
  sent.length=0;
  button.click();
  slider.valueAsNumber=50;
  slider.oninput();
  part("reset").click();
  assert.equal(slider.value,"25");
  assert.ok(part("apply").disabled);
  slider.valueAsNumber=45;
  slider.oninput();
  snapshot.attack.budgetPct=40;
  part("apply").click();
  assert.ok(part("apply").disabled);
  assert.match(part("status").textContent,/Orders changed/);
  panel.close();
  assert.deepEqual(sent,[]);
});

test("Attack cycle uses the training budget, unit cost and only friendly linked factories",()=>{
  const factory={owner:0,facility:"Factory",linked:true};
  const state={...economy,you:0,outposts:[factory,{...factory,owner:1},{...factory,linked:false},{...factory,facility:"Oil"}]};
  const rate=trainingRate(state);
  assert.equal(rate,24);
  assert.equal(trainingRate({...state,incomePerSec:32,bonuses:{income:1.6}}),rate);
  assert.equal(trainingRate({...state,outposts:[factory,factory]}),28);
  assert.equal(cycleSeconds(rate,90,0,1),null);
  assert.equal(cycleSeconds(rate,90,20,0),null);
  for(const [army,expected] of [["ember",45.5],["ironclad",84.9],["kestrel",95.5],["citadel",113.6]]){
    const a=ARMIES.find(x=>x.id===army);
    const cost=unitCost(trainableFor(a.roster)[4],army);
    assert.equal(cycleSeconds(rate,cost,a.budget.aggressive,.15),expected);
  }
});

test("rate changes and pauses preserve the current draft and stale warning",t=>{
  const old=globalThis.document;
  t.after(()=>{globalThis.document=old;});
  globalThis.document={body:new Element(),createElement:()=>new Element()};
  const army=ARMIES.find(a=>a.id==="citadel");
  const state={...economy,armyDoctrine:army.id,faction:army.roster,units:[],you:0};
  const snapshot={state,attack:{budgetPct:22,mix:{...army.attackMix}}};
  const button=new Element(),sent=[];
  const panel=attackTraining(button,()=>snapshot,cmd=>sent.push(cmd));
  const part=k=>document.body.children[0].querySelector(".training-"+k);
  const label=()=>part("options").children[4].querySelector("b").textContent;
  button.click();
  const slider=part("slider");
  slider.valueAsNumber=1;
  slider.oninput();
  assert.match(label(),/1%\n~1 per 34m 6s/);
  slider.valueAsNumber=15;
  slider.oninput();
  assert.match(label(),/15%\n~1 per 2m 16s/);
  panel.update({...state,outposts:[{owner:0,linked:true,facility:"Factory"}]});
  assert.match(label(),/15%\n~1 per 114s/);
  panel.update({...state,queuedInvest:"hp"});
  assert.match(part("status").textContent,/Saving for research/);
  panel.update({...state,front:{strength:180}});
  assert.match(part("status").textContent,/Army full/);
  panel.update(state);
  assert.match(part("status").textContent,/Estimated/);
  snapshot.attack.budgetPct=15;
  part("apply").click();
  panel.update({...state,queuedInvest:"hp"});
  slider.oninput();
  assert.equal(part("apply").disabled,true);
  assert.match(part("status").textContent,/Orders changed/);
  assert.deepEqual(sent,[]);
  panel.close();
});
