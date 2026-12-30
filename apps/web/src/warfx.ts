import {burst,round} from "./ordnance";
import {drawRaid,preloadBomber,altitude} from "./airraid";
import {bridge,edges,hq,type Flight,type Order,type Point} from "../../../shared/front";
import {elevationAt} from "../../../shared/terrain";
import type {StateMsg} from "../../../shared/types";
import {UNIT_STATS} from "../../../shared/units";
export const cyan="#43ffcf",red="#ff645f",gold="#ffca67";
export const color=(owner:number,p:number)=>owner<0?gold:owner===p?cyan:red;
export type Mark=Point&{tick:number; radius:number; lift:number; tacticalOnly?:boolean; raid?:Flight};
export function recordImpact(s:StateMsg,markers:Mark[],previousTick:number){
  for(const d of s.deaths){
    const stats=UNIT_STATS[d.kind];
    if((stats.family??d.kind)==="gunner")continue;
    // Battle view already has the hull, physical debris and burning wreck.
    markers.push({x:d.x,y:d.y,tick:s.tick,lift:stats.flying?16:0,tacticalOnly:true,radius:stats.building?20:12*(d.scale??1)});
  }
  for(const b of s.bases)if(b.hp<=0){
    markers.push({x:b.x,y:b.y,tick:s.tick,lift:0,radius:44});
  }
  for(const f of s.front.flights){
    if(f.shell){
      if(f.start>previousTick)markers.push({x:f.x,y:f.y,tick:f.end,lift:0,radius:17});
      continue;
    }
    // Persist the last leg for the fireball and departing bomber after the
    // server removes the flight. An intercept replaces the planned ground hit.
    const prior=markers.find(a=>a.raid?.start===f.start&&a.raid.owner===f.owner);
    if(prior&&prior.raid?.stopped===f.stopped)continue;
    const mark={x:f.x,y:f.y,tick:f.end,lift:f.stopped?altitude:0,radius:42,raid:f};
    if(prior)Object.assign(prior,mark);
    else markers.push(mark);
  }
  for(const e of s.front.command.reports){
    if(e.tick<=previousTick||e.tick>s.tick||e.weight<4||!/destroyed|hit the target|intercepted/.test(e.text))continue;
    const lift=e.text.includes("intercepted")?altitude:0;
    if(!markers.some(a=>a.tick===e.tick&&Math.abs(a.x-e.x)+Math.abs(a.y-e.y)<.001&&!a.tacticalOnly))
      markers.push({x:e.x,y:e.y,tick:e.tick,lift,radius:lift?20:29});
  }
  if(markers.length>440)markers.splice(0,markers.length-440);
}
type Project=(p:Point)=>[number,number];
export function connections(ctx:CanvasRenderingContext2D,s:StateMsg,project:Project,order:Order|null,overview:boolean){
  ctx.save();
  ctx.lineCap="round";
  const get=(i:number)=>i>=0?s.outposts[i]:{...hq(-1-i),owner:-1-i,linked:true};
  for(const pair of edges(s.front.bridges)){
    const [a,b]=pair.map(get);
    const live=a.owner>=0&&a.owner===b.owner&&a.linked&&b.linked;
    if(!overview&&!live)continue;
    ctx.beginPath();ctx.moveTo(...project(a));ctx.lineTo(...project(b));
    ctx.strokeStyle=live?color(a.owner,s.you):"#a6c9dc";
    ctx.lineWidth=live?2.5:1;
    ctx.globalAlpha=live?(overview?.9:.22):.4;
    ctx.setLineDash(live?[]:[3,4]);ctx.stroke();
  }
  if(order){
    const path=(points:Point[],ink:string)=>{
      const a=project(hq(s.you));
      ctx.globalAlpha=overview?.96:.52;
      ctx.setLineDash([7,5]);ctx.lineDashOffset=-s.tick%12;
      ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(...a);
      for(const p of points)ctx.lineTo(...project(p));
      ctx.strokeStyle=ink;ctx.stroke();ctx.setLineDash([]);
      const [x,y]=project(points[points.length-1]);
      ctx.beginPath();ctx.arc(x,y,overview?16:22,0,Math.PI*2);ctx.stroke();
    };
    path(order.route,"#f0efff");
    if(order.decoy)path([order.decoy],"#cda2ff");
  }
  ctx.restore();
}

