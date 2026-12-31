import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from '../scripts/db.mjs';
import worker from '../dist/server/index.js';
import {build} from 'esbuild';
import {randomUUID as uuid} from 'node:crypto';
const origin='https://game.test';
const env={GAME_PASSWORD:uuid(),DB:database()};
const visit=(path,body,cookie="",from=origin)=>worker.fetch(new Request(origin+path,{
  method:body?"POST":"GET",headers:{origin:from,cookie},body
}),env);
async function login(mode) {
  const res=await visit('/',new URLSearchParams({mode,password:env.GAME_PASSWORD}));
  assert.equal(res.status,303);
  assert.equal(res.headers.get("location"),mode==='solo'?'/play?solo':'/play');
  const raw=res.headers.get('set-cookie');
  for(const part of ['HttpOnly','Secure','SameSite=Lax']) assert.ok(raw.includes(part));
  return raw.split(';')[0];
}
test('same-origin browser forms work even when the browser redacts the origin',async()=>{
  assert.equal((await visit('/')).headers.get('referrer-policy'),'same-origin');
  const submit=(site,from='null',path='/',password=env.GAME_PASSWORD)=>worker.fetch(new Request(origin+path,{
    method:'POST',headers:{'Origin':from,'Sec-Fetch-Site':site,'Sec-Fetch-Mode':'navigate'},
    body:new URLSearchParams({password,mode:'online'})
  }),env);
  const response=await submit('same-origin');
  assert.equal(response.status,303);
  assert.equal(response.headers.get('location'),'/play');
  assert.equal((await visit('/play',null,response.headers.get('set-cookie').split(';')[0])).status,200);
  assert.equal((await submit('same-origin','null','/','invalid')).status,401);
  assert.equal((await submit('cross-site')).status,403);
  assert.equal((await submit('same-site')).status,403);
  assert.equal((await submit('same-origin','https://unrelated.test')).status,403);
  assert.equal((await submit('same-origin','null','/join')).status,403);
  assert.equal((await visit('/','password=invalid','','null')).status,403);
});
test('invite gate protects client, engine, matches and assets',async()=>{
  const invite=await (await visit('/')).text();
  assert.match(invite,/Play a friend/);
  const release=invite.match(/<title>AGIWAR (v[0-9]+)/)?.[1];
  assert.ok(release && invite.includes('<span>'+release+'</span>'));
  assert.equal((await visit('/','password=wrong')).status,401);
  assert.equal((await visit('/','password=wrong','','https://unrelated.test')).status,403);
  assert.equal((await visit('/play')).status,303);
  assert.equal((await visit('/join','{}')).status,401);
  const c=await login('solo');
  for(const path of ['/battle.js','/units/tank.json','/units/tank-0.webp','/units/strike.webp','/units/alpine.webp','/units/valley.webp','/units/crossing.webp']) {
    assert.equal((await visit(path)).status,401);
    assert.equal((await visit(path,null,c+'1')).status,401);
    assert.equal((await visit(path,null,c)).status,200);
  }
  const html=await (await visit('/play?solo',null,c)).text();
  assert.ok(html.includes('<title>AGIWAR '+release+' '));
  assert.ok(html.includes('· '+release+'</small>'));
  for(const a of html.matchAll(/"(\/assets\/[^"]+)"/g)) {
    assert.equal((await visit(a[1])).status,401);
    assert.equal((await visit(a[1],null,c)).status,200);
  }
});
const client=async()=>{
  const cookie=await login("online"), seat=uuid();
  return async(route,ops={})=>{
    const res=await visit('/'+route,JSON.stringify({seat,...ops}),cookie);
    assert.equal(res.status,200);
    return res.json();
  };
};
async function makeEngine(){
  const built=await build({entryPoints:['server/src/session.ts'],bundle:true,format:'esm',define:{'process.env':'{}'},write:false});
  return (await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString('base64')+"#"+uuid())).session;
}
test('separate browsers pair once, replay identical orders and reach the same battle state',async()=>{
  const a=await client(),b=await client(),c=await client();
  assert.equal((await a('join')).started,null);
  assert.equal((await a('join')).started,null);
  const right=await b('join'), left=await a('join');
  assert.deepEqual(left,{...right,player:0});
  assert.equal(right.player,1);
  assert.ok(right.started>0);
  assert.equal((await c('join')).started,null);
  await c('leave');
  const order={batch:[{type:'chooseArmyDoctrine',id:'balanced',faction:'anthropic'}],nonce:uuid()};
  await a('sync',order);
  await a('sync',order);
  await b('sync',{batch:[{type:'chooseArmyDoctrine',id:'balanced',faction:'openai'}],nonce:uuid()});
  await b('sync',{batch:[{type:'commander',name:'Reyes'},{type:'front',action:'strike',index:6},{type:'command',text:'Distract east, then flank west with tanks and attack HQ'}],nonce:uuid()});
  const {orders}=await a('sync',{heartbeat:true});
  assert.deepEqual(orders,(await b('sync')).orders);
  assert.deepEqual(orders.map(o=>o.player),[0,1,1]);
  assert.equal((await a('sync',{after:orders.at(-1).id})).orders.length,0);
  const states=[];
  for(const info of [left,right]){
    const session=await makeEngine(), log=[];
    const g=session(info.seed,info.started,info.player,false,msg=>log.push(msg));
    g.add(orders);
    while(await g.advance(32000,info.player===0?5:9)<320){}
    assert.ok(g.room.started && g.room.game.tick>280);
    assert.equal(log.find(m=>m.type==='state').you,info.player);
    assert.ok(log.find(m=>m.type==='doctrineOffer'));
    states.push(JSON.stringify([g.room.game.units,g.room.game.players,g.room.game.bases,g.room.game.front,g.room.game.outposts]));
  }
  assert.ok(states[0]===states[1]);
  await a('leave');
  assert.ok((await b('sync')).away>45000);
});
test('solo starts with a bot and no queue', async()=>{
  const session=await makeEngine(), log=[];
  const s=session(732,Date.now(),0,true,msg=>log.push(msg));
  await s.local({type:'chooseArmyDoctrine',id:'balanced',faction:'anthropic'});
  await s.advance(1000);
  assert.equal(s.room.game.tick,10);
  assert.ok(log.some(m=>m.type==='state'&&m.tick===10));
});

