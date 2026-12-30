import {bridge,edges,flyingAt,hq,type Order,type Point} from "../../../shared/front";
import {elevationAt} from "../../../shared/terrain";
import type {StateMsg} from "../../../shared/types";
import {UNIT_STATS} from "../../../shared/units";
export const cyan="#43ffcf",red="#ff645f",gold="#ffca67";
export const color=(owner:number,p:number)=>owner<0?gold:owner===p?cyan:red;
export type Mark=Point&{tick:number; wreck:boolean; radius:number};
export function recordImpact(s:StateMsg,markers:Mark[]){
  for(const d of s.deaths){
    const stats=UNIT_STATS[d.kind];
    if(stats.family==="gunner")continue;
    markers.push({x:d.x,y:d.y,tick:s.tick,wreck:!stats.flying,radius:stats.building?20:11*(d.scale??1)});
  }
  for(const e of s.front.command.reports){
    if(e.tick<=s.tick&&e.tick>s.tick-2&&e.weight>=4&&/destroyed|hit the target|intercepted/.test(e.text))
      markers.push({x:e.x,y:e.y,tick:e.tick,wreck:false,radius:24});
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
    ctx.globalAlpha=live?(overview?.9:.4):.4;
    ctx.setLineDash(live?[]:[3,4]);ctx.stroke();
  }
  if(order){
    const path=(points:Point[],ink:string)=>{
      const a=project(hq(s.you));
      ctx.globalAlpha=.96;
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
  const canvas=document.createElement("canvas");
  canvas.className="war-effects";
  stage.appendChild(canvas);
  const c=canvas.getContext("2d")!;
  let last=-Infinity;
  function draw(ms:number,s:StateMsg,left:number,top:number,z:number,marks:Mark[],order:Order|null,tactical:boolean,subtick:number){
    if(ms-last<32)return;
    last=ms;
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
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
    const line=(a:number,b:number,x:number,y:number,ink:string,width:number)=>{
      c.strokeStyle=ink;c.lineWidth=width;c.beginPath();c.moveTo(a,b);c.lineTo(x,y);c.stroke();
    };
    c.save();
    if(night>0){
      c.fillStyle="rgba(4,14,48,"+(.38*night)+")";c.fillRect(0,0,w,h);
      for(const a of [...s.bases,...s.outposts])if(a.owner>=0){
        const [x,y]=project(a);bloom(x,y-15*z,64*z,color(a.owner,s.you)+"44");
      }
      for(const a of s.shots.slice(0,28)){
        const [x,y]=project({x:a.ax,y:a.ay});bloom(x,y,24*z,"#ffc86390");
      }
    }
    if(rain&&!tactical){
      c.fillStyle="#66829818";c.fillRect(0,0,w,h);
      c.strokeStyle="#b3d8f449";c.lineWidth=1;
      c.beginPath();
      for(let i=0;i<Math.min(370,w*h/2200);i++){
        const x=((i*127.3-time*170)%(w+30)+w+30)%(w+30),y=((i*73.19)+(time*790))%(h+25)-20;
        c.moveTo(x,y);c.lineTo(x-4,y+16);
      }
      c.stroke();
    }
    for(const a of marks){
      if(a.tick>s.tick)continue;
      const [x,y]=project(a),r=z*a.radius,t=time-a.tick*.1;
      if(x< -60||x>w+60||y< -30||y>h+140)continue;
      ellipse(x,y,r,r*.49,"#070509aa");ellipse(x,y+2,r*.7,r*.27,"#42261ba3");
      if(a.wreck){
        c.save();c.translate(x,y);c.rotate((a.x*487%10-5)*.12);
        c.fillStyle="#161317";c.fillRect(-r*.7,-r*.42,r*1.25,r*.6);
        c.fillStyle="#4d413c";c.fillRect(-r*.5,-r*.5,r*.6,r*.18);
        c.restore();
      }
      if(t>=0&&t<1.45){
        const k=t/1.45;
        if(t<.8)bloom(x,y-5,r*(1.5+t*2),"#ff9c32d9");
        // Individual slabs follow ballistic arcs with a fast initial flash.
        c.save();c.globalAlpha=1-k;
        for(let n=0;n<12;n++){
          const angle=a.x+n*2.4,speed=r*(1+n%4),dx=Math.cos(angle)*speed*k;
          const dy=Math.sin(angle)*speed*k*.55-r*(3+n%3)*k*(1-k);
          c.fillStyle=n%3?"#495057":"#ffaf4f";
          c.fillRect(x+dx,y+dy,4*z,3*z);
        }
        c.restore();
      }
      if(t<23&&!tactical){
        c.globalAlpha=Math.min(1,(23-t)*.14);
        bloom(x,y-r*.4,r*1.3,"#f54809aa");
        for(let k=0;k<5;k++){
          const f=(t*1.6+k*.21)%1;
          ellipse(x+r*.36*Math.sin(t*10+k*4),y-r*(.4+f),r*(1-f)*.37,r*(1-f)*.75,k%2?"#ffb41dcc":"#ff5117bd");
          const v=(t*.42+k*.2)%1;
          ellipse(x+r*v*(rain?-3:1.2),y-r*(1.4+4*v),r*(.25+v),r*(.4+v),"#34343866");
        }
        c.globalAlpha=1;
      }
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
    for(const f of s.front.flights){
      const tick=s.tick+subtick;
      const k=Math.min(1,(tick-f.start)/(f.end-f.start));
      const [ax,ay]=project(f.origin),[bx,by]=project(f),[x,y]=project(flyingAt(f,tick));
      const lift=f.shell?90*z*4*k*(1-k):65*z;
      if(f.shell){bloom(x,y-lift,10,"#ffc771");ellipse(x,y-lift,3,3,"#fff2c8");continue;}
      const ink=color(f.owner,s.you);
      if(f.stopped&&f.battery){
        const [sx,sy]=project(f.battery);
        line(sx,sy,sx+(x-sx)*k,sy+(y-lift-sy)*k,"#ffda95",2);
        bloom(sx+(x-sx)*k,sy+(y-lift-sy)*k,13,"#ffffffbf");
      }else{
        c.strokeStyle=ink;c.lineWidth=1.6;c.beginPath();c.ellipse(bx,by,(24+24*(1-k))*z,14*z,0,0,Math.PI*2);c.stroke();
        if(k>.8){
          const plunge=(k-.8)*5;
          const dx=x+(bx-x)*plunge,dy=y+(by-y)*plunge-lift*(1-plunge*plunge);
          line(dx-6,dy-9,dx,dy,"#ffd587",3);bloom(dx,dy,13,"#ff8f29");
        }
        line(bx-12,by,bx+12,by,ink,1);line(bx,by-8,bx,by+8,ink,1);
      }
      ellipse(x,y,24*z,8*z,"#0005");
      c.save();c.translate(x,y-lift);c.rotate(Math.atan2(by-ay,bx-ax));c.scale(z,z);
      for(const dy of [-6,6])line(-10,dy,-72,dy,"#e0edff77",2.2);
      c.beginPath();c.moveTo(24,0);
      for(const [px,py] of [[-11,-27],[-8,-6],[-17,-9],[-14,0],[-17,9],[-8,6],[-11,27]])c.lineTo(px,py);
      c.closePath();c.fillStyle="#243548";c.strokeStyle=ink;c.lineWidth=1.5;c.fill();c.stroke();
      line(15,0,-9,0,"#dce8f7",2);c.restore();
    }
    c.restore();
  }
  return draw;
}
