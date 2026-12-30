import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';

async function client(file) {
  const result=await build({entryPoints:['apps/web/src/'+file+'.ts'],bundle:true,format:'esm',
    loader:{'.css':'empty'},write:false});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
}

test('the command dock keeps a single drawer open and restores controls after cinema',async()=>{
  const {commandDock}=await client("dock");
  const ids=new Map(),keys={},noop=()=>{};
  const get=id=>{
    if(!ids.has(id))ids.set(id,{classList:{add:noop,remove:noop},dataset:{},id,focus:noop,prepend:noop,addEventListener:noop,
      setAttribute(k,v){this[k]=v;},click(){this.onclick();}});
    return ids.get(id);
  };
  const tabs=['controls','left','right'].map((name,i)=>Object.assign(get('tab'+i),{
    dataset:{opens:name},textContent:name,accessKey:'oba'[i]
  }));
  let cinema=false,budget=0;
  globalThis.document={body:{classList:{toggle:(key,v)=>cinema=v,contains:key=>key==='cinema'&&cinema}},
    getElementById:get,querySelectorAll:()=>tabs,querySelector:()=>null};
  globalThis.window={addEventListener:(k,v)=>keys[k]=v,setTimeout:noop};
  try{
    const dock=commandDock(()=>budget++);
    const visible=()=>tabs.filter(t=>!get(t.dataset.opens).hidden).map(t=>t.dataset.opens);
    assert.deepEqual(visible(),[]);
    tabs[0].click();assert.deepEqual(visible(),['controls']);
    get('credits').click();assert.deepEqual(visible(),['left']);assert.equal(budget,1);
    tabs[2].click();assert.deepEqual(visible(),['right']);
    keys.keydown({key:'Escape'});assert.deepEqual(visible(),[]);
    get('cinema').click();assert.equal(cinema,true);
    keys.keydown({key:'Escape'});assert.equal(cinema,false);
    dock.update({resources:460,incomePerSec:24,front:{command:{leader:"Reyes"}}});
    assert.equal(get('balance').textContent,'460');
    assert.equal(get('app').dataset.leader,'Reyes');
    get('cinema').click();dock.finish();assert.equal(cinema,false);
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
  for(const id of ['cinema','restore-hud','credits','controls','left','right','dock'])
    assert.ok(html.includes('id="'+id+'"'),id);
  for(const atlas of ['alpine','valley']){
    const file=await readFile("apps/web/dist/units/"+atlas+".webp");
    assert.equal(file.toString('ascii',8,12),'WEBP');
    assert.ok(file.length>10000);
  }
});