test('the logged surrender belongs to its sender and ends both simulations exactly once',async()=>{
  const a=await client(),b=await client();
  await a('join');
  const right=await b('join'),left=await a('join');
  await a('sync',{batch:[{type:'chooseArmyDoctrine',id:'citadel'}],nonce:uuid()});
  await b('sync',{batch:[{type:'chooseArmyDoctrine',id:'ember'}],nonce:uuid()});
  const concession={batch:[{type:'surrender',player:0}],nonce:uuid()};
  await b('sync',concession);
  await b('sync',concession);
  const {orders}=await a('sync');
  assert.equal(orders.length,3);
  for(const seat of [left,right]){
    const session=await makeEngine(),log=[];
    const battle=session(seat.seed,seat.started,seat.player,false,msg=>log.push(msg));
    battle.add(orders);
    const until=orders.at(-1).elapsed+1000;
    await battle.advance(until,Math.ceil(until/100));
    const tick=battle.room.game.tick;
    assert.ok(battle.room.over);
    assert.ok(battle.room.game.bases.every(b=>b.hp===b.maxHp));
    await battle.local({type:'surrender'});
    await battle.advance(until+1000);
    assert.equal(battle.room.game.tick,tick);
    assert.deepEqual(log.filter(m=>m.type==='gameover'),[
      {type:'gameover',won:seat.player===0,draw:false,surrendered:true}
    ]);
  }
});
