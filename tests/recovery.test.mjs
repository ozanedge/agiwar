import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Graphics, Ticker} from 'pixi.js';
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
test('each radar dish stays at its outpost, with no stroke to the world origin',async()=>{
  const {drawRadar}=await loadModule('apps/web/src/radar.ts');
  const {depots}=await loadModule('shared/front.ts');
  const radars=depots().filter(a=>a.facility==='Radar');
  assert.equal(radars.length,2);
  for(const a of radars) {
    const x=(a.x-a.y)*4.5, y=(a.x+a.y)*2.25-22.5;
    for(const pulse of [0,1]) {
      const g=new Graphics();
      g.circle(x,y,2).fill(0xffd76b); // the beacon precedes the dish
      drawRadar(g,x,y,0xffd76b,pulse);
      const bounds=g.context.bounds;
      assert.ok(g.context.containsPoint({x,y:y+8}),"dish is visible below the beacon");
      assert.ok(bounds.width>=28 && bounds.height>=28,"radar ring is visible");
      assert.ok(bounds.minX>=x-21 && bounds.maxX<=x+21 &&
                bounds.minY>=y-28 && bounds.maxY<=y+14,
                a.bonus.label+" has a stroke outside its radar ring");
      g.destroy();
    }
  }
});
test('the independent map draws movement and fire without WebGL',async()=>{
  const {tacticalMap}=await loadModule('apps/web/src/tactical.ts');
  const positions=[],shots=[];
  const ctx=new Proxy({
    translate:(x,y)=>positions.push([x,y]),
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    drawImage(sprite){if(sprite.width===192)shots.push(positions.at(-1));}
  },{get:(obj,key)=>obj[key]??(()=>{})});
  globalThis.document={createElement:()=>({style:{},getContext:()=>ctx})};
  const map=tacticalMap({clientWidth:640,clientHeight:480,prepend(){}});
  let state={tick:0,you:0,gridW:520,gridH:800,seed:135,bases:[],outposts:[],
    units:[{unit:'tank',owner:0,x:50,y:45,dx:1,dy:0,hp:20,maxHp:20}],shots:[]};
  map.draw(0,state,0,0,1);
  state=structuredClone(state);state.tick=1;
  state.units[0].x++;
  state.shots.push({kind:"tank",ax:51,ay:45,bx:60,by:70,owner:0});
  map.draw(100,state,0,0,1);
  assert.equal(positions.length,3);
  assert.notDeepEqual(positions[0],positions[1]);
  assert.equal(shots.length,1);
  map.draw(180,state,0,0,1);
  assert.equal(shots.length,2);
  assert.notDeepEqual(shots[0],shots[1],"the projectile moves independently of the snapshot");
  map.draw(360,state,0,0,1);
  assert.ok(shots.length>3,"the impact emits sparks");
  const expired=shots.length;
  map.draw(2000,state,0,0,1);
  assert.equal(shots.length,expired,"an old shot does not fire again");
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

  const v2=structuredClone(data);
  v2.version=2;
  const siegeId=v2.game.nextUnitId++;
  v2.game.units.push({...v2.game.units.find(u=>u.owner===0),unit:"siege",id:siegeId,
    maxHp:460,hp:230,disabledUntil:10000});
  const siegeStats=events=>{
    const u=events.find(m=>m.type==="state").units.find(u=>u.id===siegeId);
    return [u.hp,u.maxHp];
  };
  const restored=open(JSON.stringify(v2));
  assert.deepEqual(siegeStats(restored.events),[27,54]);
  await restored.run(5);
  const resaved=restored.events.findLast(m=>m.type==="checkpoint").value;
  assert.deepEqual(siegeStats(open(resaved).events),[27,54]);

  // Existing saves keep their damage and repair progress, without
  // quartering health again on the next reload.
  data.version=1;
  const id=data.game.nextUnitId++;
  const aircraft={...data.game.units.find(u=>u.owner===0),unit:"gunship",id,
    maxHp:260,hp:65,_landHp:52,disabledUntil:10000,repairing:true};
  data.game.units.push(aircraft);
  const migrated=open(JSON.stringify(data));
  const findPlane=events=>events.find(m=>m.type==="state").units.find(u=>u.id===id);
  assert.equal(findPlane(migrated.events).maxHp,65);
  assert.equal(findPlane(migrated.events).hp,16.25);
  await migrated.run(5);
  const updated=migrated.events.findLast(m=>m.type==="checkpoint").value;
  const checkpoint=JSON.parse(updated);
  assert.equal(checkpoint.version,3);
  assert.equal(checkpoint.game.units.find(u=>u.id===id)._landHp,13);
  assert.equal(findPlane(open(updated).events).maxHp,65);
});
