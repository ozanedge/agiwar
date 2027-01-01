import {CAP} from "../../../shared/front";
import type {StateMsg} from "../../../shared/types";
import {UNIT_STATS} from "../../../shared/units";

// Every friendly unit is in the player's view. Even a disabled unit still
// occupies a slot. "Mobile" describes the unit type, not its readiness.
export function forceSummary(s:Pick<StateMsg,"front"|"units"|"you">){
  const {strength,isolated,command}=s.front;
  let defenses=0;
  for(const u of s.units)if(u.owner===s.you&&UNIT_STATS[u.unit].stationary)defenses++;
  const mobile=strength-defenses;
  const detail=defenses===1?"1 defense":defenses+" defenses";
  const limit=strength>=CAP?" · Unit limit reached":"";
  return strength+"/"+CAP+" deployed · "+mobile+" mobile · "+detail+" · "+isolated+" isolated · "+command.lost+" lost"+limit;
}

// Check current room only. Earlier waves, training and casualties can all
// change the roster between selection and the server's next deployment.
export function waveSpace(strength:number,waveSize:number) {
  const free=Math.max(0,CAP-strength);
  if(free>=waveSize)return "";
  if(!free)return "Army full. No room for this wave right now. Forging still spends both cards.";
  return "Room for "+free+" of "+waveSize+" right now. Forging still spends both cards.";
}

export function waveHeading(strength:number,largestWave:number){
  const free=Math.max(0,CAP-strength);
  if(free>=largestWave)return "Active Ultimates";
  return free?"Waves · "+free+(free===1?" slot free":" slots free"):"Waves · Army full";
}
