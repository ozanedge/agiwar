import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const result=await build({entryPoints:["apps/web/src/forgeStock.ts"],bundle:true,write:false,format:"esm"});
const {forgeStock}=await import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].text).toString("base64"));

test("a selected last copy cannot offer an unavailable matching pair or empty cards",()=>{
  const inv=Object.freeze([1,1,0,0,0]);
  for(const [a,b] of [[0,null],[null,0]]){
    const stock=forgeStock(inv,a,b);
    assert.deepEqual(stock.free,[0,1,0,0,0]);
    assert.deepEqual(inv.map((_,i)=>stock.partnerFor(i)),[null,0,null,null,null]);
    assert.equal(stock.pairs,1);
  }
  assert.equal(forgeStock(inv,0,0),null);
  assert.equal(forgeStock(inv,2,null),null);
  assert.equal(forgeStock(inv,0,1).pairs,1);
});

test("the count includes a pair on the bench and drops only on a confirmed spend",()=>{
  assert.equal(forgeStock([2,2,2,2,2],null,null).pairs,5);
  assert.equal(forgeStock([3,1,1,1,1],0,0).pairs,3);
  assert.equal(forgeStock([0,2,2,2,1],1,1).pairs,3);
  assert.equal(forgeStock([0,0,2,2,1],null,null).pairs,2);
  assert.equal(forgeStock([0,0,2,2,1],1,1),null);
  assert.equal(forgeStock([0,0,0,0,1],null,null).pairs,0);
  assert.equal(forgeStock([0,0,0,0,2],null,4).partnerFor(4),4);
});

test("each offered partner uses exactly the copies available after reserving the first card",()=>{
  for(let n=0;n<243;n++){
    const inv=Array.from({length:5},(_,i)=>Math.floor(n/3**i)%3);
    for(let a=0;a<5;a++){
      const first=forgeStock(inv,a,null);
      if(!inv[a]){assert.equal(first,null);continue;}
      for(let b=0;b<5;b++){
        const ok=inv[b]>(a===b?1:0);
        assert.equal(first.partnerFor(b),ok?a:null);
        assert.equal(!!forgeStock(inv,a,b),ok);
        assert.equal(!!forgeStock(inv,b,a),ok);
      }
    }
  }
});
