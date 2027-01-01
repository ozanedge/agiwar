import test from 'node:test';
import assert from 'node:assert/strict';
import {battle,engine,mirrored} from '../scripts/selfplay.mjs';

test('headless matches reproduce orders and keep timeouts distinct from victories',async()=>{
  const lib=await engine();
  const [a,b]=mirrored({army:'kestrel',style:'supply'},{army:'ember',style:'rush'});
  const first=await battle(lib,782612,a,12);
  assert.equal(first.outcome,'timeout');
  assert.equal(first.winner,null);
  assert.equal(first.ticks,120);
  assert.deepEqual(first.seats.map(s=>s.forges),[5,5]);
  const other=await battle(lib,782612,b,12);
  assert.equal(first.map,other.map);
  assert.deepEqual(other.seats.map(s=>s.army),['ember','kestrel']);
  assert.deepEqual(await battle(lib,782612,a,12),first);
  await assert.rejects(battle(lib,-1,a,0),/Invalid match options/);
});
