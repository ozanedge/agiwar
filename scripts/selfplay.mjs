// Local two-player replays. The production session owns the clock, fog, validation,
// commanders, economy and combat. Run one game at a time per process.
import {build} from 'esbuild';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const armies=['kestrel','ember','ironclad','citadel'];
export const styles=['auto','rush','push','fortify','economy','react','supply','air','barrage'];
export async function engine() {
  const {outputFiles}=await build({
    stdin:{resolveDir:fileURLToPath(new URL('../',import.meta.url)),contents:`
      export {session} from './server/src/session.ts';
      export {computeVisibleState} from './server/src/sim.ts';
      export {hq,dist} from './shared/front.ts';
      export {contacts,WEAPONS} from './shared/fireSupport.ts';
      export {UNIT_STATS} from './shared/units.ts';`},
    bundle:true,write:false,format:'esm',platform:'node',define:{'process.env':'{}'}
  });
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
}

// Pairs spend the same ten starting artifacts. Leave two seconds between crafts.
const standard=[[1,1],[2,2],[3,3],[4,4],[0,0]];
const openings={
  kestrel:[[0,4],[2,4],[1,2],[0,1],[3,3]],
  ember:[[3,3],[1,2],[1,4],[0,4],[0,2]],
  ironclad:[[0,2],[2,3],[1,4],[1,4],[0,3]],
  citadel:[[1,1],[2,4],[2,4],[3,3],[0,0]]
};
function chooseFire(lib,p,seen,posts,cash,home) {
  let best,score=0;
  for (const u of seen) {
    if (u.owner===p||lib.UNIT_STATS[u.unit].flying) continue;
    const x=Math.round(u.x),y=Math.round(u.y);
    for (const [weapon,w] of Object.entries(lib.WEAPONS)) {
      if (w.cost>cash) continue;
      const n=lib.contacts(p,seen,posts,{x,y},w.radius);
      const value=(weapon==='cluster'?n.infantry+.25*n.armor:1.6*n.armor+2*n.building)
        *(lib.dist(u,home)<135?2:1);
      if (value>=4 && value>score) { score=value; best={type:'fireSupport',weapon,x,y}; }
    }
  }
  return best;
}
function pilot(lib,{army,style},p) {
  const reactive=['react','supply','fortify','air','economy'].includes(style);
  const recipes=reactive || style==='barrage'?openings[army]:standard;
  const tech=style==='economy'?['income','income','range','damage','speed','armor']:['range','damage','speed','armor','hp'];
  const home=lib.hq(p),away=lib.hq(1-p);
  let objective='',lastRally=-Infinity,guardUntil=0;
  return ({tick,me,seen,posts,command})=>{
    if(style==='auto')return [];
    const orders=[];
    const pair=recipes[tick/20-1];
    if(pair)orders.push({type:'forgeUltimate',a:pair[0],b:pair[1]});
    if(tick===20) orders.push({type:'commander',name:style==='fortify'?'Reyes':'Vance'});
    if(style!=='rush'&&!me.research&&!me.queuedInvest) {
      const level=Object.values(me.invest).reduce((sum,a)=>sum+a,0);
      orders.push({type:'queueInvest',kind:tech[level%tech.length]});
    }
    const danger=seen.some(u=>u.owner!==p&&!lib.UNIT_STATS[u.unit].flying&&lib.dist(home,u)<140);
    if(danger&&reactive) guardUntil=tick+160;
    const hold=guardUntil>tick||style==='fortify'&&tick<1200;
    const grow=style==='economy'&&tick<1500;
    const next=hold?'defendHQ':grow?'auto':style==='push'?'attackHQ':'rally';
    if(next==='rally') {
      if(objective!==next||tick-lastRally>=280){
        orders.push({type:'setRally',...away,supply:style==='supply'});
        lastRally=tick;
      }
    } else if(objective!==next || next!=='auto'&&command.order?.focus!==(hold?-2:-3)){
      orders.push({type:'front',action:next,index:0});
    }
    objective=next;
    if((reactive||style==='barrage')&&tick>=(command.nextSalvo??0)) {
      const shot=chooseFire(lib,p,seen,posts,me.resources,home);
      if(shot)orders.push(shot);
    }
    if(style==='air'&&tick>=command.nextStrike&&me.resources>=600) {
      const index=posts.findIndex(a=>a.owner===1-p&&a.linked&&a.facility!=='Radar');
      if(index>=0)orders.push({type:'front',action:'strike',index});
    }
    return orders;
  };
}

export function mirrored(a,b) {return [[a,b],[b,a]];}
export async function battle(lib,seed,seats,seconds=480) {
  if(!Number.isInteger(seed)||seed<1||seed>0xffffffff||!Number.isInteger(seconds)||seconds<1||seconds>3600||
    seats.length!==2||seats.some(s=>!armies.includes(s.army)||!styles.includes(s.style)))throw Error('Invalid match options');
  const m=lib.session(seed,1700000000000,0,false,()=>{}),g=m.room.game;
  const pilots=seats.map((seat,p)=>pilot(lib,seat,p));
  const metrics=seats.map(()=>({firstHit:null,launches:0,raids:0,peakDisabled:0}));
  let serial=0,step=0;
  while(!m.room.over && step<seconds*10){
    const tick=g.tick;
    for(const [player,choose] of pilots.entries()){
      const {units:seen,outposts:posts}=lib.computeVisibleState(g,player);
      const commands=tick===0?[{type:'chooseArmyDoctrine',id:seats[player].army,pairedStart:true,engineerPairs:true,secureDuty:true}]:
        choose({tick,me:g.players[player],seen,posts,command:g.front.commands[player]});
      if(commands.length)m.add([{id:++serial,player,elapsed:step*100+1,payload:JSON.stringify(commands)}]);
    }
    const previous=g.front.commands.map(c=>[c.nextSalvo??0,c.nextStrike]);
    step=await m.advance(Math.min(seconds*10,step+20)*100,20);
    if(!m.room.started||g.tick<=tick)throw Error('Match did not advance');
    for(const [p,row] of metrics.entries()){
      const cmd=g.front.commands[p];
      if((cmd.nextSalvo??0)>previous[p][0]) row.launches++;
      if(cmd.nextStrike>previous[p][1]) row.raids++;
      if(g.bases[p].hp<g.bases[p].maxHp)row.firstHit??=g.tick/10;
      row.peakDisabled=Math.max(row.peakDisabled,g.units.filter(u=>u.owner===p&&u.disabledUntil>g.tick).length);
    }
  }
  const results=seats.map(({army,style},p)=>{
    const me=g.players[p];
    if(me.armyDoctrine!==army)throw Error('Incorrect deployment');
    return {army,style,...metrics[p],hp:Math.max(0,Math.ceil(g.bases[p].hp)),kills:g.front.commands[p].kills,
      posts:g.outposts.filter(a=>a.owner===p).length,units:g.units.filter(u=>u.owner===p).length,
      forges:me.ultimates.length,research:Object.values(me.invest).reduce((sum,a)=>sum+a,0)};
  });
  const standing=[0,1].filter(p=>g.bases[p].hp>0);
  return {seed,map:g.seed,ticks:g.tick,outcome:standing.length===2?'timeout':standing.length===0?'draw':'hq',
    winner:standing.length===1?standing[0]:null,seats:results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [seed='782612',a='ember:rush',b='ironclad:react',seconds='480']=process.argv.slice(2);
  const lib=await engine();
  const seat=s=>{const [army,style]=s.split(':');return {army,style};};
  for(const pair of mirrored(seat(a),seat(b)))console.log(JSON.stringify(await battle(lib,+seed,pair,+seconds)));
}
