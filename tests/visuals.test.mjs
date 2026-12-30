import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';

async function client(file) {
  const result=await build({entryPoints:['apps/web/src/'+file+'.ts'],bundle:true,format:'esm',
    loader:{'.css':'empty'},write:false});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
}

test('all three panels stay up during desktop play, and only compact screens use drawers',async()=>{
  const {commandDock}=await client("dock");
  const ids=new Map(),keys={},noop=()=>{};
  const media={matches:true,addEventListener:(k,v)=>keys[k]=v};
  let focus='';
  const get=id=>{
    if(!ids.has(id))ids.set(id,{classList:{add:noop,remove:noop},dataset:{},id,focus(){focus=id;},blur(){focus='';},prepend:noop,addEventListener(k,v){this[k]=v;},
      setAttribute(k,v){this[k]=v;},click(){this.onclick();}});
    return ids.get(id);
  };
  const tabs=['controls','left','right'].map((name,i)=>Object.assign(get('tab'+i),{
    dataset:{opens:name},textContent:name,accessKey:'oba'[i]
  }));
  let cinema=false,budget=0;
  globalThis.document={body:{classList:{toggle:(key,v)=>cinema=v,contains:key=>key==='cinema'&&cinema}},
    getElementById:get,querySelectorAll:()=>tabs,querySelector:()=>null};
  globalThis.window={matchMedia:()=>media,addEventListener:(k,v)=>keys[k]=v,setTimeout:noop};
  try{
    const dock=commandDock(()=>budget++);
    const visible=()=>tabs.filter(t=>!get(t.dataset.opens).hidden).map(t=>t.dataset.opens);
    const all=['controls','left','right'];
    assert.deepEqual(visible(),all);
    assert.equal(get('app').dataset.layout,'panels');
    tabs[0].click();assert.equal(focus,'order-input');
    keys.keydown({key:'Escape',target:get('order-input')});assert.equal(focus,'');
    get('credits').click();assert.equal(focus,'left');
    tabs[2].click();assert.equal(focus,'right');
    get('stage').pointerdown();dock.dismiss();keys.keydown({key:'Escape'});
    assert.deepEqual(visible(),all);
    get('cinema').click();assert.deepEqual(visible(),[]);
    keys.keydown({key:'Escape'});assert.deepEqual(visible(),all);
    media.matches=false;keys.change();
    assert.equal(get('app').dataset.layout,'compact');
    assert.deepEqual(visible(),[]);
    tabs[0].click();assert.deepEqual(visible(),['controls']);
    get('credits').click();assert.deepEqual(visible(),['left']);assert.equal(budget,2);
    tabs[2].click();assert.deepEqual(visible(),['right']);
    keys.keydown({key:'Escape'});assert.deepEqual(visible(),[]);
    get('cinema').click();assert.equal(cinema,true);
    keys.keydown({key:'Escape'});assert.equal(cinema,false);
    dock.update({resources:460,incomePerSec:24,front:{command:{leader:"Reyes"}}});
    assert.equal(get('balance').textContent,'460');
    assert.equal(get('app').dataset.leader,'Reyes');
    get('cinema').click();media.matches=true;keys.change();
    assert.deepEqual(visible(),[]);
    dock.finish();assert.equal(cinema,false);
    assert.deepEqual(visible(),all);
  }finally{delete globalThis.window;delete globalThis.document;}
});

test('river geography and road decoration are repeatable, and do not require the art download',async()=>{
  const {valley}=await client("landscape");
  globalThis.document={createElement:()=>({getContext(){return {
    canvas:this,getImageData:()=>({data:new Uint8ClampedArray(512*512*4)}),
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData(image){this.canvas.pixels=image.data;},fillRect(){},
  };}})};
  try{
    const a=valley(712,60,84,null,null),b=valley(712,60,84,null,null);
    assert.equal(a.canvas.width,b.canvas.width);
    assert.deepEqual(a.canvas.pixels,b.canvas.pixels);
    assert.ok(a.canvas.pixels.some(v=>v>0));
    assert.ok(a.minX<0&&a.minY<0);
  }finally{delete globalThis.document;}
});

test('the two material atlases and controls ship with the production build',async()=>{
  const html=await readFile("apps/web/dist/index.html","utf8");
  for(const id of ['cinema','low-flash','restore-hud','credits','controls','left','right','dock'])
    assert.ok(html.includes('id="'+id+'"'),id);
  for(const atlas of ['alpine','valley']){
    const file=await readFile("apps/web/dist/units/"+atlas+".webp");
    assert.equal(file.toString('ascii',8,12),'WEBP');
    assert.ok(file.length>10000);
  }
});


