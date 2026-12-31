import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {INVESTMENTS, investCost} from "./shared/units";
  export {checkpoint, tickRoom} from "./server/src/index";
  export {session} from "./server/src/session";
`},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
async function play(saved) {
  const events=[];
  const match=api.session(732,10000,0,true,m=>events.push(structuredClone(m)),saved);
  if(!saved)await match.local({type:"chooseArmyDoctrine",id:"ironclad"});
  const g=match.room.game;
  return {g,p:g.players[0],match,events,state:()=>events.findLast(m=>m.type==="state")};
}

test("each branch and level takes 600 ticks, including direct orders, without stacking charges",async()=>{
  const {g,p,match,events,state}=await play();
  p.resources=100000;
  for(const {kind,base} of api.INVESTMENTS){
    for(const [level,type] of ["queueInvest","invest"].entries()){
      const balance=p.resources;
      await match.local({type,kind});
      const research={kind,startedAt:g.tick,endsAt:g.tick+600};
      assert.deepEqual(state().research,research);
      assert.equal(state().invest[kind],level);
      await match.local({type:"invest",kind});
      await match.local({type:"queueInvest",kind:"income"});
      await match.local({type:"cancelInvest"});
      assert.equal(p.resources,balance-api.investCost(base,level));
      assert.deepEqual(p.research,research);
      g.tick=research.endsAt-2;
      api.tickRoom(match.room);
      assert.equal(p.invest[kind],level);
      api.tickRoom(match.room);
      assert.equal(p.invest[kind],level+1);
      assert.equal(p.research,undefined);
      assert.equal(state().invest[kind],level+1);
    }
  }
  assert.equal(events.filter(m=>m.type==="notice"&&m.text.includes("research complete")).length,12);
});

test("saving can be cancelled, the timer starts on payment and production continues during research",async()=>{
  const {g,p,match}=await play();
  p.resources=0;
  await match.local({type:"queueInvest",kind:"hp"});
  assert.equal(p.queuedInvest,"hp");
  await match.local({type:"cancelInvest"});
  assert.equal(p.queuedInvest,null);
  await match.local({type:"queueInvest",kind:"damage"});
  p.resources=116;
  api.tickRoom(match.room);
  assert.equal(p.research,undefined);
  api.tickRoom(match.room);
  assert.equal(p.resources,0);
  assert.equal(p.queuedInvest,null);
  assert.deepEqual(p.research,{kind:"damage",startedAt:2,endsAt:602});
  const last=g.nextUnitId;
  p.resources=500;
  await match.advance(30000,300);
  assert.ok(g.units.some(u=>u.id>=last&&u.owner===0&&u.camp));
  assert.equal(p.invest.damage,0);
  const saved=JSON.parse(JSON.stringify(api.checkpoint(match.room)));
  const resumed=await play(saved);
  assert.deepEqual(resumed.state().research,p.research);
  assert.equal(resumed.g.tick,g.tick);
  assert.equal(resumed.p.resources,p.resources);
  resumed.g.tick=600;
  api.tickRoom(resumed.match.room);
  assert.equal(resumed.p.invest.damage,0);
  api.tickRoom(resumed.match.room);
  assert.equal(resumed.p.invest.damage,1);
  assert.equal(resumed.state().research,undefined);
  assert.ok(resumed.state().bonuses.damage>1);
});

test("solo surrender stops the match and prevents another checkpoint even on the army screen",async()=>{
  const events=[];
  const match=api.session(732,10000,0,true,m=>events.push(m));
  await match.local({type:"surrender"});
  await match.local({type:"chooseArmyDoctrine",id:"kestrel"});
  await match.advance(30000,300);
  assert.equal(match.room.game.tick,0);
  assert.equal(api.checkpoint(match.room),null);
  assert.deepEqual(events.at(-1),{type:"gameover",won:false,draw:false,surrendered:true});
});
