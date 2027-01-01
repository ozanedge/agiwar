import {armyFor} from "../../shared/doctrine";
import { type Snapshot, createRoom, handle, startMatch, tickRoom } from "./index";
import { gameClock } from "./time";
import type { ClientMsg, ServerMsg } from "../../shared/types";

export type Order = {id:number, player:number, elapsed:number, payload:string};
export function session(seed:number, started:number, player:number, solo:boolean, output:(msg:ServerMsg)=>void, saved?:Snapshot) {
  gameClock.now=started;
  const players=Array.from({length:solo?1:2},(_,i)=>i===player ? output : (_msg:ServerMsg)=>{});
  const room=createRoom(players,solo,seed,solo?saved:undefined);
  let step=0;
  const queue:Order[]=[];
  // Deployments allocate unit IDs and starting positions in sequence. When both
  // clients opt in, let the map decide that sequence, never the first click.
  // Hold at most one choice while the match is paused. Older logs, mixed
  // clients, intervening orders and the deadline retain their recorded order.
  const first=room.game.seed&1;
  let held:{seat:number;cmd:ClientMsg}|undefined;
  const paired=(cmd:ClientMsg)=>cmd?.type==="chooseArmyDoctrine"&&cmd.pairedStart===true&&!!armyFor(cmd.id);
  async function flushChoice(){
    if(!held)return;
    const {seat,cmd}=held;
    held=undefined;
    await handle(room,players[seat],cmd);
  }
  return {
    room,
    add(orders:Order[]) { queue.push(...orders); },
    local(input:ClientMsg) { return handle(room,players[player],input); },
    // An order received during a 100 ms interval takes effect before that interval's tick.
    // Never simulate past the latest completed interval confirmed by the database.
    async advance(elapsed:number, maxSteps=10) {
      const limit=Math.min(Math.floor(elapsed/100),step+maxSteps);
      while (step<limit && !room.over) {
        gameClock.now=started+step*100;
        while (queue.length && queue[0].elapsed<(step+1)*100) {
          const order=queue.shift()!;
          for (const cmd of JSON.parse(order.payload)) {
            try {
              if(held){
                if(order.player===first&&paired(cmd)){
                  await handle(room,players[first],cmd);
                  await flushChoice();
                  continue;
                }
                await flushChoice();
              }
              if(!solo&&!room.started&&order.player!==first&&!room.chosen.some(Boolean)&&paired(cmd)){
                held={seat:order.player,cmd};
              }else await handle(room,players[order.player],cmd);
            } catch { /* Discard a malformed command for both players. */ }
          }
        }
        if(step>=200&&!room.started){
          await flushChoice();
          startMatch(room);
        }
        tickRoom(room);
        ++step;
        await Promise.resolve();
      }
      return step;
    }
  };
}
