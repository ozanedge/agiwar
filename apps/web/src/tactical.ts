import type {StateMsg} from "../../../shared/types";
import {GRID_SCALE, UNIT_STATS} from "../../../shared/units";
import {elevationAt} from "../../../shared/terrain";

// Independent 2D display for a lost WebGL context or a busy GPU. Only the
// player's fog-filtered snapshot is available here, just like the main view.
export function tacticalMap(stage: HTMLElement) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;pointer-events:none;width:100%;height:100%";
  canvas.hidden = true;
  stage.prepend(canvas);
  let last = -Infinity;
  const own = "#50ffcf", enemy = "#ff5371";
  function draw(time:number, s:StateMsg, left:number, top:number, zoom:number) {
    if (time-last < 50) return;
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
      const px=x(u.x,u.y), py=y(u.x,u.y);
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
    ctx.lineWidth=1.6;
    for(const p of s.shots) {
      ctx.strokeStyle=p.owner===s.you?"#ffdb80":"#ff866a";
      ctx.beginPath();ctx.moveTo(x(p.ax,p.ay),y(p.ax,p.ay));ctx.lineTo(x(p.bx,p.by),y(p.bx,p.by));ctx.stroke();
    }
    if(s.rally) {
      ctx.strokeStyle=own;ctx.beginPath();
      ctx.arc(x(s.rally.x,s.rally.y),y(s.rally.x,s.rally.y),14,0,Math.PI*2);ctx.stroke();
    }
  }
  return {canvas,draw};
}
