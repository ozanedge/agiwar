import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
  export * from "./apps/web/src/fieldOrders";
  export {rallyDuty,siteRally} from "./apps/web/src/rallyDuty";
  export {menuPosition} from "./apps/web/src/fieldMenu";
  export {flightHeight} from "./apps/web/src/weapons";
  export {elevationAt} from "./shared/terrain";
  export {bridge,depots,hq,newFront,BOMB_COST,DEMO_COST} from "./shared/front";
  export {session} from "./server/src/session";
  export {destination,link,demolish} from "./server/src/campaign";
  export {bridgeImpact,siteImpact,groundSupply,pushSupply} from "./apps/web/src/supply";
`},bundle:true,loader:{".css":"empty"},format:"esm",define:{"process.env":"{}"},write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const {groundCell,targetAt,fieldOrders,menuPosition,hq,bridge}=api;
function fixture(){
  const {commands,...front}=api.newFront(135);
  return {gridW:520,gridH:800,seed:135,resources:500,you:0,tick:5,faction:"anthropic",units:[],
    bases:[{...hq(0),owner:0,hp:500,maxHp:500}],outposts:api.depots(),front:{...front,command:commands[0],strength:0}};
}
const world=({x,y})=>({x:(x-y)*4.5,y:(x+y)*2.25-api.elevationAt(x,y,135,520,800)});
const pick=(s,p,tactical=false)=>targetAt(s,world(p),1.2,tactical,()=>undefined);
const describe=(s,t)=>fieldOrders(s,t,undefined,false);
const choice=(s,t,icon)=>describe(s,t)?.rows.find(r=>r.icon===icon);

test("terrain inversion, both views, and all four edges at desktop and phone sizes",()=>{
  const s=fixture();
  for(const p of [{x:260,y:711},{x:325,y:201},{x:144,y:400},{x:375,y:660}])
    assert.deepEqual(groundCell(s,world(p)),p);
  assert.equal(groundCell(s,{x:-4000,y:-1000}),null);
  for(const simple of [true,false]){
    assert.equal(pick(s,s.outposts[6],simple).index,6);
    assert.equal(pick(s,hq(0),simple).kind,"base");
    assert.notEqual(pick(s,hq(1),simple)?.kind,"base","do not reveal a hidden HQ");
    assert.equal(pick(s,bridge(1),simple).kind,"bridge");
    assert.equal(pick(s,bridge(2),simple).kind,"ground","the ford cannot be demolished");
  }
  for(const [w,h] of [[360,400],[1100,640]])for(const x of [0,w/2,w])for(const y of [0,h/2,h]){
    const pt=menuPosition({x,y},w,h,248,280);
    assert.ok(pt.x>=8&&pt.y>=8&&pt.x+248<=w-8&&pt.y+280<=h-8);
  }
});

test("pick a gliding jet at altitude, keep its identity, and drop it when visibility is lost",()=>{
  const s=fixture(),jet={id:45,unit:"jet",owner:1,x:208,y:480,hp:20,maxHp:23};
  s.units.push(jet);
  const rendered=world({x:194,y:490});
  const t=targetAt(s,{x:rendered.x,y:rendered.y-api.flightHeight("jet")},1,false,()=>rendered);
  assert.equal(t.id,45);
  assert.deepEqual(choice(s,t,"inspect").action,{type:"inspect",id:45});
  jet.y=465;
  assert.deepEqual(choice(s,t,"flag").action,{type:"setRally",x:208,y:465});
  const icon=world(jet);icon.y-=api.flightHeight("jet");
  assert.equal(targetAt(s,icon,1,true,()=>rendered).id,45);
  s.units.length=0;
  assert.equal(describe(s,t),null);
});

test("post ownership, raid availability and bridge control are checked against the current snapshot",()=>{
  const s=fixture(),a=s.outposts[3],t=pick(s,a);
  assert.deepEqual(choice(s,t,"flag").action,{type:"front",action:"secure",index:3});
  assert.equal(choice(s,t,"plane").detail,api.BOMB_COST+" cr");
  s.resources=0;assert.ok(choice(s,t,"plane").blocked);
  s.resources=500;s.front.command.nextStrike=s.tick+50;
  assert.match(choice(s,t,"plane").blocked,/5s/);
  s.tick+=50;assert.ok(!choice(s,t,"plane").blocked);
  a.owner=s.you;
  assert.equal(describe(s,t),null,"a captured site must invalidate the previous order menu");
  assert.equal(choice(s,pick(s,a),"shield").action.action,"defend");
  assert.equal(choice(s,pick(s,a),"plane"),undefined);
  assert.equal(choice(s,pick(s,a),"shield").hint,"No air cover");
  s.units=[{unit:"rocket",x:a.x+24,y:a.y,hp:1,owner:s.you}];
  assert.match(choice(s,pick(s,a),"shield").hint,/Air cover/);
  s.units=[];
  const west=pick(s,bridge(0));
  assert.ok(choice(s,west,"blast").blocked);
  s.units=[{...bridge(0),owner:0,unit:"jet"}];
  assert.ok(choice(s,west,"blast").blocked);
  s.units[0].unit="tank";
  assert.ok(!choice(s,west,"blast").blocked);
  assert.equal(choice(s,west,"blast").detail,api.DEMO_COST+" cr");
  s.front.bridges[0]=150;
  assert.ok(choice(s,west,"blast").blocked);
});

test("Combat rally splits engineers off to supply the push, then regroups them",async()=>{
  const states=[],m=api.session(732,10000,0,false,e=>{if(e.type==="state")states.push(e)});
  m.add([0,1].map(player=>({player,id:player+1,elapsed:1,
    payload:JSON.stringify([{type:"chooseArmyDoctrine",id:"ironclad"}])})));
  await m.advance(500,5);
  const g=m.room.game,s=states.at(-1);
  const options=fieldOrders(s,{kind:"ground",point:hq(1)},undefined,false).rows;
  assert.deepEqual(options.slice(0,2).map(c=>c.label),["Combat rally","Rally everyone"]);
  const action=choice(s,{kind:"ground",point:hq(1)},"supply").action;
  assert.deepEqual(action,{type:"setRally",...hq(1),supply:true});
  m.add([0,1].map(player=>({player,id:player+3,elapsed:501,
    payload:JSON.stringify([{...action,...hq(1-player)}])})));
  await m.advance(1000,5);
  assert.equal(states.at(-1).rally.supply,true);
  assert.equal(states.at(-1).rally.until,305);
  for(const p of [0,1]){
    const engineer=g.units.find(u=>u.owner===p&&u.camp==="builder");
    const tank=g.units.find(u=>u.owner===p&&u.camp==="aggressive");
    const rally=g.players[p].rally;
    assert.equal(api.destination(g,tank),rally);
    const site=api.destination(g,engineer);
    assert.equal(site.owner,-1);
    assert.ok((p===0?site.y>600:site.y<200),"first secure a link from HQ");
    site.ruinedUntil=100;
    assert.notEqual(api.destination(g,engineer),site);
    site.ruinedUntil=0;
  }
  const u=g.units.find(u=>u.owner===0&&u.camp==="builder"),posts=g.outposts;
  for(const a of posts)a.owner=1;
  assert.equal(api.destination(g,u),g.players[0].rally,"no neutral site remains");
  posts[4].owner=posts[6].owner=0;
  posts[2].owner=posts[3].owner=-1;
  // Compare a west link against the engineer's preferred east lane.
  Object.assign(u,{x:260,y:405,id:3});
  api.link(g);
  assert.equal(api.destination(g,u),posts[2],"connect the west lane");
  g.front.bridges[0]=100;
  assert.equal(posts[4].linked,true);
  assert.equal(api.destination(g,u),posts[3],"a broken bridge cannot extend a link");
  Object.assign(u,{x:posts[2].x,y:posts[2].y});
  assert.equal(api.destination(g,u),posts[2],"finish a capture in progress");
  await m.local({...action,supply:false});
  assert.equal(api.destination(g,u),g.players[0].rally,"regular rally brings everyone");
  await m.local(action);
  await m.local({type:"front",action:"cancelRally",index:0});
  assert.equal(g.players[0].rally,null);
  assert.equal(g.players[1].rally.supply,true);
});

test("rally, cancel, HQ, automatic command and both turret types execute in the game session",async()=>{
  for(const faction of ["anthropic","openai"]){
    const events=[],session=api.session(732,10000,0,true,e=>events.push(e));
    await session.local({type:"chooseArmyDoctrine",id:"balanced",faction});
    const s=events.findLast(m=>m.type==="state"),g=session.room.game;
    g.players[0].resources=s.resources=500;
    const t={kind:"ground",point:{x:288,y:745}};
    const order=g.front.commands[0].order;
    await session.local(choice(s,t,"flag").action);
    assert.deepEqual(g.players[0].rally,{...t.point,until:g.tick+300});
    s.rally=t.point;
    await session.local(choice(s,t,"resume").action);
    assert.equal(g.players[0].rally,null);
    assert.equal(g.front.commands[0].order,order);
    s.rally=null;
    for(const owner of [0,1]){
      const point=hq(owner);
      if(owner)s.bases.push({...point,owner,hp:500,maxHp:500});
      await session.local(choice(s,{kind:"base",point,owner},owner?"attack":"shield").action);
      const plan=g.front.commands[0].order;
      assert.equal(plan.focus,owner?-3:-2);
      assert.ok(plan.manual);
      s.front.command.order=plan;
      await session.local(choice(s,t,"resume").action);
      assert.equal(g.front.commands[0].order.manual,false);
    }
    const row=choice(s,t,"tower");
    assert.ok(!row.blocked,row.blocked);
    assert.equal(row.action.unit,faction==="anthropic"?"turret":"nod_turret");
    await session.local(row.action);
    assert.equal(g.units.at(-1).unit,row.action.unit);
    assert.equal(g.players[0].resources,500-parseInt(row.detail));
    const count=g.units.length;
    await session.local({...row.action,unit:"baseturret"});
    assert.equal(g.units.length,count);
    assert.ok(choice(s,{kind:"ground",point:{x:200,y:210}},"tower").blocked);
  }
});

test("bridge previews match actual demolition for both sides and respect a second route",async()=>{
  const m=api.session(42,10000,0,true,()=>{});
  await m.local({type:"chooseArmyDoctrine",id:"ironclad"});
  const g=m.room.game;
  for(const i of [6,4,2,0])g.outposts[i].owner=0;
  g.players[0].resources=500;
  const size=()=>api.link(g)[0].size;
  const before=size();
  const view={...fixture(),front:{...g.front,command:g.front.commands[0]},outposts:g.outposts};
  const enemy={...view,you:1,front:{...g.front,command:g.front.commands[1]}};
  const t={kind:"bridge",index:0,point:bridge(0)};
  assert.match(describe(view,t).status,/You lose supply to 2 sites/);
  assert.match(describe(enemy,t).status,/Enemy loses supply to 2 sites/);
  assert.match(api.siteImpact(view,4),/Losing it isolates 2 sites/);
  assert.match(api.siteImpact(enemy,4),/Destroying it isolates 2 sites/);
  assert.deepEqual(g.front.bridges,[0,0,0],"forecast is side-effect free");
  assert.equal(api.demolish(g,0,0),"");
  assert.equal(before-size(),2);
  assert.match(describe(view,t).status,/Reopens in 45s/);
  g.front.bridges[0]=0;
  g.outposts[3].owner=g.outposts[5].owner=0;
  assert.equal(size(),6);
  assert.equal(api.bridgeImpact(view,0),"No sites lose supply");
  assert.equal(api.siteImpact(view,2),"Losing it isolates 1 site behind it");
  g.outposts[6].owner=-1;
  assert.equal(size(),0);
  assert.equal(api.siteImpact(view,6),"Capture reconnects 5 sites");
  assert.equal(api.bridgeImpact(view,0),"No sites lose supply");
  assert.equal(api.siteImpact(view,1),"No route to your HQ yet");
});

test("raid advice tracks public radar and only visible, operational air defenses",()=>{
  const s=fixture(),a=s.outposts[0],t=pick(s,a);
  const air=()=>choice(s,t,"plane");
  const radar=s.outposts[2];
  Object.assign(radar,{owner:1,linked:true});
  assert.match(air().hint,/West Radar/);
  assert.equal(air().blocked,undefined);
  assert.deepEqual(air().action,{type:"front",action:"strike",index:0});
  radar.linked=false;
  assert.ok(!air().hint);
  const launcher={owner:1,hp:2,unit:"rocket",x:a.x,y:a.y};
  s.units=[launcher];
  assert.match(air().hint,/Rocket Trooper/);
  launcher.disabledUntil=s.tick+41;
  assert.ok(!air().hint,"disabled until after arrival");
  launcher.disabledUntil=s.tick+40;
  assert.match(air().hint,/Rocket Trooper/,"active at the last instant");
  launcher.owner=0;
  assert.ok(!air().hint);
  launcher.owner=1;launcher.hp=0;
  assert.ok(!air().hint);
  launcher.hp=1;launcher.unit="gunner";
  assert.ok(!air().hint);
  launcher.unit="rocket";s.units=[];
  assert.ok(!air().hint,"losing contact removes the warning");
});

test("fire support shows all ground contacts, specialty counts and delay before spending",()=>{
  for(const you of [0,1]){
    const s=fixture(),point={x:260,y:400},t={kind:"ground",point};
    s.you=you;
    const at=(unit,dx,owner=1-you,hp=100)=>({unit,x:point.x+dx,y:point.y,owner,hp});
    s.units=[at("gunner",0),at("gunner",64),at("gunner",65),
      at("tank",30,you),at("jet",5),at("turret",10,1-you,0)];
    const cluster=()=>choice(s,t,"cluster"),siege=()=>choice(s,t,"siege");
    assert.equal(siege().blocked,undefined);
    assert.match(siege().hint,/1 in zone · 0 vehicles or buildings/);
    assert.match(siege().hint,/Impact in 3.5s · 15s unit disable/);
    assert.match(cluster().hint,/2 in zone · 2 infantry/);
    assert.match(cluster().hint,/3 waves from 2.5s · 15s unit disable/);
    s.units=[at("tank",44),at("turret",0),at("gunner",45)];
    assert.match(siege().hint,/2 in zone · 2 vehicles or buildings/);
    assert.match(cluster().hint,/3 in zone · 1 infantry/);
    s.units.pop();
    assert.match(cluster().hint,/2 in zone · 0 infantry/);
    s.units=[];
    assert.match(cluster().blocked,/No ground targets/);
    assert.match(siege().blocked,/No ground targets/);
  }
});

test("outposts are targets but the preview never promises a unit disable on a bare site",()=>{
  const s=fixture(),post=s.outposts[2];
  post.owner=1;
  const t={kind:"post",point:post,index:2,owner:1};
  for(const icon of ["cluster","siege"]){
    const row=choice(s,t,icon);
    assert.equal(row.blocked,undefined);
    assert.match(row.hint,/1 outpost in zone/);
    assert.match(row.hint,/Damage only/);
    assert.doesNotMatch(row.hint,/disable/);
  }
  s.units=[{unit:"gunner",owner:1,hp:70,x:post.x,y:post.y}];
  assert.match(choice(s,t,"siege").hint,/2 in zone · 1 vehicle or building/);
  assert.match(choice(s,t,"cluster").hint,/2 in zone · 1 infantry/);
  post.hp=0;
  assert.match(choice(s,t,"siege").hint,/1 in zone · 0 vehicles or buildings/);
});

test("Combat rally at a site keeps engineers on supply duty without replacing Secure or Defend",()=>{
  for(const you of [0,1]){
    const s=fixture();
    s.you=you;
    for(const [index,post] of s.outposts.entries()){
      for(const owner of [-1,0,1]){
        post.owner=owner;
        const t={kind:"post",index,owner,point:{x:0,y:0}};
        const rally=choice(s,t,"supply");
        assert.equal(rally?.label,"Combat rally");
        assert.deepEqual(rally.action,{type:"setRally",x:post.x,y:post.y,supply:true});
        assert.equal(rally.blocked,undefined);
        assert.equal(choice(s,t,owner===you?"shield":"flag").action.action,owner===you?"defend":"secure");
        post.owner=(owner+1)%2;
        assert.equal(describe(s,t),null);
      }
    }
  }
});

test("field menu reports ground supply at the rally without restricting either order",()=>{
  for(const you of [0,1]){
    const s={...fixture(),you};
    const target={kind:"ground",point:hq(1-you)};
    const menu=describe(s,target);
    assert.match(menu.status,/Ground isolated here/);
    assert.match(menu.status,/26% speed/);
    assert.match(menu.status,/30% damage/);
    assert.ok(menu.rows.filter(r=>r.action.type==="setRally").every(r=>!r.blocked));
    for(const i of [0,2,4,6])Object.assign(s.outposts[i],{owner:you,linked:true});
    const name=s.outposts[you?6:0].bonus.label;
    assert.ok(describe(s,target).status.includes(name));
    assert.match(describe(s,{kind:"ground",point:hq(you)}).status,/Supplied by HQ/);
  }
});

test("ground supply and capture counts agree with the server for both seats and all road states",()=>{
  // The server's link pass is the oracle. Cache each set of owned sites,
  // then check neutral/enemy permutations without duplicating the route solver.
  for(const you of [0,1])for(const west of [0,60])for(const east of [0,40]){
    const goal=hq(1-you),home=hq(you);
    const g={you,tick:10,outposts:api.depots(),bases:[hq(0),hq(1)],front:api.newFront(2),
      units:[goal,home,{x:260,y:home.y+(you?192:-192)},{x:260,y:home.y+(you?193:-193)},
        ...[144,378].flatMap(x=>[294,399,400,401,504].map(y=>({x,y})))]
        .map(point=>({...point,owner:you,unit:"tank"}))};
    g.front.bridges=[west,east,0];
    const linked=[],supplied=[];
    for(let owned=0;owned<256;owned++){
      g.outposts.forEach((a,i)=>a.owner=owned&(1<<i)?you:-1);
      api.link(g);
      linked[owned]=g.outposts.map(a=>a.linked);
      supplied[owned]=!g.units[0].isolated;
      for(const u of g.units)assert.equal(!!api.groundSupply(g,u),!u.isolated);
    }
    // Enumerate potential captures independently of the UI path finder.
    const minimum=linked.map((_,owned)=>{
      let best=Infinity;
      for(let mask=owned;mask<256;mask++){
        if((mask&owned)!==owned||!supplied[mask])continue;
        best=Math.min(best,(mask^owned).toString(2).replaceAll("0","").length);
      }
      return best;
    });
    for(let state=0;state<3**8;state++){
      let owned=0;
      g.outposts.forEach((a,i)=>{
        a.owner=Math.floor(state/3**i)%3-1;
        if(a.owner===you)owned|=1<<i;
      });
      g.outposts.forEach((a,i)=>a.linked=linked[owned][i]);
      const {source,missing}=api.pushSupply(g);
      assert.equal(!!source,supplied[owned]);
      assert.equal(missing.length,Number.isFinite(minimum[owned])?minimum[owned]:0);
      for(const i of missing){
        assert.equal(owned&(1<<i),0);
        owned|=1<<i;
        assert.equal(linked[owned][i],true,"each suggested capture must connect as it is taken");
      }
      assert.equal(supplied[owned],!!source||missing.length>0);
    }
  }
});

test("push preview prefers neutral sites and waits for ruins to reopen",()=>{
  const s=fixture();
  s.outposts[6].owner=1;
  assert.deepEqual(api.pushSupply(s).missing,[7,5,3,1]);
  s.outposts[7].ruinedUntil=s.tick+1;
  assert.deepEqual(api.pushSupply(s).missing,[6,4,2,0]);
  s.outposts[6].ruinedUntil=s.tick+1;
  assert.deepEqual(api.pushSupply(s).missing,[]);
  s.tick++;
  assert.deepEqual(api.pushSupply(s).missing,[7,5,3,1]);
});

test("inspectors explain wounded units at home and in transit, with disable taking priority",()=>{
  const s=fixture();
  const u={...hq(0),id:42,unit:"gunner",owner:0,hp:1,maxHp:40,retreating:true};
  s.units=[u];
  const inspect=()=>describe(s,{kind:"unit",id:42,point:u}).status;
  assert.match(inspect(),/Wounded · at HQ/);
  u.y-=120;
  assert.match(inspect(),/Wounded · retreating/);
  u.disabledUntil=s.tick+150;
  assert.match(inspect(),/Disabled 15s/);
  assert.doesNotMatch(inspect(),/Wounded/);
  u.disabledUntil=undefined;
  u.owner=1;
  assert.doesNotMatch(inspect(),/Wounded/);
});

test("rally hints count neutral sites only once ruins reopen",()=>{
  const s=fixture(),target={kind:"ground",point:{x:222,y:100}};
  for(const site of s.outposts)site.owner=0;
  Object.assign(s.outposts[0],{owner:-1,ruinedUntil:s.tick+1});
  assert.match(choice(s,target,"supply").hint,/until a site opens/);
  s.tick++;
  assert.match(choice(s,target,"supply").hint,/1 neutral site$/);
  s.outposts[1].owner=-1;
  assert.match(choice(s,target,"supply").hint,/2 neutral sites$/);
  assert.match(choice(s,target,"flag").hint,/Engineers follow the flag/);
});

for(const p of [0,1])test("switching an active flag releases only friendly engineers on side "+p,async()=>{
  const states=[],m=api.session(1804,10000,p,false,e=>{if(e.type==="state")states.push(e)});
  const queue=(player,id,elapsed,order)=>m.add([{id,player,elapsed,payload:JSON.stringify([order])}]);
  const point={x:163,y:355};
  for(const i of [0,1])queue(i,i+1,1,{type:"chooseArmyDoctrine",id:"ironclad"});
  await m.advance(500,5);
  for(const i of [0,1])queue(i,i+3,501,{type:"setRally",...point});
  await m.advance(12000,115);
  const g=m.room.game,view=states.at(-1),other=g.players[1-p].rally;
  assert.equal(view.you,p);
  assert.equal(view.rally.until,305);
  const engineer=g.units.find(u=>u.owner===p&&u.camp==="builder");
  assert.equal(api.destination(g,engineer),g.players[p].rally);
  const {convert}=api.rallyDuty(view);
  assert.deepEqual(convert,{type:"setRally",...point,supply:true});
  queue(p,5,12001,convert);
  await m.advance(12500,5);
  assert.deepEqual(states.at(-1).rally,{...point,supply:true,until:420});
  assert.equal(api.rallyDuty(states.at(-1)).convert,null);
  assert.equal(api.destination(g,engineer).owner,-1);
  assert.equal(api.destination(g,g.units.find(u=>u.owner===p&&u.camp==="aggressive")),g.players[p].rally);
  assert.deepEqual(other,{...point,until:305});
  assert.equal(g.players[1-p].rally,other);
});

test("field tactic is a persistent status on spotted units, separate from the disable clock",()=>{
  const s=fixture(),u={id:20,camp:"recon",unit:"gunner",x:200,y:400,hp:12,maxHp:18,owner:1,
    overrideUntil:s.tick+2,overrideLabel:"Recon · No retreat"};
  s.units=[u];
  const t={kind:"unit",point:u,id:u.id};
  assert.equal(api.activeTactic(s,u),"Active · Recon · No retreat");
  assert.match(describe(s,t).status,/Active · Recon · No retreat/);
  assert.ok(!describe(s,t).rows.some(r=>r.action.type==="cancelFieldOrder"));
  u.owner=s.you;
  u.disabledUntil=s.tick+150;
  assert.match(describe(s,t).status,/Disabled 15s.*Active · Recon · No retreat/);
  assert.ok(describe(s,t).rows.some(r=>r.action.type==="cancelFieldOrder"));
  s.tick=u.overrideUntil;
  assert.equal(api.activeTactic(s,u),"");
  assert.ok(!describe(s,t).rows.some(r=>r.action.type==="cancelFieldOrder"));
  s.units=[];
  assert.equal(describe(s,t),null);
});

test("canceling from a marked unit restores camp behavior and preserves Combat rally in both seats",async()=>{
  for(const p of [0,1]){
    const states=[],m=api.session(332752+p,10000,p,false,e=>{if(e.type==="state")states.push(e);});
    m.add([0,1].map(player=>({player,id:player+1,elapsed:1,payload:JSON.stringify([{type:"chooseArmyDoctrine",id:player?"ember":"ironclad",pairedStart:true}])})));
    await m.advance(1000,10);
    m.add([{player:p,id:3,elapsed:1001,payload:JSON.stringify([
      {type:"setRally",...hq(1-p),supply:true},
      {type:"fieldOrder",order:{kind:"push",target:"aggressive",durationTicks:0,label:"Attack · No retreat"}}
    ])}]);
    await m.advance(2000,10);
    const flag=structuredClone(states.at(-1).rally);
    assert.ok(flag.supply);
    for(let tick=40;tick<=100;tick+=20){
      await m.advance(tick*100,20);
      const s=states.at(-1),unit=s.units.find(u=>u.owner===p&&u.camp==="aggressive");
      assert.equal(api.activeTactic(s,unit),"Active · Attack · No retreat");
      assert.ok(s.units.filter(u=>u.owner===p&&u.camp!=="aggressive").every(u=>!api.activeTactic(s,u)));
    }
    const s=states.at(-1),u=s.units.find(u=>u.owner===p&&u.camp==="aggressive");
    const t={kind:"unit",point:u,id:u.id};
    const menu=describe(s,t);
    const row=menu.rows.find(r=>r.label==="Cancel field tactic");
    assert.deepEqual(row.action,{type:"cancelFieldOrder"});
    assert.match(row.hint,/all affected units/);
    assert.ok(menu.rows.some(r=>r.label==="Cancel rally"));
    m.add([{player:p,id:4,elapsed:10001,payload:JSON.stringify([row.action])}]);
    await m.advance(11000,10);
    const after=states.at(-1);
    assert.equal(m.room.game.players[p].fieldOrder,null);
    assert.deepEqual(after.rally,flag);
    assert.ok(after.units.filter(u=>u.owner===p).every(u=>!api.activeTactic(after,u)));
    assert.ok(!describe(after,t)?.rows.some(r=>r.action.type==="cancelFieldOrder"));
  }
});

test("Operations lets either side rally to held sites without changing the Defend order",()=>{
  for(const you of [0,1]){
    const s=fixture();
    s.you=you;
    s.bases=[{...hq(you),owner:you,hp:400,maxHp:400}];
    const home=choice(s,{kind:"base",owner:you,point:hq(you)},"shield");
    assert.match(home.hint,/Engineers defend/);
    assert.equal(home.action.action,"defendHQ");
    for(const [index,a]of s.outposts.entries()){
      const t={kind:"post",owner:you,index,point:a};
      a.owner=you;
      assert.equal(choice(s,t,"shield").detail,"With engineers");
      assert.equal(choice(s,t,"shield").action.action,"defend");
      const msg=api.siteRally(s,index);
      assert.deepEqual(msg,choice(s,t,"supply").action);
      assert.deepEqual(msg,{type:"setRally",x:a.x,y:a.y,supply:true});
      a.hp=0;
      assert.equal(api.siteRally(s,index),null);
      a.hp=a.maxHp;
      a.ruinedUntil=s.tick+1;
      assert.equal(api.siteRally(s,index),null);
      a.ruinedUntil=s.tick;
      for(const owner of [-1,1-you]){
        a.owner=owner;
        assert.equal(api.siteRally(s,index),null);
      }
    }
    for(const index of [-1,8,9])assert.equal(api.siteRally(s,index),null);
  }
});

test("Attack HQ points to Combat rally only while neutral sites can draw engineers",()=>{
  const s=fixture(),target={kind:"base",owner:1,point:hq(1)};
  s.bases.push({...hq(1),owner:1,hp:400,maxHp:400});
  assert.match(choice(s,target,"attack").hint,/Combat rally prioritizes supply/);
  assert.deepEqual(choice(s,target,"supply").action,{type:"setRally",...hq(1),supply:true});
  for(const a of s.outposts)a.owner=0;
  assert.equal(choice(s,target,"attack").hint,undefined);
});
