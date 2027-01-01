import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {session} from "./server/src/session";
  export {ARMIES} from "./shared/doctrine";`},
  bundle:true,format:"esm",write:false,define:{"process.env":"{}"}});
const {session,ARMIES}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

const pick=(id,modern=true)=>({type:"chooseArmyDoctrine",id,...(modern?{pairedStart:true}:{})});
const order=(player,elapsed,...commands)=>({id:elapsed,player,elapsed,payload:JSON.stringify(commands)});
function state(room){
  const {seed,tick,units,bases,players}=room.game;
  return {seed,tick,units,bases,armies:players.map(p=>p.armyDoctrine),started:room.started};
}
async function opening(seed,ids,first,clients=[true,true],chunked=false){
  const match=session(seed,12000,first,false,()=>{});
  match.add([order(first,30,pick(ids[first],clients[first]))]);
  if(chunked){
    await match.advance(1900,19);
    assert.equal(match.room.game.tick,0);
    assert.equal(match.room.started,false);
  }
  match.add([order(1-first,1901,pick(ids[1-first],clients[1-first]))]);
  await match.advance(4000,40);
  assert.equal(match.room.game.tick,21);
  assert.deepEqual(match.room.game.players.map(p=>p.armyDoctrine),ids);
  return state(match.room);
}

test("every pairing deploys identically when players lock in at different times",async()=>{
  for(const seed of [174161,174162]){
    for(const left of ARMIES)for(const right of ARMIES){
      const ids=[left.id,right.id];
      const a=await opening(seed,ids,0);
      const b=await opening(seed,ids,1,[true,true],true);
      assert.deepEqual(a,b);
      assert.deepEqual(a,await opening(seed,ids,a.seed&1,[false,false]));
    }
  }
});

test("unmarked and mixed client matches retain the recorded opening",async()=>{
  const ids=["ember","kestrel"];
  const old=[];
  for(const first of [0,1]){
    old.push(await opening(174162,ids,first,[false,false]));
    for(const clients of [[true,false],[false,true]]){
      assert.deepEqual(await opening(174162,ids,first,clients,true),old[first]);
    }
  }
  assert.notDeepEqual(old[0].units,old[1].units);
});

test("a lone early pick survives the deadline, and late choices cannot add troops",async()=>{
  const m=session(174162,12000,1,false,()=>{});
  m.add([order(1,200,pick("citadel"))]);
  await m.advance(20000,200);
  assert.equal(m.room.started,false);
  await m.advance(20100);
  assert.equal(m.room.game.tick,1);
  const before=state(m.room);
  assert.deepEqual(before.armies,["ironclad","citadel"]);
  const ids=before.units.map(u=>u.id);
  await m.local(pick("ember"));
  assert.deepEqual(state(m.room).armies,before.armies);
  assert.deepEqual(m.room.game.units.map(u=>u.id),ids);
});

test("a concession during selection is immediate even with a pending choice",async()=>{
  const log=[],m=session(174162,12000,1,false,msg=>log.push(msg));
  m.add([order(1,2,pick("ember")),order(1,550,{type:"surrender"})]);
  await m.advance(1000);
  assert.ok(m.room.over);
  assert.equal(m.room.game.tick,0);
  assert.deepEqual(log.filter(m=>m.type==="gameover").map(m=>[m.won,m.surrendered]),[[false,true]]);
});

test("intervening commands and duplicate picks respect replay order",async()=>{
  async function replay(modern){
    const m=session(174162,12000,0,false,()=>{});
    m.add([order(1,1,pick("citadel",modern)),order(1,35,{type:"commander",name:"Reyes"}),
      order(1,80,pick("ember",modern)),order(0,110,pick("ironclad",modern))]);
    await m.advance(500);
    assert.deepEqual(state(m.room).armies,["ironclad","citadel"]);
    assert.equal(m.room.game.front.commands[1].leader,"Reyes");
    return state(m.room);
  }
  assert.deepEqual(await replay(true),await replay(false));
});
