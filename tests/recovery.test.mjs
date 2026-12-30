import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Ticker} from 'pixi.js';
import vm from 'node:vm';
import worker from '../dist/server/index.js';

async function loadModule(path) {
  const result=await build({entryPoints:[path],bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
  return import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].text).toString("base64"));
}
test('a failed Pixi frame cannot strand the display or create duplicate loops',async()=>{
  const {startFrames}=await loadModule("apps/web/src/frames.ts");
  const frames=[], glitches=[], draws=[];
  const ticker=new Ticker();
  let n=0;
  ticker.add(()=>{ if([2,5,6].includes(++n)) throw Error("simulated draw failure"); });
  ticker.add(()=>draws.push(n));
  startFrames(t=>ticker.update(t),(_err,count)=>glitches.push(count),fn=>frames.push(fn));
  for(let i=1;i<=8;i++) {
    assert.equal(frames.length,1);
    frames.shift()(i*16);
  }
  assert.deepEqual(draws,[1,3,4,7,8]);
  assert.deepEqual(glitches,[1,1,2]);
  ticker.destroy();
});
test('the independent map draws movement and fire without WebGL',async()=>{
  const {tacticalMap}=await loadModule('apps/web/src/tactical.ts');
  const positions=[],shots=[];
  const ctx=new Proxy({
    translate:(x,y)=>positions.push([x,y]),
    stroke(){ if(this.strokeStyle==='#ffdb80') shots.push(true); }
  },{get:(obj,key)=>obj[key]??(()=>{})});
  globalThis.document={createElement:()=>({style:{},getContext:()=>ctx})};
  const map=tacticalMap({clientWidth:640,clientHeight:480,prepend(){}});
  const state={you:0,gridW:520,gridH:800,seed:135,bases:[],outposts:[],
    units:[{unit:'tank',owner:0,x:50,y:45,dx:1,dy:0,hp:20,maxHp:20}],shots:[]};
  map.draw(0,state,0,0,1);
  state.units[0].x++;
  state.shots.push({ax:51,ay:45,bx:60,by:70,owner:0});
  map.draw(100,state,0,0,1);
  assert.equal(positions.length,2);
  assert.notDeepEqual(positions[0],positions[1]);
  assert.equal(shots.length,1);
  delete globalThis.document;
});
test('a solo reload restores a playable army and the same map from a compact checkpoint',async()=>{
  const env={GAME_PASSWORD:crypto.randomUUID()};
  const origin="https://game.test";
  const login=await worker.fetch(new Request(origin,{method:"POST",headers:{origin},body:new URLSearchParams({password:env.GAME_PASSWORD,mode:"solo"})}),env);
  const cookie=login.headers.get("set-cookie").split(";")[0];
  const code=await (await worker.fetch(new Request(origin+"/battle.js",{headers:{cookie}}),env)).text();
  function open(saved) {
    const self={}, events=[];
    let update,ms=0;
    const globals={self,postMessage:msg=>events.push(structuredClone(msg)),performance:{now:()=>ms},
      setInterval:fn=>{update=fn;}};
    vm.compileFunction(code,Object.keys(globals))(...Object.values(globals));
    const send=data=>self.onmessage({data});
    send({type:"init",solo:true,saved});
    return {send,events,async run(n){
      for(let i=0;i<n;i++){ ms+=100;await update(); }
    }};
  }
  const a=open();
  a.send({type:'chooseArmyDoctrine',id:'balanced',faction:'anthropic'});
  await a.run(55);
  const saved=a.events.findLast(m=>m.type==="checkpoint").value;
  const data=JSON.parse(saved);
  assert.ok(data.game.tick>=50);
  assert.ok(!("flow" in data.game) && !("passGrid" in data.game) && saved.length<100000);
  const b=open(saved);
  assert.equal(b.events.some(m=>m.type==="doctrineOffer"),false);
  const prior=b.events.find(m=>m.type==="state");
  assert.equal(prior.seed,data.game.seed);
  assert.equal(prior.tick,data.game.tick);
  assert.equal(prior.resources,Math.floor(data.game.players[0].resources));
  assert.deepEqual(prior.units.map(u=>[u.id,u.x,u.y]),data.game.units.filter(u=>u.owner===0).map(u=>[u.id,u.x,u.y]));
  await b.run(10);
  const next=b.events.findLast(m=>m.type==="state");
  assert.ok(next.tick>prior.tick);
  assert.ok(next.units.some(u=>prior.units.some(v=>v.id===u.id && (u.x!==v.x || u.y!==v.y))));
});
test("a 400-unit sandstorm clears both armies, then production and movement resume",async()=>{
  const built=await build({stdin:{contents:"export {session} from './server/src/session'; export {spawnUnit} from './server/src/sim';",resolveDir:process.cwd()},bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
  const {session,spawnUnit}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
  let state;
  const match=session(732,Date.now(),0,true,msg=>{if(msg.type==="state")state=msg;});
  await match.local({type:"chooseArmyDoctrine",id:"balanced",faction:"anthropic"});
  const game=match.room.game;
  for(let i=game.units.length;i<400;++i) {
    spawnUnit(game,i%2,null,"turret",{x:30+(i%16)*28,y:80+Math.floor(i/16)*23});
  }
  await match.advance(200,2);
  assert.equal(state.sandstorm.secsLeft,30);
  const end=game.sandstorm.until;
  await match.advance((end-5)*100,300);
  assert.ok(state.sandstorm);
  assert.equal(game.units.length,0,JSON.stringify(game.units.map(u=>[u.unit,u.repairing,u.rearming,u.hp])));
  assert.ok(game.bases.every(b=>b.hp>0));
  await match.advance((end+60)*100,65);
  assert.equal(game.sandstorm,null);
  const positions=new Map(state.units.map(u=>[u.id,[u.x,u.y]]));
  assert.ok(positions.size>0);
  await match.advance((end+80)*100,20);
  assert.ok(state.units.some(u=>{
    const previous=positions.get(u.id);
    return previous && (u.x!==previous[0] || u.y!==previous[1]);
  }));
});
