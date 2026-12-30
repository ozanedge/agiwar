import { checkpoint, type Snapshot } from "./index";
import { session } from "./session";
import type { ClientMsg, ServerMsg } from "../../shared/types";

const send=(msg:ServerMsg)=>postMessage(msg);
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const pending:ClientMsg[]=[];
let seat="", engine:ReturnType<typeof session>|undefined, ended=false, solo=false, watermark=0, advancing=false;
let clock=0, last=0, savedTick=-50;
async function request(path:string, data:object) {
  const res=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},
    body: JSON.stringify({seat,...data}),signal:AbortSignal.timeout(8000)});
  if (res.status===401) { ended=true;postMessage({type:"expired"}); }
  if (res.status===410 || res.status===400 || res.status===413) fail("The match closed. Please rejoin.");
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
function fail(reason:string) {
  if (ended) return;
  ended=true;
  postMessage({type:"lost",reason});
}
function run() {
  last=performance.now();
  setInterval(async()=>{
    if (!engine || ended || advancing || engine.room.over) return;
    advancing=true;
    try {
      const now=performance.now();
      clock=solo ? clock+Math.min(500,now-last) : Math.min(watermark,clock+(now-last));
      last=now;
      await engine.advance(clock);
      if(engine.room.over) ended=true;
      else if(solo && engine.room.started && engine.room.game.tick-savedTick>=50) {
        savedTick=engine.room.game.tick;
        postMessage({type:"checkpoint", value:JSON.stringify(checkpoint(engine.room))});
      }
    } finally { advancing=false; }
  },50);
}
async function online() {
  let after=0, pulse=0, errors=0;
  let batch:ClientMsg[]=[], nonce="";
  while(!ended) {
    const begin=performance.now();
    try {
      if (!engine) {
        const info=await request("/join",{});
        if (!info.started) {errors=0;await sleep(1300);continue;}
        engine=session(info.seed,info.started,info.player,false,send);
        run();
      }
      if (!batch.length && pending.length) {
        batch=pending.splice(0,1);
        nonce=crypto.randomUUID();
      }
      const heartbeat=begin>=pulse;
      const result=await request("/sync",{after,batch,nonce,heartbeat});
      if (heartbeat) pulse=begin+4500;
      batch=[];
      if (result.away>45000) {fail("Your friend disconnected."); return;}
      for (const order of result.orders) after=order.id;
      engine.add(result.orders);
      watermark=Math.max(watermark,result.elapsed);
      // Keep a small buffer so packets arriving together render at regular intervals.
      clock=Math.max(clock,watermark-500);
      if(errors>=2) send({type:"notice",text:"Reconnected",level:"info"});
      errors=0;
      if(!pending.length) await sleep(Math.max(0,360-(performance.now()-begin)));
    } catch {
      if(ended) return;
      if(++errors===2) send({type:"notice",text:"Reconnecting…",level:"info"});
      if(errors>=10) return fail("Unable to connect to the match.");
      await sleep(Math.min(3000,errors*500));
    }
  }
}
self.onmessage=({data}:MessageEvent)=>{
  if(data.type==="init"){
    seat=data.seat;
    solo=data.solo;
    if(solo){
      if (data.saved) {
        try {
          const saved:Snapshot=JSON.parse(data.saved);
          if ((saved.version===1 || saved.version===2 || saved.version===3) && Number.isInteger(saved.seed) && saved.game?.players?.length===2 &&
              Array.isArray(saved.game.units) && Number.isInteger(saved.game.tick)) {
            engine=session(saved.seed,Date.now(),0,true,send,saved);
          }
        } catch { /* Incompatible or incomplete tab storage. Start normally. */ }
      }
      engine ??= session(crypto.getRandomValues(new Uint32Array(1))[0]||1,Date.now(),0,true,send);
      run();
    } else void online();
  } else if(engine && !ended) {
    if(solo) void engine.local(data);
    else if(JSON.stringify(data).length<12000 && pending.length<50) pending.push(data);
  }
};
