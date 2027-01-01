import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {session} from "./server/src/session";
  export {checkpoint} from "./server/src/index"; export {spawnUnit} from "./server/src/sim"; export {destination} from "./server/src/campaign"; export {ARMIES} from "./shared/doctrine";`},
  bundle:true,format:"esm",write:false,define:{"process.env":"{}"}});
const {session,ARMIES,checkpoint,spawnUnit,destination}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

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

const attackHQ={type:"front",action:"attackHQ",index:0};
async function attackOpening(seed,first,enabled=[true,true],observer=0) {
  const m=session(seed,12000,observer,false,()=>{});
  for(const p of [first,1-first])m.add([order(p,1,{...pick("ironclad"),...(enabled[p]?{engineerPairs:true}:{})})]);
  m.add([order(0,101,attackHQ),order(1,101,attackHQ)]);
  await m.advance(200,2);
  return m;
}

test("the two armies assign their own supply escorts independently of spawn IDs and pick order",async()=>{
  for(const seed of [174161,174162]){
    const m=await attackOpening(seed,0),g=m.room.game;
    assert.deepEqual(state(m.room),state((await attackOpening(seed,1,[true,true],1)).room));
    for(const p of [0,1]){
      const origin=g.bases[p],first=g.units.find(u=>u.owner===p&&u.camp==="builder");
      assert.equal(first.engineerIndex,0);
      assert.equal(destination(g,first).facility,"Oil");
      spawnUnit(g,1-p,"aggressive");
      const escort=spawnUnit(g,p,"builder");
      assert.equal(escort.engineerIndex,1);
      const op=g.front.commands[p].order;
      assert.equal(destination(g,escort),op.route[op.phase]);
      const next=spawnUnit(g,p,"builder");
      assert.equal(next.engineerIndex,2);
      assert.equal(destination(g,next).facility,"Factory");
      first.hp=0;
      assert.equal(destination(g,escort),op.route[op.phase],"losses cannot renumber active squads");
      g.players[p].rally={x:origin.x,y:origin.y,until:g.tick+300};
      assert.equal(destination(g,next),g.players[p].rally);
      g.players[p].rally.supply=true;
      assert.equal(destination(g,escort).owner,-1);
    }
  }
});

test("mixed clients and pre-update attacks replay with the original engineer assignments",async()=>{
  for(const enabled of [[false,false],[true,false],[false,true]]){
    const m=await attackOpening(174161,1,enabled),g=m.room.game;
    for(const u of g.units.filter(u=>u.camp==="builder")){
      assert.equal(u.engineerIndex,undefined);
      assert.equal(!!destination(g,u).facility,u.id%2===0);
    }
  }
  const m=session(174161,12000,0,false,()=>{});
  m.add([order(0,1,{...pick("ironclad"),engineerPairs:true})]);
  await m.advance(20100,201);
  assert.equal(m.room.started,true);
  assert.ok(m.room.game.players.every(p=>p.engineersTrained===undefined));
});

test("solo saves preserve supply alternation and legacy saves keep their own rules",async()=>{
  const m=session(174162,12000,0,true,()=>{});
  await m.local(pick("ironclad"));
  await m.local(attackHQ);
  const saved=JSON.parse(JSON.stringify(checkpoint(m.room)));
  const resumed=session(saved.seed,18000,0,true,()=>{},saved).room.game;
  const engineer=spawnUnit(resumed,0,"builder");
  assert.equal(engineer.engineerIndex,1);
  assert.equal(destination(resumed,engineer).facility,undefined);
  assert.equal(destination(resumed,spawnUnit(resumed,0,"builder")).facility,"Factory");
  for(const p of saved.game.players)delete p.engineersTrained;
  for(const u of saved.game.units)delete u.engineerIndex;
  const old=session(saved.seed,24000,0,true,()=>{},saved).room.game;
  assert.equal(spawnUnit(old,0,"builder").engineerIndex,undefined);
});

const modernPick=()=>({...pick("ironclad"),engineerPairs:true,secureDuty:true});
const secure=index=>({type:"front",action:"secure",index});
async function orderedSite(versions=[true,true],first=0,index=7){
  const m=session(174162,12000,first,false,()=>{});
  for(const p of [first,1-first])m.add([order(p,1,versions[p]?modernPick():{...pick("ironclad"),engineerPairs:true})]);
  m.add([order(0,101,secure(index)),order(1,101,secure(7-index))]);
  await m.advance(200,2);
  return m.room.game;
}

test("Secure assigns the lead engineer on either side and follows changes in route",async()=>{
  for(const i of [6,7,2,3]){
    const g=await orderedSite([true,true],0,i);
    const reversed=await orderedSite([true,true],1,i);
    assert.deepEqual(g.units,reversed.units);
    for(const p of [0,1]){
      const lead=g.units.find(u=>u.owner===p&&u.camp==="builder"),op=g.front.commands[p].order;
      assert.ok(op.secureSite);
      assert.equal(op.focus,p?7-i:i);
      assert.equal(destination(g,lead),op.route[op.phase]);
      const next=spawnUnit(g,p,"builder");
      lead.disabledUntil=g.tick+150;
      assert.equal(destination(g,next),op.route[op.phase]);
      lead.disabledUntil=g.tick;
      assert.equal(destination(g,lead),op.route[op.phase]);
      lead.hp=0;
      op.phase=op.route.length-1;
      assert.equal(destination(g,next),op.route.at(-1));
      g.players[p].rally={x:260,y:301,until:g.tick+300};
      assert.equal(destination(g,next),g.players[p].rally);
    }
  }
});

test("older clients keep the v50 rule and do not opt the other client into Secure priority",async()=>{
  for(const versions of [[false,false],[false,true],[true,false]]){
    const g=await orderedSite(versions);
    for(const p of [0,1]){
      const lead=g.units.find(u=>u.owner===p&&u.camp==="builder");
      assert.equal(lead.engineerIndex,0);
      assert.equal(g.front.commands[p].order.secureSite,undefined);
      assert.equal(!!destination(g,lead).facility,lead.id%2===0);
    }
  }
});

test("neutral duty survives saves and ends on a new order without modifying older saves",async()=>{
  const m=session(174162,12000,0,true,()=>{});
  await m.local(modernPick());
  await m.local({type:"captureOutpost",id:7});
  const saved=JSON.parse(JSON.stringify(checkpoint(m.room)));
  const restored=session(saved.seed,18000,0,true,()=>{},structuredClone(saved));
  const g=restored.room.game,cmd=g.front.commands[0];
  assert.ok(cmd.order.secureSite);
  assert.equal(cmd.order.focus,6);
  await restored.local(attackHQ);
  assert.equal(cmd.order.secureSite,undefined);
  assert.equal(cmd.order.focus,-3);
  await restored.local({type:"command",maneuver:true,text:"Secure West Factory"});
  assert.ok(cmd.order.secureSite);
  await restored.local({type:"front",action:"auto",index:0});
  assert.equal(cmd.order.secureSite,undefined);
  g.outposts[6].owner=1;
  await restored.local(secure(6));
  assert.equal(cmd.order.secureSite,undefined);
  g.outposts[6].owner=0;
  await restored.local({type:"front",action:"defend",index:6});
  assert.equal(cmd.order.secureSite,undefined);
  for(const p of saved.game.players)delete p.secureDuty;
  delete saved.game.front.commands[0].order.secureSite;
  const old=session(saved.seed,18000,0,true,()=>{},saved);
  await old.local(secure(7));
  assert.equal(old.room.game.front.commands[0].order.secureSite,undefined);
});