test('the valley has open, drivable plains with continuous routes and distinct river crossings',async()=>{
  const {terrainAt,baseSpots,highGroundBonus}=await client('../../../shared/terrain');
  const {BRIDGES,ROWS,RIVER}=await client('../../../shared/front');
  for(const seed of [1,135,732,39203,565201278]){
    const at=(x,y)=>terrainAt(x,y,seed,520,800);
    let sand=0,grass=0,total=0,pass=0;
    for(let y=0;y<800;y+=4)for(let x=0;x<520;x+=4){
      const tile=at(x,y);
      total++;
      if(!tile.passable)continue;
      pass++;
      if(tile.kind==='sand')sand++;
      if(tile.kind==='grass')grass++;
    }
    assert.ok(pass/total>.9 && (sand+grass)/total>.7, 'open terrain on seed '+seed);
    assert.ok(sand/total>.1 && grass/total>.45, 'both surfaces on seed '+seed);
    for(const {x,y} of baseSpots(520,800))assert.ok(highGroundBonus(at(x,y).height)>0);
    for(const y of ROWS)for(let x=BRIDGES[0];x<=BRIDGES[1];x++)assert.ok(at(x,y).passable);
    for(const x of BRIDGES)for(let y=20;y<=780;y++)assert.ok(at(x,y).passable);
    for(let x=0;x<520;x++)
      assert.equal(at(x,RIVER).passable,BRIDGES.some(b=>Math.abs(b-x)<=12));
  }
});

test('beams rise and fade once with softer colors and lower nighttime intensity',async()=>{
  const {beamEnvelope,beamCore,lightLevel}=await client("lighting");
  const values=Array.from({length:101},(_,i)=>beamEnvelope(i/100));
  assert.equal(values[0],0);
  assert.equal(values.at(-1),0);
  const peak=values.indexOf(1);
  assert.ok(peak>0);
  for(let i=1;i<values.length;i++){
    assert.ok(i<=peak?values[i]>=values[i-1]:values[i]<=values[i-1]);
  }
  assert.ok(lightLevel(1)<lightLevel(0));
  for(const kind of ['laser','rail','obelisk','tesla']){
    const color=beamCore(kind);
    const luma=.213*(color>>16)+.715*((color>>8)&255)+.072*(color&255);
    assert.ok(luma>100&&luma<200);
  }
});

test('low flash follows reduced motion until overridden and works without browser storage',async()=>{
  const lighting=await client('lighting');
  const system={matches:true,addEventListener(k,fn){this.change=fn;}};
  const button={setAttribute(k,v){this[k]=v;}};
  let saved=null;
  globalThis.window={matchMedia:()=>system,localStorage:{getItem:()=>saved,setItem:(_,v)=>saved=v}};
  try{
    lighting.setupLighting(button);
    assert.equal(button['aria-pressed'],'true');
    const low=lighting.lightLevel(0);
    system.matches=false;system.change();
    assert.equal(button['aria-pressed'],'false');
    assert.ok(low<lighting.lightLevel(0));
    button.onclick();
    assert.equal(saved,'true');
    lighting.setupLighting(button);
    assert.equal(button['aria-pressed'],'true');
    Object.defineProperty(window,'localStorage',{get(){throw Error('disabled');}});
    lighting.setupLighting(button);
    assert.equal(button['aria-pressed'],'false');
    button.onclick();
    assert.ok(lighting.lowFlash);
  }finally{delete globalThis.window;}
});

test('tactical beams use colored strokes with no additive stacking or white impact',async()=>{
  const {tacticalMap}=await client('tactical');
  const strokes=[];
  const ctx=new Proxy({
    globalCompositeOperation:'source-over',
    stroke(){if(this.strokeStyle!=='#17313a')strokes.push([this.globalCompositeOperation,this.strokeStyle,this.globalAlpha]);},
    drawImage(){assert.fail('laser played an extra impact');}
  },{get:(obj,key)=>obj[key]??(()=>{})});
  globalThis.document={createElement:()=>({style:{},getContext:()=>ctx})};
  try{
    const map=tacticalMap({clientWidth:640,clientHeight:480,prepend(){}});
    const shots=Array.from({length:10},()=>({kind:'nod_tesla',ax:40,ay:35,bx:85,by:40}));
    const s={tick:4,you:0,gridW:520,gridH:800,seed:135,bases:[],outposts:[],units:[],shots,front:{weather:{night:1}}};
    map.draw(0,s,0,0,1);strokes.length=0;
    map.draw(85,s,0,0,1);
    assert.equal(strokes.length,20);
    for(const [blend,ink,alpha] of strokes){
      assert.equal(blend,'source-over');
      assert.ok(/^#[0-9a-f]{6}$/.test(ink)&&ink!=='#ffffff');
      assert.ok(alpha>0&&alpha<.65);
    }
    strokes.length=0;
    map.draw(290,s,0,0,1);
    assert.equal(strokes.length,0);
  }finally{delete globalThis.document;}
});
