import {beamCore,beamEnvelope,lightLevel,lowFlash} from "./lighting";
import {burst,round} from "./ordnance";
import {flightHeight,weaponOf,WEAPONS,duration} from "./weapons";
import type {StateMsg} from "../../../shared/types";
import {isRocketWeapon, GRID_SCALE, UNIT_STATS} from "../../../shared/units";
import {elevationAt} from "../../../shared/terrain";

// Independent 2D display for a lost WebGL context or a busy GPU. Only the
// player's fog-filtered snapshot is available here, just like the main view.
export function tacticalMap(stage: HTMLElement) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;pointer-events:none;width:100%;height:100%";
  canvas.hidden = true;
  stage.prepend(canvas);
  let last = -Infinity;
  let previous:StateMsg|undefined;
  type Shot=StateMsg["shots"][number];
  const flights:{shot:Shot;start:number}[]=[];
  const own = "#50ffcf", enemy = "#ff5371";
  function draw(time:number, s:StateMsg, left:number, top:number, zoom:number) {
    if (time-last < (flights.length?16:40)) return;
    last=time;
    const width=stage.clientWidth, height=stage.clientHeight;
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width=width; canvas.height=height;
    }
    const ctx=canvas.getContext("2d",{alpha:false})!;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.fillStyle="#06131c";
    ctx.fillRect(0,0,width,height);
    ctx.setTransform(zoom,0,0,zoom,left,top);
    const x=(gx:number,gy:number)=>(gx-gy)*18/GRID_SCALE;
    const y=(gx:number,gy:number)=>(gx+gy)*9/GRID_SCALE-elevationAt(gx,gy,s.seed,s.gridW,s.gridH);
    ctx.strokeStyle="#17313a";
    ctx.lineWidth=1/zoom;
    ctx.beginPath();
    for(let i=0;i<=s.gridW;i+=40) {
      ctx.moveTo(x(i,0),i*9/GRID_SCALE);ctx.lineTo(x(i,s.gridH),(i+s.gridH)*9/GRID_SCALE);
    }
    for(let i=0;i<=s.gridH;i+=40) {
      ctx.moveTo(x(0,i),i*9/GRID_SCALE);ctx.lineTo(x(s.gridW,i),(s.gridW+i)*9/GRID_SCALE);
    }
    ctx.stroke();
    const side=(id:number)=>id===s.you?own:id<0?"#f0ce76":enemy;
    for(const b of [...s.bases,...s.outposts]) {
      const px=x(b.x,b.y), py=y(b.x,b.y), base=s.bases.includes(b as StateMsg["bases"][number]);
      const r=base?20:11;
      ctx.strokeStyle=side(b.owner);
      ctx.lineWidth=2;
      ctx.strokeRect(px-r,py-r,2*r,2*r);
      ctx.fillStyle=side(b.owner);
      ctx.fillRect(px-r,py-r-5,2*r*b.hp/b.maxHp,2);
      ctx.font="bold 11px monospace";
      ctx.textAlign="center";
      ctx.fillText(base?"HQ":"+",px,py+4);
    }
    for(const u of s.units) {
      const lift=flightHeight(u.unit),px=x(u.x,u.y),py=y(u.x,u.y)-lift;
      if(lift){
        ctx.fillStyle="#0009";
        ctx.beginPath();ctx.ellipse(px+lift*.22,py+lift*1.1,7,3,0,0,Math.PI*2);ctx.fill();
      }
      const stats=UNIT_STATS[u.unit], r=(stats.building?6:4)*(u.scale??1);
      ctx.fillStyle=side(u.owner);
      if(stats.building) ctx.fillRect(px-r,py-r,2*r,2*r);
      else {
        ctx.save();ctx.translate(px,py);ctx.rotate(Math.atan2(u.dy+u.dx,2*(u.dx-u.dy)));
        ctx.beginPath();ctx.moveTo(r*2,0);ctx.lineTo(-r,-r);ctx.lineTo(-r,r);ctx.fill();
        ctx.restore();
      }
      if(u.hp<u.maxHp) ctx.fillRect(px-r,py-r-3,2*r*u.hp/u.maxHp,1.5);
    }
    // Use the same ordnance and flight times during a WebGL interruption.
    // A snapshot can be drawn many times. Enqueue its shots just once.
    if(s!==previous){
      if(previous&&s.tick<previous.tick)flights.length=0;
      for(const shot of s.shots)flights.push({shot,start:time});
      if(flights.length>120)flights.splice(0,flights.length-120);
      previous=s;
    }
    for(let i=flights.length-1;i>=0;i--){
      const {shot:p,start}=flights[i];
      const kind=weaponOf(p.kind),w=WEAPONS[kind];
      const cells=Math.max(Math.abs(p.bx-p.ax),Math.abs(p.by-p.ay));
      const age=time-start,life=duration(w,cells),t=(age-life)/1000;
      if(t>(w.boom?.94:p.splash?.48:.13)){flights.splice(i,1);continue;}
      const lift=flightHeight(p.airTarget);
      const ax=x(p.ax,p.ay),ay=y(p.ax,p.ay)-flightHeight(p.kind);
      const bx=x(p.bx,p.by),by=y(p.bx,p.by)-lift-(lift&&!p.hit?35:0);
      const padding=160*zoom;
      if(left+Math.max(ax,bx)*zoom< -padding||left+Math.min(ax,bx)*zoom>width+padding||
         top+Math.max(ay,by)*zoom< -padding||top+Math.min(ay,by)*zoom>height+padding)continue;
      const scale=Math.max(.78,(p.scale??1));
      if(t>=0){
        if(lift&&!p.hit)continue;
        if(p.splash&&t<.48){
          const r=6.36*p.splash*(.2+.8*t/.48);
          ctx.save();ctx.strokeStyle="#ffb26d";ctx.lineWidth=2;
          ctx.globalAlpha=(lowFlash?.14:.36)*(1-t/.48);
          ctx.beginPath();ctx.ellipse(bx,by,r,r*.5,0,0,Math.PI*2);ctx.stroke();ctx.restore();
        }
        if(w.boom)burst(ctx,bx,by,10*scale*w.boom,t,ax+by,lift>0);
        else if(!w.beam)round(ctx,bx-3,by+2,bx,by,1,0,.6,"shot",false);
      }else if(w.beam){
        const strength=beamEnvelope(age/life)*lightLevel(s.front?.weather.night??0);
        ctx.save();ctx.globalAlpha=.34*strength;
        ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);
        ctx.strokeStyle="#"+w.tracer.toString(16).padStart(6,"0");
        ctx.lineWidth=(w.beamW??1)*2.1;ctx.stroke();
        ctx.globalAlpha=.84*strength;
        ctx.strokeStyle="#"+beamCore(kind).toString(16).padStart(6,"0");
        ctx.lineWidth=(w.beamW??1)*.88;ctx.stroke();ctx.restore();
      }else{
        const motor=isRocketWeapon(kind);
        round(ctx,ax,ay,bx,by,age/life,w.arc,Math.max(.62,w.width*.48)*scale,
          kind==="missile"?"ion":motor?"motor":"shot",motor||w.arc>10);
      }
    }
    ctx.lineWidth=1.6;
    if(s.rally) {
      ctx.strokeStyle=own;ctx.beginPath();
      ctx.arc(x(s.rally.x,s.rally.y),y(s.rally.x,s.rally.y),14,0,Math.PI*2);ctx.stroke();
    }
  }
  return {canvas,draw};
}
