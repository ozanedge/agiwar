import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles} = await build({
  stdin:{resolveDir:process.cwd(),contents:'export {stubAdvise} from "./shared/spec";'},
  bundle:true,format:"esm",write:false
});
const {stubAdvise} = await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

function allocation(order) {
  const {attack,intel,defense,builder,turret} = stubAdvise(order);
  return [attack,intel,defense,builder,turret];
}

test("ordinary requests cannot accidentally trigger an all-in allocation inside another word",()=>{
  assert.deepEqual(allocation("Small push"),[58,10,12,10,10]);
  assert.deepEqual(allocation("Carefully attack"),[58,10,12,10,10]);
  assert.deepEqual(allocation("Build a wall around HQ"),[12,8,52,8,20]);
  assert.deepEqual(allocation("Make a small economy investment"),[20,12,12,45,11]);
});

test("explicit all-in and all-out orders accept spaces or hyphens",()=>{
  for(const order of ["All-out attack","All out attack","All‑out attack","All in on attack","Full attack","Maximize attack","Attack 100%","Attack!!"]){
    assert.deepEqual(allocation(order),[90,8,2,0,0],order);
  }
  for(const order of ["Go all-in on defense","Only defend","Everything on defense","All defense tanks"]){
    assert.deepEqual(allocation(order),[0,0,85,0,15],order);
  }
});

test("the newest directive replaces the previous commitment without changing named training",()=>{
  const order = "All-in on defense\n• Small push with tanks";
  assert.deepEqual(allocation(order),[58,10,12,10,10]);
  assert.deepEqual(stubAdvise(order).mixes,stubAdvise("Train tanks").mixes);
  assert.equal(Object.keys(stubAdvise(order).mixes).length,4);
});
