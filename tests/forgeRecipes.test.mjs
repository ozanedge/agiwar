import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {forgeRecipes,lostCounters,recipeBrowser} from "./apps/web/src/forgeRecipes";
  export {ARMIES} from "./shared/doctrine";
  export {ALL_ULTIMATES,ARTIFACTS} from "./shared/ultimates";
  export {forgePlan,waveName} from "./shared/armory";
  export {roleName,effectiveness} from "./shared/units";`},
  bundle:true,loader:{".css":"empty"},format:"esm",write:false});
const {forgeRecipes,lostCounters,recipeBrowser,ARMIES,ALL_ULTIMATES,ARTIFACTS,forgePlan,waveName,roleName,effectiveness}=
  await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));
const hand=(armyDoctrine,artifacts=[2,2,2,2,2],faction="anthropic")=>({armyDoctrine,artifacts,faction});

test("target filters agree with live army payout, including specialist roles and older saves",()=>{
  for(const {id,roster} of [...ARMIES,{id:"legacy",roster:"openai"},{id:"legacy",roster:"anthropic"}]){
    const s=hand(id,undefined,roster);
    assert.equal(forgeRecipes(s).length,15);
    for(const target of ["air","infantry","armor"]){
      const rows=forgeRecipes(s,null,target);
      for(const ult of ALL_ULTIMATES){
        const plan=forgePlan(ult.id,id,roster);
        const row=rows.find(r=>r.ult.id===ult.id);
        assert.equal(!!row,effectiveness(plan.unit,target)>1);
        if(!row)continue;
        assert.equal(row.role,roleName(plan.unit));
        assert.equal(row.wave,waveName(plan));
        assert.equal(row.ready,true);
      }
    }
  }
});

test("all 243 opening inventory states show exact shortfalls, including identical pairs",()=>{
  for(let code=0;code<243;code++){
    const inv=Object.freeze(Array.from({length:5},(_,i)=>Math.floor(code/3**i)%3));
    const rows=forgeRecipes(hand("ironclad",inv));
    assert.equal(new Set(rows.map(r=>r.ult.id)).size,15);
    let blocked=false;
    for(const row of rows){
      const required=ARTIFACTS.map((_,i)=>row.ult.pair.filter(n=>n===i).length);
      const missing=required.flatMap((n,i)=>n>inv[i]?[(n-inv[i])+" "+ARTIFACTS[i].name]:[]);
      assert.deepEqual(row.missing,missing);
      assert.equal(row.ready,!missing.length);
      if(blocked)assert.ok(!row.ready);
      if(!row.ready)blocked=true;
    }
    for(let i=0;i<5;i++){
      const matches=forgeRecipes(hand("ironclad",inv),i);
      assert.deepEqual(matches,rows.filter(r=>r.ult.pair.includes(i)));
    }
  }
});

class Element{
  children=[]; parts=new Map(); dataset={}; scrollTop=0;
  querySelector(key){
    if(key===":focus")return this.children.find(c=>c.focused);
    if(!this.parts.has(key))this.parts.set(key,new Element());
    return this.parts.get(key);
  }
  setAttribute(k,v){this[k]=v;}
  appendChild(el){this.children.push(el);}
  replaceChildren(){this.children=[];}
  showModal(){this.open=true;}
  close(){this.open=false;}
  focus(){this.focused=true;}
  click(){if(!this.disabled)this.onclick();}
}
function setup(t){
  const saved=globalThis.document;
  t.after(()=>{globalThis.document=saved;});
  globalThis.document={body:new Element(),createElement:()=>new Element()};
  let live=hand("ironclad");
  const selected=[];
  const ui=recipeBrowser(()=>live,()=>"",(...args)=>selected.push(args));
  const dialog=document.body.children[0];
  return {ui,dialog,selected,change:s=>{live=s;},list:dialog.querySelector(".recipes-list"),
    filters:dialog.querySelector(".recipes-filters").children};
}
test("browsing and filtering do not select a pair until Preview, and pinning card zero works",t=>{
  const {ui,dialog,selected,list,filters}=setup(t);
  ui.open(null);
  assert.equal(list.children.length,15);
  filters[3].click();
  assert.equal(list.children.length,6);
  assert.equal(filters[3]["aria-pressed"],"true");
  dialog.querySelector(".recipes-close").click();
  assert.equal(dialog.open,false);
  ui.open(0);
  assert.equal(list.children.length,5);
  filters[2].click();
  assert.deepEqual(list.children.map(c=>c.dataset.recipe),["0-4"]);
  assert.deepEqual(selected,[]);
  list.children[0].click();
  assert.deepEqual(selected,[[0,4]]);
  assert.equal(dialog.open,false);
  ui.close();
});

test("stock refresh, out-of-date choices, end of battle and no matching pair stay safe",t=>{
  const {ui,dialog,selected,list,filters,change}=setup(t);
  ui.open(null);
  const before=list.children.find(c=>c.dataset.recipe==="0-0");
  change(hand("ironclad",[1,0,0,0,0]));
  before.click();
  assert.ok(dialog.open);
  const unavailable=list.children.find(c=>c.dataset.recipe==="0-0");
  assert.equal(unavailable.disabled,true);
  assert.equal(unavailable.querySelector("b").textContent,"Need 1 Skyshard");
  unavailable.click();
  change(hand("ironclad",[2,0,0,0,0]));
  ui.refresh();
  assert.equal(list.children[0].disabled,false);
  list.children[0].focus();list.scrollTop=90;
  ui.refresh();
  assert.ok(list.children[0].focused);
  assert.equal(list.scrollTop,90);
  change(hand("ember"));
  list.children[0].click();
  assert.equal(dialog.querySelector("h2").textContent,"Ember recipes");
  ui.close();
  change(hand("ironclad"));
  ui.open(0);
  filters[1].click();
  assert.equal(list.children.length,0);
  assert.match(dialog.querySelector(".recipes-status").textContent,/No matching recipes/);
  change(null);
  ui.refresh();
  assert.equal(dialog.open,false);
  ui.open(0);
  assert.equal(dialog.open,false);
  assert.deepEqual(selected,[]);
});

test("Kestrel can keep armor coverage by saving one compatible partner for Voidstone",()=>{
  const s={...hand("kestrel",[0,1,1,0,2]),ultimates:[{id:"0-3"},{id:"0-3"},{id:"1-2"}]};
  assert.deepEqual(lostCounters(s,1,2),["armor"]);
  assert.deepEqual(lostCounters(s,2,1),["armor"]);
  assert.deepEqual(lostCounters(s,1,4),[]);
  assert.deepEqual(lostCounters({...s,artifacts:[0,0,0,0,2]},4,4),[]);
  assert.deepEqual(lostCounters({...s,artifacts:[1,1,1,0,2]},1,2),[]);
  assert.deepEqual(lostCounters({...s,ultimates:[...s.ultimates,{id:"0-4"}]},1,2),[]);
  assert.deepEqual(lostCounters(s,1,1),[]);
});

test("warnings agree with every reachable pair before and after spending the cards",()=>{
  const targets=["armor","infantry","air"];
  for (const {id,roster} of ARMIES) {
    const pairs=ALL_ULTIMATES.map(u=>({
      pair:u.pair,
      covers:targets.filter(t=>effectiveness(forgePlan(u.id,id,roster).unit,t)>1),
    }));
    function available(cards){
      return pairs.filter(({pair:[a,b]})=>cards[a]>0&&cards[b]>(a===b?1:0));
    }
    for(let n=0;n<243;n++){
      const inv=Array.from({length:5},(_,i)=>Math.floor(n/3**i)%3);
      const before=available(inv);
      for (const row of before) {
        const [a,b]=row.pair;
        const remaining=inv.slice();
        remaining[a]--; remaining[b]--;
        const after=available(remaining).concat(row);
        const expected=targets.filter(t=>before.some(r=>r.covers.includes(t))&&!after.some(r=>r.covers.includes(t)));
        assert.deepEqual(lostCounters({...hand(id,inv,roster),ultimates:[]},a,b),expected);
      }
    }
  }
});
