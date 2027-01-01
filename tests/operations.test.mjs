import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

// These are unit tests with DOM and canvas spies. No rendering device is needed.
test("operations controls issue real commands and the timeline seeks recorded states",async()=>{
  const built=await build({stdin:{resolveDir:process.cwd(),contents:
    "export {draft} from './apps/web/src/staff'; export {operations} from './apps/web/src/operations'; export * from './shared/front';"},
    bundle:true,loader:{".css":"empty"},format:"esm",write:false});
  const {draft,operations,depots,newFront,plan}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
  const ids=new Map(),noop=()=>{},get=id=>ids.get(id);
  let draws=0;
  class Element{
    children=[];value="";style={};textContent="";classList={toggle:noop};matches=new Map();
    set id(id){this.name=id;ids.set(id,this);}
    get id(){return this.name;}
    set innerHTML(html){for(const m of html.matchAll(/\bid="([^"]+)"/g))new Element().id=m[1];}
    insertAdjacentHTML(where,html){this.innerHTML=html;}
    setAttribute(k,v){this[k]=v;}
    replaceChildren(){this.children=[];}
    appendChild(el){this.children.push(el);}
    prepend(el){this.children.unshift(el);}
    addEventListener(){} remove(){} after(){} click(){this.onclick();}
    focus(){this.focused=true;}
    showModal(){this.open=true;} close(){this.open=false;}
    querySelector(key){if(!this.matches.has(key))this.matches.set(key,new Element());return this.matches.get(key);}
    querySelectorAll(){return this.children;}
    strokes=new Set();
    boxes=[];
    getContext(){
      return this.context??=new Proxy({
        createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
        createRadialGradient:()=>({addColorStop:noop}),
        createLinearGradient:()=>({addColorStop:noop}),
        strokeRect:(...rect)=>this.boxes.push(rect),
        stroke:()=>{this.strokes.add(this.context.strokeStyle);draws++;}
      },{get:(t,k)=>t[k]??noop});
    }
  }
  for(const id of ["title","stage","order-input","endscreen","controls","left","right"])new Element().id=id;
  Object.assign(get("stage"),{clientWidth:750,clientHeight:500});
  const windowMock=new Element();
  const events={};
  windowMock.addEventListener=(name,handler)=>events[name]=handler;
  globalThis.HTMLTextAreaElement=class {};
  globalThis.HTMLInputElement=class {};
  globalThis.document={getElementById:get,createElement:()=>new Element(),body:new Element(),addEventListener:noop};
  globalThis.window=windowMock;
  try{
    const commands=[],shown=[];
    let camera={x:0,y:0,zoom:1};
    const ctrl=operations(get("stage"),c=>commands.push(c),()=>camera,c=>camera=c,(s,seek)=>shown.push([s.tick,seek]));
    const f=newFront(3),posts=depots(),cmd=f.commands[0];
    cmd.order=plan(posts,[],f.bridges,0,cmd,0,"Distract east, then flank west and attack HQ");
    const unit={owner:0,x:244,y:720,unit:"tank"};
    const s={tick:0,seed:3,you:0,resources:450,gridW:520,gridH:800,units:[unit],shots:[],deaths:[],bases:[{x:260,y:780,owner:0,hp:1,maxHp:500}],outposts:posts,
      front:{...f,command:cmd,strength:1,isolated:0}};
    assert.match((await draft(s,"Increase our income")).text,/Oil/);
    const local={availability:async()=>"available",create:async()=>({prompt:async()=>"[5,1]",destroy:noop})};
    assert.equal((await draft(s,"Take their resources",local)).text,"Secure West Oil then Attack HQ");
    const invalid={...local,create:async()=>({prompt:async()=>"[-1]",destroy:noop})};
    assert.equal((await draft(s,"Protect HQ",invalid)).text,"Defend HQ");
    ctrl.receive(structuredClone(s));
    assert.match(get("control-score").textContent,/HQ 1%.*0\/8 linked/);
    // Connect both armies to HQ and keep the remaining roads inactive.
    Object.assign(posts[0],{owner:1,linked:true});
    Object.assign(posts[6],{owner:0,linked:true});
    ctrl.receive(structuredClone(s));
    ctrl.frame(0,true);
    ctrl.frame(40,false);
    const field=get("stage").children.find(el=>el.className==="war-effects");
    get("ops-open").click();
    // Supply links, the planned advance and the diversion belong only on the full map.
    for(const ink of ["#43ffcf","#ff645f","#a6c9dc","#f0efff","#cda2ff"]){
      assert.ok(get("atlas").strokes.has(ink),"Operations shows route "+ink);
      assert.ok(!get("overview").strokes.has(ink),"minimap omits route "+ink);
      assert.ok(!field.strokes.has(ink),"battlefield omits route "+ink);
    }
    assert.equal(get("operations").open,true);
    assert.equal(get("places").children.length,10);
    assert.match(get("op-units").textContent,/1 mobile · 0 defenses/);
    const full=structuredClone(s);
    full.units=[...Array.from({length:180},(_,i)=>({...unit,id:i,unit:i<136?"railTower":"tank",hp:10})),
      {...unit,id:222,owner:1,unit:"turret",hp:10}];
    full.front.strength=180;
    ctrl.receive(full);
    assert.match(get("op-units").textContent,/180\/180 deployed · 44 mobile · 136 defenses/);
    assert.match(get("op-units").textContent,/limit reached/i);
    ctrl.receive(structuredClone(s));
    assert.doesNotMatch(get("op-units").textContent,/limit reached/i);
    // Inspecting the next link is advice, never a capture order.
    const beforeSupply=commands.length;
    assert.match(get("op-supply").textContent,/3 sites/);
    assert.match(get("op-supply").textContent,/30% damage/);
    assert.equal(get("op-link").hidden,false);
    get("op-link").click();
    assert.match(get("site-name").textContent,/West Artillery/);
    assert.ok(get("site-name").focused);
    const linked=structuredClone(s);
    for(const i of [0,2,4,6])Object.assign(linked.outposts[i],{owner:0,linked:true});
    ctrl.receive(linked);
    assert.match(get("op-supply").textContent,/West Oil/);
    assert.equal(get("op-link").hidden,true);
    ctrl.receive({...structuredClone(s),front:{...s.front,bridges:[80,70]}});
    assert.match(get("op-supply").textContent,/No open route/);
    assert.equal(get("op-link").hidden,true);
    assert.equal(commands.length,beforeSupply);
    ctrl.receive(structuredClone(s));
    get("places").children[1].click();
    const covered=structuredClone(s);
    for(const i of [1,3,5])Object.assign(covered.outposts[i],{owner:1,linked:true});
    ctrl.receive(covered);
    assert.match(get("op-risk").textContent,/East Radar/);
    assert.equal(get("op-bomb").disabled,false,"warnings leave launch authority with the player");
    get("places").children[8].click();
    assert.equal(get("op-risk").textContent,"","bridge selection clears the previous warning");
    get("places").children[1].click();
    ctrl.receive(structuredClone(s));
    assert.equal(get("op-risk").textContent,"","no hidden or stale air defense information");
    get("op-action").click();get("op-bomb").click();
    get("places").children[9].click();
    assert.equal(get("op-action").disabled,true,"no troops at east bridge");
    assert.match(get("site-info").textContent,/No sites lose supply/);
    const ready=structuredClone(s);
    for(const i of [7,5,3])Object.assign(ready.outposts[i],{owner:0,linked:true});
    ctrl.receive(ready);
    assert.equal(get("op-action").disabled,false);
    assert.match(get("site-info").textContent,/You lose supply to 1 site/);
    get("op-action").click();
    assert.deepEqual(commands,[{type:"front",action:"secure",index:1},{type:"front",action:"strike",index:1},{type:"front",action:"demolish",index:1}]);
    assert.equal(get("operations").open,true);
    get("op-flank").click();get("op-cut").click();
    assert.deepEqual(commands.slice(-2),[
      {type:"command",text:"Feint east, then flank west with tanks and attack HQ",maneuver:true},
      {type:"command",text:"Cut enemy supply lines",maneuver:true}
    ]);
    // A live rally overrides the operation until it expires or is cancelled.
    const atlas=get("atlas").strokes;
    atlas.clear();
    ctrl.receive({...structuredClone(s),rally:{x:260,y:780,until:300,supply:true}});
    assert.match(get("op-phase").textContent,/Guard our HQ.*30s/);
    assert.match(get("op-path").textContent,/Engineers/);
    assert.ok(!atlas.has("#f0efff")&&!atlas.has("#cda2ff"),"stale routes are hidden during a rally");
    assert.equal(get("op-cancel").disabled,false);
    assert.equal(get("op-guard")["aria-pressed"],"true");
    assert.equal(get("op-push")["aria-pressed"],"false");
    assert.ok(atlas.has("#ffca67"),"a gold marker replaces the previous route");
    get("op-cancel").click();
    assert.deepEqual(commands.at(-1),{type:"front",action:"cancelRally",index:0});
    for(const you of [0,1]){
      const home=you?20:780,away=800-home;
      ctrl.receive({...structuredClone(s),you,rally:{x:260,y:away,until:186,supply:true}});
      assert.match(get("op-phase").textContent,/Push enemy HQ.*19s/);
      const contact={...structuredClone(s),you,bases:[{...s.bases[0],owner:you,y:home}],rally:{x:260,y:away,until:186,supply:true},
        units:[{id:11,owner:1-you,x:266,y:home,unit:"tank",hp:60},
               {id:12,owner:1-you,x:285,y:home,unit:"gunner",hp:25}]};
      const before=commands.length;
      const banner=get("dispatch"),button=get("home-camera");
      ctrl.receive(contact);
      assert.equal(banner.querySelector("b").textContent,"2 ENEMIES NEAR HQ");
      assert.match(banner.querySelector("span").textContent,/Push enemy HQ.*19s/);
      assert.equal(button["data-contacts"],"2");
      assert.match(button["aria-label"],/Focus your HQ.*1 infantry.*1 armor/);
      assert.match(get("op-contacts").textContent,/1 infantry.*1 armor/);
      const incoming=structuredClone(contact);
      incoming.front.salvos=[{owner:1-you,weapon:"siege",start:0,x:260,y:home}];
      ctrl.receive(incoming);
      assert.match(banner.querySelector("b").textContent,/INCOMING/);
      assert.match(banner.querySelector("span").textContent,/Impact in 3.5s/);
      assert.equal(button["data-contacts"],"2");
      assert.match(banner.querySelector("span").textContent,/0 in zone/,"own HQ and hostile contacts do not count");
      incoming.units.push({id:33,unit:"tank",owner:you,hp:4,x:260,y:home});
      const oldCamera={...camera};
      ctrl.receive(incoming);
      assert.deepEqual(camera,oldCamera,"no forced camera moves");
      assert.match(banner.querySelector("span").textContent,/1 in zone/);
      assert.match(banner["aria-label"],/View.*siege missile.*1 unit/i);
      assert.equal(get("op-incoming").hidden,false);
      get("op-incoming").click();
      assert.equal(get("operations").open,false);
      assert.equal(get("director").textContent,"Director");
      const centered={...camera};
      assert.notDeepEqual(centered,oldCamera);
      assert.ok(camera.zoom>=.4&&camera.zoom<=1.36);
      get("home-camera").click();
      const atHome={...camera};
      events.keydown({key:"j",target:new HTMLTextAreaElement()});
      events.keydown({key:"j",ctrlKey:true});
      assert.deepEqual(camera,atHome,"typing and modifier keys never jump");
      events.keydown({key:"j",preventDefault:noop});
      assert.deepEqual(camera,centered);
      get("home-camera").click();
      banner.click();
      assert.deepEqual(camera,centered);
      assert.equal(get("operations").open,false);
      ctrl.receive({...contact,units:[]});
      banner.click();
      assert.equal(get("operations").open,true,"normal dispatch opens the map");
      assert.equal(get("op-incoming").hidden,true);
      assert.doesNotMatch(banner["aria-label"],/siege missile/i);
      assert.match(banner.querySelector("b").textContent,/GEN\./);
      assert.equal(get("op-contacts").textContent,"");
      assert.equal(button["data-contacts"],"");
      assert.doesNotMatch(button["aria-label"],/infantry/);
      const raid=structuredClone(contact),i=you?3:4,site=raid.outposts[i];
      site.owner=you;site.linked=true;
      const target=get("places").children[i];
      ctrl.receive(raid);target.click();
      assert.equal(target["data-air"],"open");
      assert.match(target["aria-label"],/No air cover/);
      assert.match(get("op-risk").textContent,/rocket troops/);
      const rocket={id:90,hp:50,x:site.x,y:site.y,owner:you,unit:"rocket"};
      raid.units.push(rocket);
      ctrl.receive(raid);
      assert.equal(target["data-air"],"");
      assert.match(get("op-risk").textContent,/Air cover/);
      const flight={x:site.x,y:site.y,owner:1-you,origin:{x:260,y:away},start:0,end:40,stopped:false};
      raid.front.flights=[flight];
      const prior={...camera};
      ctrl.receive(raid);
      assert.deepEqual(camera,prior);
      assert.equal(target["data-air"],"inbound");
      assert.match(banner.querySelector("b").textContent,/AIR RAID/);
      assert.ok(banner["aria-label"].includes(site.bonus.label));
      assert.match(get("op-incoming").textContent,/4.0s/);
      const contested=structuredClone(raid);
      contested.outposts[i].owner=-1;
      contested.units=[{...rocket,unit:"gunner",x:site.x+53,y:site.y+53}];
      ctrl.receive(contested);
      assert.match(banner.querySelector("span").textContent,/1 unit in zone/);
      assert.match(get("op-incoming")["aria-label"],/1 unit in zone/);
      assert.equal(target["data-air"],"inbound");
      assert.match(target["aria-label"],/Air raid inbound/);
      for(const id of ["overview","atlas"]){
        assert.deepEqual(get(id).boxes.at(-1),[site.x-54,site.y-54,108,108]);
      }
      ctrl.receive({...contested,units:[]});
      assert.equal(target["data-air"],"");
      assert.equal(get("op-incoming").hidden,true);
      assert.deepEqual(camera,prior);
      ctrl.receive({...raid,front:{...raid.front,salvos:incoming.front.salvos}});
      assert.match(banner["aria-label"],/siege missile/i);
      assert.equal(target["data-air"],"inbound");
      ctrl.receive(raid);
      events.keydown({key:"j",preventDefault:noop});
      assert.equal(get("operations").open,false);
      assert.notDeepEqual(camera,prior);
      flight.stopped=true;
      ctrl.receive(raid);
      assert.equal(get("op-incoming").hidden,true);
      assert.doesNotMatch(banner["aria-label"],/air raid/i);
      ctrl.receive({...contact,units:[]});
      get("ops-open").click();
      assert.equal(commands.length,before,"warnings never issue orders");
      const enemyCamera=get("enemy-camera"),scout=get("op-enemy");
      assert.equal(enemyCamera.hidden,true);
      const sight={...incoming,bases:[{owner:you,x:260,y:home,hp:300,maxHp:400},
        {owner:1-you,x:260,y:away,hp:99.8,maxHp:500}],
        units:[...incoming.units,{id:77,unit:"gunner",owner:you,hp:60,x:260,y:away}]};
      const last={...camera};
      ctrl.receive(sight);
      assert.equal(enemyCamera.hidden,false);
      assert.equal(get("enemy-percent").textContent,"20%");
      assert.match(scout.textContent,/Enemy HQ.*100.*500.*1.*nearby/);
      assert.match(enemyCamera["aria-label"],/Enemy HQ.*100.*500.*1.*nearby/);
      assert.equal(button["data-contacts"],"2");
      assert.match(banner.querySelector("b").textContent,/INCOMING/);
      assert.deepEqual(camera,last);
      for(const opt of [{ctrlKey:true},{shiftKey:true},{defaultPrevented:true},{repeat:true},{target:new HTMLInputElement()}])
        events.keydown({key:"e",...opt});
      assert.equal(get("operations").open,true);
      scout.click();
      assert.equal(get("operations").open,false);
      const ahead={...camera};
      assert.notDeepEqual(ahead,atHome);
      get("home-camera").click();
      enemyCamera.click();
      assert.deepEqual(camera,ahead);
      get("home-camera").click();
      events.keydown({key:"e",preventDefault:noop});
      assert.deepEqual(camera,ahead);
      ctrl.receive({...sight,bases:sight.bases.slice(0,1)});
      assert.ok(scout.hidden&&enemyCamera.hidden);
      assert.equal(get("enemy-percent").textContent,"");
      assert.equal(scout.textContent,"");
      assert.doesNotMatch(enemyCamera["aria-label"],/100|500/);
      get("home-camera").click();
      events.keydown({key:"e",preventDefault:()=>assert.fail("no sight")});
      enemyCamera.click();
      assert.deepEqual(camera,atHome);
      assert.equal(commands.length,before);
      get("ops-open").click();
      // The support camera is a view change only. Losing sight must immediately
      // remove any previous target, even when the launcher is still reloading.
      const spotted={...structuredClone(contact),outposts:depots(),resources:380,
        units:[{id:41,owner:1-you,unit:"tank",hp:10,x:260,y:380},
               {id:42,owner:1-you,unit:"gunner",hp:5,x:261,y:382}]};
      ctrl.receive(spotted);
      const view=get("support-camera"),group=get("op-group");
      assert.ok(view&&group,"both views show fire support status");
      assert.equal(get("support-ready").textContent,"Ready");
      assert.equal(get("support-view").textContent,"View 2");
      assert.match(view["aria-label"],/2 targets.*barrage radius/i);
      assert.match(get("op-support-status").textContent,/Both weapons ready/);
      group.click();
      assert.equal(get("operations").open,false);
      const atGroup={...camera};
      assert.notDeepEqual(atGroup,atHome);
      get("home-camera").click();
      events.keydown({key:"g",target:new HTMLInputElement()});
      events.keydown({key:"g",shiftKey:true});
      assert.deepEqual(camera,atHome);
      events.keydown({key:"g",preventDefault:noop});
      assert.deepEqual(camera,atGroup);
      get("home-camera").click();
      spotted.front.command.nextSalvo=spotted.tick+11;
      ctrl.receive(spotted);
      assert.equal(get("support-ready").textContent,"2s");
      view.click();
      assert.deepEqual(camera,atGroup,"players can scout during reload");
      get("home-camera").click();
      ctrl.receive({...spotted,units:[]});
      assert.equal(get("support-view").textContent,"No targets");
      assert.equal(group.disabled,true);
      events.keydown({key:"g",preventDefault:()=>assert.fail("no ground contacts")});
      view.click();
      assert.deepEqual(camera,atHome);
      assert.equal(commands.length,before);
      get("ops-open").click();
      const holding={...structuredClone(s),you,units:[],rally:null};
      holding.front.command.order=plan(holding.outposts,[],holding.front.bridges,you,holding.front.command,0,"defend HQ");
      ctrl.receive(holding);
      assert.match(get("op-rally-hint").textContent,/Engineers are defending HQ/);
      const post=holding.outposts[i],guard=get("op-site-rally"),bomb=get("op-bomb");
      const previous=holding.front.command.order;
      post.owner=-1;
      holding.front.command.order=plan(holding.outposts,[],holding.front.bridges,you,holding.front.command,0,"attack HQ");
      ctrl.receive(holding);
      assert.match(get("op-rally-hint").textContent,/Push enemy HQ.*claim neutral sites/);
      holding.front.command.order={...plan(holding.outposts,[],holding.front.bridges,you,holding.front.command,0,"secure",i),secureSite:true};
      ctrl.receive(holding);get("places").children[i].click();
      assert.match(get("site-info").textContent,/engineer will follow/);
      ctrl.receive({...holding,rally:{x:post.x,y:post.y,supply:true,until:300}});
      assert.doesNotMatch(get("site-info").textContent,/engineer will follow/);
      holding.front.command.order=previous;
      post.owner=you;
      ctrl.receive(holding);get("places").children[i].click();
      assert.equal(guard.hidden,false);
      assert.equal(bomb.hidden,true);
      assert.match(get("site-info").textContent,/Defend brings engineers/);
      const beforeGuard=commands.length;
      bomb.click();
      assert.equal(commands.length,beforeGuard,"a hidden raid cannot be issued");
      guard.click();
      assert.deepEqual(commands.at(-1),{type:"setRally",x:post.x,y:post.y,supply:true});
      assert.equal(get("operations").open,true);
      ctrl.receive({...holding,rally:{x:post.x,y:post.y,supply:true,until:300}});
      assert.equal(guard["aria-pressed"],"true");
      assert.match(guard.textContent,/Refresh/);
      assert.ok(get("op-phase").textContent.includes(post.bonus.label));
      assert.doesNotMatch(get("op-rally-hint").textContent,/Engineers are defending/);
      post.owner=1-you;
      ctrl.receive(holding);
      assert.equal(guard.hidden,true);
      assert.equal(bomb.hidden,false);
      guard.click();
      get("places").children[9].click();guard.click();
      assert.equal(commands.length,beforeGuard+1,"a stale control cannot rally to a captured post or a bridge");
      get("op-guard").click();get("op-push").click();
      assert.deepEqual(commands.slice(-2),[
        {type:"setRally",x:260,y:home,supply:true},
        {type:"setRally",x:260,y:away,supply:true}
      ]);
    }
    ctrl.receive({...structuredClone(s),rally:{x:123,y:456,until:8}});
    assert.match(get("op-phase").textContent,/Rally everyone.*123.*456.*1s/);
    assert.doesNotMatch(get("op-path").textContent,/keep capturing/);
    assert.doesNotMatch(get("op-rally-hint").textContent,/keep capturing/);
    const convert=get("op-convert");
    assert.equal(convert.hidden,false);
    const beforeSwitch=commands.length;
    convert.click();
    assert.deepEqual(commands.slice(beforeSwitch),[{type:"setRally",x:123,y:456,supply:true}]);
    const changed={...structuredClone(s),rally:{x:123,y:456,until:300,supply:true}};
    ctrl.receive(changed);
    assert.equal(convert.hidden,true);
    convert.click();
    assert.equal(commands.length,beforeSwitch+1);
    assert.match(get("op-phase").textContent,/Combat rally.*123.*456.*30s/);
    assert.match(get("op-path").textContent,/Engineers seek neutral sites/);
    const taken={...structuredClone(changed),outposts:changed.outposts.map(a=>({...a,owner:1}))};
    ctrl.receive(taken);
    assert.match(get("op-path").textContent,/Engineers join the rally until a site opens/);
    ctrl.receive({...structuredClone(s),rally:{x:123,y:456,until:0}});
    assert.equal(convert.hidden,true);
    convert.click();
    assert.equal(commands.length,beforeSwitch+1,"expired flags cannot be revived");

    ctrl.receive({...structuredClone(s),rally:{x:260,y:780,until:0,supply:true}});
    assert.equal(get("op-cancel").disabled,true);
    assert.ok(atlas.has("#f0efff")&&atlas.has("#cda2ff"),"the operation returns when a rally expires");
    const launched=structuredClone(s);
    launched.tick=2;
    launched.front.flights.push({origin:{x:260,y:780},x:378,y:144,owner:0,start:1,end:81,stopped:false});
    ctrl.receive(launched);
    assert.equal(get("operations").open,false,"accepted air raid reveals the battlefield");
    assert.equal(get("director").textContent,"Following");
    ctrl.frame(80,false);
    assert.ok(camera.zoom>1);
    get("director").click();
    assert.equal(get("director").textContent,"Director");
    get("director").click();
    ctrl.frame(100,false);
    assert.notEqual(camera.x,0);
    s.tick=40;s.front.command.reports=[{x:144,y:312,weight:5,tick:40,text:"West Bridge destroyed"}];
    s.front.weather={night:1,rain:true};
    s.front.flights=launched.front.flights;
    s.deaths.push({kind:"tank",x:170,y:240});
    ctrl.receive(structuredClone(s));ctrl.frame(300,false);
    assert.ok(draws>0);
    s.tick=100;s.front.flights=[];ctrl.receive(structuredClone(s));ctrl.results();
    get("endscreen").querySelector(".endbtns").children[0].click();
    assert.deepEqual(shown.at(-1),[0,true]);
    get("scrub").value="45";get("scrub").oninput();
    assert.deepEqual(shown.at(-1),[40,true]);
    get("reel-next").click();
    assert.equal(shown.at(-1)[0],2,"nearest recorded frame before the highlight lead-in");
    get("exit-reel").click();assert.equal(shown.at(-1)[0],100);
    assert.equal(get("controls").inert,false);

    // Capture can be visible one frame after automatic review replaced the order.
    for(const you of [0,1]){
      const i=you?0:7,away=you?780:20,posts=depots(),f=newFront(4),cmd=f.commands[you];
      const orders=[];
      const ui=operations(get("stage"),m=>orders.push(m),()=>camera,noop,noop);
      cmd.order={...plan(posts,[],f.bridges,you,cmd,0,"Secure",i),secureSite:true};
      const start={...s,seed:4,tick:90,you,units:[],outposts:posts,rally:null,
        front:{...f,command:cmd,strength:0,isolated:0}};
      const after=structuredClone(start);
      after.tick=94;
      const site=after.outposts[i];
      site.owner=you;site.linked=true;
      after.front.command.order=plan(after.outposts,[],f.bridges,you,cmd,94);
      const banner=get("dispatch"),text=()=>banner.querySelector("span").textContent;
      get("order-input").value="";
      ui.receive(start);
      ui.choose(i^1);
      const previous=get("site-name").textContent;
      ui.receive(after);
      assert.equal(get("site-name").textContent,previous,"do not hijack inspection");
      assert.equal(orders.length,0);
      assert.match(text(),/Taken.*Hold or push/);
      assert.ok(banner["aria-label"].includes(site.bonus.label));
      get("close-map").click();banner.click();
      assert.ok(get("site-name").textContent.includes(site.bonus.label));
      assert.match(get("site-info").textContent,/Combat rally guards.*Push enemy HQ/);
      assert.equal(orders.length,0,"opening the receipt only views the site");
      const cut=structuredClone(after);
      cut.outposts[i].linked=false;
      ui.receive(cut);
      assert.match(text(),/Supply cut/);
      assert.match(get("site-info").textContent,/supply route/);
      ui.receive({...after,units:[{owner:1-you,x:260,y:800-away,hp:20,unit:"tank"}]});
      assert.match(banner.querySelector("b").textContent,/NEAR HQ/);
      ui.receive({...after,front:{...after.front,salvos:[{owner:1-you,weapon:"siege",start:94,x:260,y:800-away}]}});
      assert.match(banner.querySelector("b").textContent,/INCOMING/);
      ui.receive({...after,tick:193});
      assert.match(text(),/Taken/);
      get("op-push").click();
      assert.deepEqual(orders,[{type:"setRally",x:260,y:away,supply:true}]);
      ui.receive({...after,tick:194});
      assert.doesNotMatch(text(),/Taken/);
      for(const mutate of [
        (a,b)=>{a.front.command.order.queue=["Attack HQ"];},
        (a,b)=>{delete a.front.command.order.secureSite;},
        (a,b)=>{b.outposts[i].owner=1-you;},
        (a,b)=>{b.outposts[i].hp=0;},
        (a,b)=>{b.rally={x:260,y:away,supply:true,until:200};},
        (a,b)=>{b.front.command.order=plan(b.outposts,[],f.bridges,you,cmd,94,"Defend HQ");},
        (a,b)=>{b.tick=200;}
      ]){
        const a=structuredClone(start),b=structuredClone(after);
        mutate(a,b);ui.receive(a);ui.receive(b);
        assert.doesNotMatch(text(),/Taken/);
      }
      ui.receive(start);ui.receive(after);
      const lost=structuredClone(after);lost.outposts[i].owner=1-you;
      ui.receive(lost);
      assert.doesNotMatch(text(),/Taken/);
      assert.equal(orders.length,1);
    }
  }finally{delete globalThis.document;delete globalThis.window;delete globalThis.HTMLTextAreaElement;delete globalThis.HTMLInputElement;}
});

test("strategic artillery and air intercepts have one timed impact, even between snapshots",async()=>{
  const built=await build({entryPoints:["apps/web/src/warfx.ts"],bundle:true,format:"esm",write:false});
  const {recordImpact}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
  const s={tick:22,bases:[],deaths:[],front:{command:{reports:[{x:6,y:8,text:"Air defense intercepted the bomber",tick:21,weight:4}]},
    flights:[{shell:true,start:21,end:40,x:11,y:45}]}};
  const impacts=[];
  recordImpact(s,impacts,20);
  s.tick=24;recordImpact(s,impacts,22);
  assert.deepEqual(impacts.map(e=>[e.tick,e.lift]),[[40,0],[21,212]]);
});

test("each bomber route uses the matching view, frames the drop and cancels its ground impact on interception",async()=>{
  const built=await build({stdin:{resolveDir:process.cwd(),contents:
    "export * from './apps/web/src/airraid';export * from './apps/web/src/warfx';export * from './shared/front'"},
    bundle:true,format:"esm",write:false});
  const api=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
  const project=p=>[(p.x-p.y)*4.5,(p.x+p.y)*2.25];
  for(const owner of [0,1])for(const [i,post] of api.depots().entries()){
    const f={owner,start:2,end:2+api.RAID_TICKS,origin:api.hq(owner),x:post.x,y:post.y,stopped:false};
    assert.equal(api.bearing(f).frame,8*owner+i);
    for(const [w,h] of [[380,410],[960,700]])for(let t=f.end-14;t<=f.end;t++){
      const cam=api.raidCamera(f,t,project,w,h);
      const [x,y]=project(f);
      const [ax,ay]=project(api.flyingAt(f,t));
      assert.ok(Math.abs(ax*cam.zoom+cam.x-w/2)<w/2);
      assert.ok(Math.abs((ay-api.altitude)*cam.zoom+cam.y-h/2)<h/2);
      assert.ok(Math.abs(x*cam.zoom+cam.x-w/2)<w/2);
      assert.ok(Math.abs(y*cam.zoom+cam.y-h/2)<h/2);
    }
    const marks=[],s={tick:4,bases:[],deaths:[],front:{flights:[f],command:{reports:[]}}};
    api.recordImpact(s,marks,2);
    const locked={...f,...api.flyingAt(f,32),end:32,stopped:true,battery:{x:250,y:400}};
    assert.equal(api.bearing(locked).frame,api.bearing(f).frame);
    s.tick=26;s.front.flights=[locked];api.recordImpact(s,marks,24);
    s.tick=32;s.front.flights=[];
    s.front.command.reports=[{x:locked.x,y:locked.y,tick:32,weight:4,text:"Air defense intercepted the bomber"}];
    api.recordImpact(s,marks,30);
    assert.deepEqual(marks.map(m=>[m.tick,m.lift]),[[32,api.altitude]]);
  }
});
