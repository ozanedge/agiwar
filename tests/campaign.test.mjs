import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const bundle=await build({stdin:{resolveDir:process.cwd(),contents:
  "export * from './shared/front';export {createDecisionRunner} from './server/src/decisions'; export * from './server/src/campaign'; export * from './server/src/sim'; export {session} from './server/src/session';"},
  bundle:true,format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const {network,demolish,applyBridges,afterTick,beforeTick,link,issue,review,plan,newFront,depots,climate}=api;
const setup=async(seed=732)=>{
  const events=[];
  const match=api.session(seed,10000,0,true,m=>{if(m.type!=="state")events.push(m)});
  await match.local({type:"chooseArmyDoctrine",id:"balanced",faction:"anthropic"});
  return {match,g:match.room.game,events};
};
test("movement orders leave production intact and explicit training requests still reach staff",async()=>{
  const {match,g}=await setup();
  const player=g.players[0];
  const issue=text=>match.local(api.commandFor(text));
  const production=()=>structuredClone(player.camps.map(c=>c.production));
  const advance=async ticks=>{await match.advance((g.tick+ticks)*100,ticks);};
  await advance(20);
  const plan=production(),memory=player.advisor.prompt;
  await match.local({type:"setRally",x:64,y:64});
  const text="Distract east, then flank west with tanks and attack HQ";
  await issue(text);
  await advance(20);
  assert.equal(player.rally,null);
  const op=g.front.commands[0].order;
  assert.ok(op.manual&&op.armor&&op.decoy);
  assert.equal(op.focus,-3);
  assert.equal(player.advisor.prompt,memory);
  assert.deepEqual(production(),plan);
  await issue("Train more rocket troopers");
  await advance(15);
  assert.ok(player.camps.every(c=>c.production.mix.rocket>0));
  const retooled=production();
  await issue("Cut enemy supply lines");
  await advance(20);
  assert.deepEqual(production(),retooled);
  assert.match(player.advisor.prompt,/Train more rocket troopers/);
  await issue("Train tanks and attack HQ");
  await advance(15);
  assert.equal(g.front.commands[0].order.focus,-3);
  assert.ok(player.camps.every(c=>c.production.mix.tank>0));
});

test("map orders name existing units while legacy commands replay as broadcasts",async()=>{
  for(const text of ["Defend HQ","Take west factory then secure east radar","Attack HQ and fall back if 3 units die","Flank west with tanks","Push with tanks","Attack HQ, withdraw after 20% losses"]){
    assert.equal(api.commandFor(text).maneuver,true,text);
  }
  for(const text of ["Train more tanks","Spend 40% on scouts and flank east","Attack HQ and build up defense","Budget more for the west flank","All defense tanks"]){
    assert.deepEqual(api.commandFor(text),{type:"command",text});
  }
  const {match,g}=await setup();
  const broadcast={type:"command",text:"Feint east, then flank west with tanks and attack HQ"};
  await match.local(broadcast);
  assert.ok(g.players[0].camps.every(c=>c.production.mix.tank>0));
});

test("multi-clause orders split diversions, queue objectives and withdraw on loss thresholds",()=>{
  const cmd=newFront(1).commands[0],posts=depots();
  const op=plan(posts,[],[0,0,0],0,cmd,20,"Send a small force to distract their eastern defenses. Meanwhile, move our tanks around the mountains and attack their headquarters from behind.");
  assert.equal(op.focus,-3);
  assert.equal(op.lane,0);
  assert.equal(op.decoy.x,api.LANES[1]);
  assert.ok(op.armor);
  assert.equal(op.stages.length,4);
  const next=plan(posts,[],[0,0,0],0,cmd,20,"Take west factory then capture east radar then attack HQ");
  assert.equal(next.focus,6);
  assert.deepEqual(next.queue,["capture east radar","attack hq"]);
  assert.equal(plan(posts,[],[0,0,0],0,cmd,40,"attack HQ, fall back if 3 units die").fallback,3);
  const closed=plan(posts,[],[30,30,0],0,cmd,50,"Flank east and attack their base");
  assert.equal(closed.lane,2);
});
test("bridge sabotage cuts supplies and ground paths, forces a reroute and can be repaired",async()=>{
  const {match,g}=await setup();
  for(const i of [6,4,2,0])g.outposts[i].owner=0;
  g.players[0].resources=500;
  link(g);
  const oil=api.playerBonus(g,0).income;
  const cmd=g.front.commands[0];
  issue(g,0,[],"Flank west and attack HQ");
  assert.equal(network(g.outposts,g.front.bridges,0).size,4);
  assert.ok(demolish(g,0,1));
  await match.local({type:"front",action:"demolish",index:0});
  assert.equal(g.front.bridges[0],450);
  assert.equal(g.players[0].resources,500-api.DEMO_COST);
  assert.ok(!g.outposts[0].linked&&g.outposts[4].linked);
  assert.ok(oil>api.playerBonus(g,0).income);
  const cell=400*520+144;
  assert.equal(g.passGrid[cell],0);
  assert.equal(g.passGrid[cell+114],1);
  g.tick=65;review(g,0,()=>[],false);
  assert.equal(cmd.order.lane,1);
  assert.match(cmd.order.reaction,/Bridge down/);
  g.front.bridges[0]=1;
  assert.ok(beforeTick(g));applyBridges(g);
  assert.equal(g.passGrid[cell],1);
  assert.equal(link(g)[0].size,4);
  g.outposts[3].owner=g.outposts[5].owner=0;
  g.front.bridges[0]=10;
  assert.equal(link(g)[0].size,6,"alternative east route keeps west supplied");
});
test("a contested sector stalls, then builders capture and advance the command queue",async()=>{
  const {g}=await setup();
  const at=g.outposts[6],a=g.units.find(u=>u.owner===0),b=g.units.find(u=>u.owner===1);
  Object.assign(a,{x:at.x,y:at.y,camp:"builder",unit:"humvee"});
  Object.assign(b,{x:at.x+5,y:at.y,unit:"gunner"});
  issue(g,0,[],"Secure west factory then take east radar");
  for(g.tick=1;g.tick<=25;g.tick++)afterTick(g,()=>[]);
  assert.equal(at.capProgress,0);
  b.y=20;
  for(;g.tick<=70;g.tick++)afterTick(g,()=>[]);
  assert.ok(at.linked&&at.owner===0);
  review(g,0,()=>[],false);
  assert.equal(g.front.commands[0].order.focus,5);
  issue(g,0,[],"Attack HQ and withdraw if 3 units die");
  g.front.commands[0].lost+=3;
  g.tick+=62;review(g,0,()=>[],false);
  assert.equal(g.front.commands[0].order.focus,-2);
});
test("strike aircraft destroy hostile installations unless intercepted by active radar",async()=>{
  const {g}=await setup();
  g.players[0].resources=500;
  const a=g.outposts[3];
  a.owner=1;g.outposts[1].owner=1;link(g);
  assert.equal(api.strike(g,0,3),"");
  assert.equal(g.players[0].resources,280);
  assert.equal(g.front.flights[0].end-g.tick,40);
  assert.equal(g.front.commands[0].nextStrike,550);
  assert.ok(api.strike(g,0,3));
  for(g.tick=1;g.tick<=81;g.tick++){beforeTick(g);afterTick(g,()=>[]);}
  assert.equal(a.owner,-1);
  assert.ok(a.ruinedUntil>g.tick);
  a.owner=1;a.hp=a.maxHp;a.ruinedUntil=0;
  g.outposts[2].owner=1;
  g.outposts[0].owner=1;
  g.tick=590;link(g);
  assert.equal(api.strike(g,0,2),"");
  const original=structuredClone(g.front.flights[0]);
  let intercept;
  for(;g.tick<=695;g.tick++){
    beforeTick(g);afterTick(g,()=>[]);
    const lock=g.front.flights.find(f=>f.stopped);
    if(lock&&!intercept){
      intercept=structuredClone(lock);
      assert.equal(lock.end-g.tick,api.INTERCEPT_TICKS);
      const a=api.flyingAt(lock,g.tick),b=api.flyingAt(original,g.tick);
      assert.ok(api.dist(a,b)<1e-6,"no teleport on radar lock");
      assert.ok(api.dist(a,api.flyingAt(lock,g.tick+api.INTERCEPT_TICKS/2))>0,"bomber keeps moving during interception");
    }
  }
  assert.ok(intercept?.battery);
  assert.equal(g.outposts[2].hp,g.outposts[2].maxHp);
  assert.ok(g.front.commands[0].reports.some(e=>/intercepted/.test(e.text)));
});
test("darkness reduces vision, rain affects accuracy and movement, the cycle is repeatable",()=>{
  const dry=climate(0,1),dark=climate(900,1);
  assert.equal(dry.light,"Day");
  assert.ok(dark.rain&&dark.light==="Night");
  assert.ok(dark.accuracy<dry.accuracy&&dark.vision<dry.vision&&dark.speed<dry.speed);
  assert.deepEqual(climate(19800,1),dry);
});
test("losing all territory with one HP left and a full battlefield cannot end a game",async()=>{
  const {match,g,events}=await setup();
  for(const a of g.outposts)a.owner=1;
  for(let i=g.units.length;i<400;i++)api.spawnUnit(g,i%2,null,"turret",{x:30+i%16*28,y:80+Math.floor(i/16)*23});
  assert.equal(g.units.length,2*api.CAP);
  // Even an old checkpoint with a decisive control lead cannot award victory.
  Object.assign(g.front,{score:[0,12000],victory:1,rate:3});
  g.bases[0].hp=1;
  g.tick=5999;
  await match.advance(100);
  assert.equal(match.room.over,false);
  assert.equal(g.units.length,2*api.CAP);
  assert.equal(g.bases[0].hp,1);
  assert.ok(!events.some(m=>m.type==="gameover"));
});
test("only a destroyed HQ ends the match, including simultaneous destruction",async()=>{
  for(const [home,enemy,won,draw] of [[0,90,false,false],[90,0,true,false],[0,0,false,true]]){
    const {match,g,events}=await setup();
    g.bases[0].hp=home;g.bases[1].hp=enemy;
    await match.advance(300);
    assert.equal(match.room.over,true);
    assert.deepEqual(events.filter(m=>m.type==="gameover"),[{type:"gameover",won,draw}]);
  }
});
test("a short-range attacker closes the final seven cells and destroys an undefended HQ",async()=>{
  const {match,g,events}=await setup();
  g.units.length=0;
  const base=g.bases[1];
  base.hp=1;
  api.spawnUnit(g,0,"aggressive","gunner",{x:base.x,y:base.y+7});
  const order=issue(g,0,g.units,"Attack HQ");
  order.phase=order.route.length-1;
  await match.advance(10000,100);
  assert.ok(base.hp<=0);
  assert.ok(events.some(m=>m.type==="gameover"&&m.won));
});
test("reviewing a siege keeps units across the river heading for the HQ",async()=>{
  const {g}=await setup();
  for(const a of g.outposts)a.owner=0;
  link(g);
  const op=issue(g,0,[]);
  assert.equal(op.focus,-3);
  op.phase=op.route.length-1;
  g.tick+=600;
  review(g,0,()=>[],false);
  assert.equal(g.front.commands[0].order.phase,op.route.length-1);
  const attacker=g.units.find(u=>u.owner===0);
  attacker.camp="defensive";attacker.id=5;
  g.outposts[0].hp--;
  assert.deepEqual(api.destination(g,attacker),api.hq(1));
});
test("a connected artillery post fires only at observed hostiles",async()=>{
  const {g}=await setup();
  const gun=g.outposts[4];gun.owner=0;g.outposts[6].owner=0;
  const enemy=g.units.find(u=>u.owner===1);
  enemy.x=gun.x+20;enemy.y=gun.y+40;enemy.unit="gunner";
  g.tick=80;afterTick(g,()=>[]);
  assert.equal(g.front.flights.length,0);
  g.tick+=130;afterTick(g,p=>p===0?[enemy]:[]);
  assert.equal(g.front.flights.length,1);
  const hp=enemy.hp;
  g.tick+=19;beforeTick(g);
  assert.ok(enemy.hp<hp);
});

test("letting a scout prompt expire preserves a rally but choosing scout overrides it",async()=>{
  const {g}=await setup();
  for(const explicit of [false,true]){
    const runner=api.createDecisionRunner(0);
    let question;
    g.tick=100;
    runner.maybe(g,msg=>{question=msg},()=>{},()=>{});
    assert.ok(question.options.some(o=>o.key==="scout"));
    const flag={x:260,y:20,supply:true,until:430};
    g.players[0].rally=flag;
    g.tick+=question.expiresInSec*10;
    if(explicit)runner.answer(g,question.id,"scout",()=>{},()=>{});
    else runner.maybe(g,()=>{},()=>{},()=>{});
    assert.equal(g.players[0].rally,explicit?null:flag);
  }
});

test("an unanswered threat alert cannot lock a whole army on defense",async()=>{
  const {g}=await setup();
  const decision=api.createDecisionRunner(0);
  let prompt;
  g.bases[0].hp=100;
  const reviewAt=tick=>{
    g.tick=tick;
    decision.maybe(g,msg=>{prompt=msg},()=>{},()=>{});
  };
  reviewAt(100);
  assert.ok(prompt.options.some(o=>o.key==="hold"));
  reviewAt(100+prompt.expiresInSec*10);
  assert.equal(g.players[0].fieldOrder,null);
  const manual=api.createDecisionRunner(0);
  manual.maybe(g,msg=>{prompt=msg},()=>{},()=>{});
  manual.answer(g,prompt.id,"hold",()=>{},()=>{});
  assert.equal(g.players[0].fieldOrder.kind,"defend");
});