export function warFX(stage:HTMLElement){
  preloadBomber();
  const canvas=document.createElement("canvas");
  canvas.className="war-effects";
  stage.appendChild(canvas);
  const c=canvas.getContext("2d")!;
  let last=-Infinity;
  function draw(ms:number,s:StateMsg,left:number,top:number,z:number,marks:Mark[],order:Order|null,tactical:boolean,subtick:number){
    // Track active flights at display cadence. Skip idle redraws on the map.
    if(ms-last<32&&!s.front.flights.length&&!marks.some(a=>(tactical||!a.tacticalOnly)&&s.tick>=a.tick&&s.tick-a.tick<30))return;
    last=ms;
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    const ratio=tactical?1:Math.min(window.devicePixelRatio||1,1.5);
    const pw=Math.round(w*ratio),ph=Math.round(h*ratio);
    if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
    c.setTransform(pw/w,0,0,ph/h,0,0);
    c.clearRect(0,0,w,h);
    const time=(s.tick+subtick)*.1;
    const project:Project=({x,y})=>[left+(x-y)*4.5*z,top+((x+y)*2.25-elevationAt(x,y,s.seed,s.gridW,s.gridH))*z];
    const {night,rain}=s.front.weather;
    const ellipse=(x:number,y:number,rx:number,ry:number,ink:string)=>{
      c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=ink;c.fill();
    };
    const bloom=(x:number,y:number,r:number,ink:string)=>{
      const light=c.createRadialGradient(x,y,0,x,y,r);
      light.addColorStop(0,ink);light.addColorStop(1,"transparent");
      c.fillStyle=light;c.fillRect(x-r,y-r,2*r,2*r);
    };
    c.save();
    if(night>0){
      if(tactical){c.fillStyle="rgba(4,14,48,"+(.18*night)+")";c.fillRect(0,0,w,h);}
      for(const a of [...s.bases,...s.outposts])if(a.owner>=0){
        const [x,y]=project(a);bloom(x,y-15*z,64*z,color(a.owner,s.you)+"44");
      }
    }
    if(rain&&!tactical){
      c.strokeStyle="#b3d8f432";c.lineWidth=1;
      c.beginPath();
      for(let i=0;i<Math.min(370,w*h/2200);i++){
        const x=((i*127.3-time*170)%(w+30)+w+30)%(w+30),y=((i*73.19)+(time*790))%(h+25)-20;
        c.moveTo(x,y);c.lineTo(x-4,y+16);
      }
      c.stroke();
    }
    for(let i=0;i<3;i++){
      const [x,y]=project(bridge(i)),down=s.front.bridges[i];
      if(i===2){ellipse(x,y,46*z,20*z,"#9ac9c326");continue;}
      c.save();c.translate(x,y);c.transform(-4.5*z,2.25*z,4.5*z,2.25*z,0,0);
      c.fillStyle="#060c12cc";c.fillRect(-15,-12,30,24);
      for(let k=-15;k<15;k+=2){
        if(down&&Math.abs(k)<10)continue;
        c.fillStyle=k%4===-1||k%4===3?"#586875":"#46535f";
        c.fillRect(k,-11,1.8,22);
        c.fillStyle="#e7a54f";for(const rail of [-11,10])c.fillRect(k,rail,2,1);
      }
      if(down>437){
        const fall=(450-down+subtick)/14;
        for(const side of [-1,1]){
          c.save();c.translate(10*side,0);c.rotate(side*fall*.4);
          c.fillStyle="#605648";c.globalAlpha=Math.max(0,1-fall);
          c.fillRect(-7*(side+1)/2+fall*5, -11+fall*7,7,22);
          c.restore();
        }
      }
      c.restore();
      if(down){c.fillStyle=red;c.textAlign="center";c.font="bold 13px monospace";c.fillText("REPAIR "+Math.ceil(down/10)+"s",x,y-32*z);}
    }
    connections(c,s,project,order,false);
    for(const a of marks){
      const t=time-a.tick*.1;
      if(t<0||t>3.5||(!tactical&&a.tacticalOnly))continue;
      if(a.raid){
        drawRaid(c,a.raid,s.tick+subtick,project,z,color(a.raid.owner,s.you));
        continue;
      }
      const [x,ground]=project(a),y=ground-a.lift*z,r=z*a.radius;
      if(x< -5*r||x>w+5*r||y< -4*r||y>h+5*r)continue;
      burst(c,x,y,r,t,a.x+a.y+a.tick,a.lift>0);
    }
    for(const f of s.front.flights){
      const tick=s.tick+subtick;
      if(!f.shell){
        if(tick<f.end)drawRaid(c,f,tick,project,z,color(f.owner,s.you));
        continue;
      }
      const k=Math.min(1,(tick-f.start)/(f.end-f.start));
      const [ax,ay]=project(f.origin),[bx,by]=project(f);
      round(c,ax,ay,bx,by,k,90*z,Math.max(.84,1.45*z),"shot");
      if(k<.09)bloom(ax,ay,32*z,"#ffbe68ba");
    }
    c.restore();
  }
  return draw;
}
