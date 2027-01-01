import { checkpoint, type Snapshot } from "./index";
import { session } from "./session";
import type { ClientMsg, ServerMsg } from "../../shared/types";

const send=(msg:ServerMsg)=>postMessage(msg);
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const pending:ClientMsg[]=[];
let seat="", engine:ReturnType<typeof session>|undefined, ended=false, solo=false, watermark=0, advancing=false;
let clock=0, last=0, savedTick=-50;
let savedResearchEnd:number|undefined;
function saveProgress(force=false) {
  if (!solo || !engine?.room.started || engine.room.over) return;
  const g=engine.room.game;
  const deadline=g.players[0].research?.endsAt;
  // Also checkpoint a newly funded or completed project between regular autosaves.
  if (!force && g.tick-savedTick<50 && savedResearchEnd===deadline) return;
  savedTick=g.tick;
  savedResearchEnd=deadline;
  postMessage({type:"checkpoint", value:JSON.stringify(checkpoint(engine.room))});
}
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
      else saveProgress();
    } finally { advancing=false; }
  },50);
}
async function online() {
  let after=0, pulse=0, errors=0, surrenderReceived=false;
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
      // Let a logged surrender reach its simulation tick even if the sender
      // has already returned to the menu or the recipient's tab was asleep.
      for (const order of result.orders) {
        after=order.id;
        if (JSON.parse(order.payload).some((c:ClientMsg)=>c.type==="surrender")) surrenderReceived=true;
      }
      if (!surrenderReceived && result.away>45000) {fail("Your friend disconnected."); return;}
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
    if(solo) {
      void engine.local(data);
      if(data.type==="fireSupport")saveProgress(true);
      else if(data.type==="queueInvest"||data.type==="invest")saveProgress();
    }
    else if(data.type==="surrender") pending.splice(0,pending.length,data);
    else if(JSON.stringify(data).length<12000 && pending.length<50) pending.push(data.type==="chooseArmyDoctrine"?{...data,pairedStart:true,engineerPairs:true,secureDuty:true}:data);
  }
};
