import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./apps/web/src/noRetreat";
  export {setupDraft} from "./apps/web/src/staff";
  export {orderLabel} from "./apps/web/src/attackTraining";
  export {plan,commandFor} from "./shared/front";
  export {session} from "./server/src/session";`},
  loader:{".css":"empty"},define:{"process.env":"{}"},format:"esm",bundle:true,write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text).toString("base64"));
const {pushIntent,previewOrder,pushCommands,orderLabel,retreatCounts,choosePush}=api;
const simple=["Never retreat","No retreat!","Don't retreat","DO NOT RETREAT","Don’t fall back","never withdraw", "Please don't retreat","no-retreat","Do not ever retreat"];
const combined=["Never retreat, attack HQ","Attack enemy HQ and do not retreat","No retreat! Push the base","Attack HQ. No retreat!"];
const ambiguous=["Don't retreat until we lose 3 tanks","Never retreat if outnumbered","Do not retreat unless attacked",
  "No retreat and build tanks","Do not attack HQ and never retreat","Defend HQ, never retreat","Retreat if necessary but never retreat"];

test("no-retreat orders offer a camp choice and preview only an explicit HQ assault",()=>{
  for(const text of [...simple,...combined]){
    const attack=combined.includes(text);
    assert.equal(pushIntent(text),attack?"assault":"keep",text);
    assert.equal(previewOrder(text),attack?"Attack HQ":"",text);
    assert.equal(orderLabel(text,"anthropic").label,"Choose camp");
  }
  for(const text of ambiguous){
    assert.equal(pushIntent(text),"split",text);
    assert.equal(previewOrder(text),"");
    assert.equal(orderLabel(text,"openai").label,"Split order");
  }
  for(const text of ["Retreat","Attack HQ, retreat if 50% of troops die","Fall back","Train rockets","Fight to the death","Feint west then flank east with tanks"]){
    assert.equal(pushIntent(text),null);
    assert.equal(previewOrder(text),text);
  }
});

test("drafting does not reinterpret a refusal as a retreat or erase its conditions",async t=>{
  const input={},button={},notices=[],saved=globalThis.document;
  t.after(()=>{globalThis.document=saved;});
  globalThis.document={getElementById:id=>id==="draft-order"?button:input};
  api.setupDraft(()=>({}),(text,kind)=>notices.push([text,kind]));
  for(const text of [...simple,...combined,...ambiguous]){
    input.value=text;
    await button.onclick();
    assert.equal(input.value,text);
    assert.equal(notices.at(-1)[1],"info");
    assert.match(notices.at(-1)[0],ambiguous.includes(text)?/separately/:/Choose camp/);
  }
});

const own={owner:1,camp:"recon",hp:1,retreating:true};
const state={you:1,units:[own,{...own,camp:"defensive"},{...own,camp:"aggressive"},{...own,owner:0},
  {...own,hp:0},{...own,camp:null},{...own,camp:"builder"},{...own,retreating:false}]};
test("push counts include only the owner's living retreating fighters",()=>{
  assert.deepEqual(retreatCounts(state),{aggressive:1,defensive:1,recon:1,all:3});
});

test("reviewing a push sends nothing until a camp is chosen and Go back leaves it unsent",t=>{
  class Element {
    children=[];dataset={};parts={};
    setAttribute(k,v){this[k]=v;}
    append(child){this.children.push(child);}
    querySelector(key){return this.parts[key]??=new Element();}
    showModal(){this.open=true;}
    close(){this.open=false;this.onclose();}
    remove(){this.removed=true;}
  }
  const saved=globalThis.document;
  t.after(()=>{globalThis.document=saved;});
  globalThis.document={body:new Element(),createElement:()=>new Element()};
  const sent=[];
  const open=()=>{choosePush(state,"keep",cmds=>sent.push(...cmds));return document.body.children.at(-1);};
  const first=open();
  assert.ok(first.open);
  first.querySelector(".push-back").onclick();
  assert.equal(sent.length,0);
  assert.ok(first.removed);
  for(const id of ["aggressive","recon","defensive","all"]){
    const box=open();
    assert.match(box.innerHTML,/Defenders may leave/);
    const b=box.querySelector(".push-targets").children.find(b=>b.dataset.target===id);
    assert.equal(sent.length,0);
    b.onclick();
    assert.ok(box.removed);
    assert.equal(sent.length,1);
    assert.equal(sent.pop().order.target,id);
  }
});

for(const [i,id] of ["citadel","ember","kestrel","ironclad"].entries()){
  test(id+" keeps its flag, training and budgets, and can cancel a targeted tactic",async()=>{
    const match=api.session(332714+i,10000,0,true,()=>{});
    await match.local({type:"chooseArmyDoctrine",id});
    await match.advance(2000,20);
    const g=match.room.game,me=g.players[0];
    assert.equal(me.armyDoctrine,id);
    await match.local({type:"setRally",x:240,y:440,supply:true});
    const flag=structuredClone(me.rally),camps=structuredClone(me.camps);
    for(const target of ["aggressive","defensive","recon","all"]){
      const orders=pushCommands("keep",target);
      assert.equal(orders.length,1);
      await match.local(orders[0]);
      assert.equal(me.fieldOrder.kind,"push");
      assert.equal(me.fieldOrder.ovr.retreatHealthPct,0);
      assert.equal(me.fieldOrder.target,target);
      assert.deepEqual(me.rally,flag);
      assert.deepEqual(me.camps,camps);
      assert.equal(g.players[1].fieldOrder,null);
      await match.local({type:"cancelFieldOrder"});
      assert.equal(me.fieldOrder,null);
      assert.deepEqual(me.rally,flag);
    }
    const cmd=g.front.commands[0];
    const preview=api.plan(g.outposts,[],g.front.bridges,0,cmd,g.tick,previewOrder("No retreat, attack HQ"));
    assert.equal(preview.focus,-3);
    for(const op of pushCommands("assault","recon"))await match.local(op);
    assert.equal(cmd.order.focus,preview.focus);
    assert.equal(me.rally,null);
    assert.equal(me.fieldOrder.target,"recon");
    assert.deepEqual(me.camps,camps);
    await match.local(api.commandFor("Retreat"));
    assert.equal(cmd.order.focus,-2);
    assert.equal(me.fieldOrder,null);
  });
}
