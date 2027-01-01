import {pushIntent,splitHint} from "./noRetreat";
import {dist,leaders,plan} from "../../../shared/front";
import type {StateMsg} from "../../../shared/types";

type LocalModel = {
  availability():Promise<string>;
  create(options:{signal:AbortSignal}):Promise<{prompt(text:string,options:{signal:AbortSignal}):Promise<string>;destroy():void}>;
};

// The planner and the browser model can only propose a draft. No instructions
// leave the device until the player clicks Relay or presses Enter.
export async function draft(s:StateMsg,input:string,model?:LocalModel) {
  const {command,bridges}=s.front;
  const options=["Defend HQ","Attack HQ","Cut enemy supply lines",
    "Feint west and flank east with tanks to attack HQ","Feint east and flank west with tanks to attack HQ",
    ...s.outposts.map(a=>(a.owner===s.you?"Defend ":"Secure ")+a.bonus.label)];
  const hostile=s.units.filter(u=>u.owner!==s.you);
  const condition=s.outposts.map(a=>[a.bonus.label,a.owner<0?"neutral":a.owner===s.you?"friendly":"enemy",a.linked?"connected":"offline",hostile.filter(e=>dist(a,e)<85).length]);
  if(model){
    let session;
    try {
      const signal=AbortSignal.timeout(8500);
      if(await model.availability()==="available"){
        session=await model.create({signal});
        const answer=await session.prompt(
          "Choose up to three game moves for a fictional strategy board. Return only a JSON array of integer indices into the zero-based moves list. "+
          "Choose the closest interpretation of the player's intent. Only Secure moves can precede a later move. "+
          "If the player gives no order, recommend a move based on site ownership, supply and enemy counts. "+
          JSON.stringify({moves:options,commander:leaders[command.leader],sites:condition,bridges,order:input.slice(0,500)}),{signal});
        const chosen:unknown=JSON.parse(answer);
        if(Array.isArray(chosen)&&chosen.length&&chosen.length<=3&&chosen.every((i,n)=>
            Number.isInteger(i)&&options[i]&&(n===chosen.length-1||options[i].startsWith("Secure ")))){
          return {text:chosen.map(i=>options[i]).join(" then "),source:"On-device AI"};
        }
      }
    } catch { /* Missing or busy browser models defer to the tactical planner. */ }
    finally { session?.destroy(); }
  }
  const words=input.replace(/fuel|funds|gold|cash|money|income|resources|economy/gi,"oil")
    .replace(/build faster|reinforcements|production|industry/gi,"factory")
    .replace(/scout|spotters|vision|sight|air defense/gi,"radar")
    .replace(/cannons?|big guns|shelling/gi,"artillery");
  const op=plan(s.outposts,s.units,bridges,s.you,command,s.tick,words);
  const label=op.focus===-3&&op.decoy?options[op.lane===1?3:4]:op.title.replace("Isolate","Take");
  return {text:[label,...op.queue].join(" then "),source:command.leader};
}
export function setupDraft(get:()=>StateMsg|null,notice:(text:string,kind:string)=>void) {
  const button=document.getElementById("draft-order") as HTMLButtonElement;
  const input=document.getElementById("order-input") as HTMLTextAreaElement;
  button.onclick=async()=>{
    const s=get();if(!s||button.disabled)return;
    const before=input.value;
    const intent=pushIntent(before);
    if(intent){
      notice(intent==="split"?splitHint:"Use Choose camp to review the no-retreat order.","info");
      return;
    }
    button.disabled=true;button.textContent="Planning…";
    try{
      const result=await draft(s,before,(globalThis as typeof globalThis&{LanguageModel?:LocalModel}).LanguageModel);
      if(input.value!==before||get()?.seed!==s.seed)return;
      input.value=result.text;
      input.dispatchEvent(new Event("input",{bubbles:true}));input.focus();
      notice(result.source+" drafted a plan. Review it before relaying.","info");
    } finally {button.disabled=false;button.textContent="Draft plan";}
  };
}
