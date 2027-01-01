// A selection reserves cards locally. Only the server's forge confirmation
// reduces the number of waves the player can still buy.
export function forgeStock(inv:readonly number[], a:number|null,b:number|null) {
  const free=inv.slice();
  for(const slot of [a,b]){
    if(slot===null)continue;
    if(!free[slot])return null;
    free[slot]--;
  }
  const pairs=Math.floor(inv.reduce((n,count)=>n+count,0)/2);
  const first=a===null?b:b===null?a:null;
  return {free,pairs,partnerFor:(i:number)=>free[i]>0?first:null};
}
