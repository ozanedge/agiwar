import {lowFlash} from "./lighting";
import {BRIDGES,RIVER,type Point} from "../../../shared/front";
import type {StateMsg} from "../../../shared/types";
type Project=(p:Point)=>[number,number];

export function atmosphere(c:CanvasRenderingContext2D,s:StateMsg,t:number,z:number,w:number,h:number,
  project:Project,bloom:(x:number,y:number,r:number,ink:string)=>void){
  const {night,rain}=s.front.weather, sunset=4*night*(1-night);
  const [ox,oy]=project({x:0,y:RIVER});
  const inside=(x:number,y:number,r:number)=>x>=-r&&x<=w+r&&y>=-r&&y<=h+r;
  c.save();
  // Sunlight moves across the valley as the day progresses.
  const sun=(1-Math.cos(t*Math.PI/90))*.5;
  c.globalAlpha=(rain?.25:1)*(1-night);
  bloom(w*(.04+.84*sun),-.12*h,Math.max(w,h)*.82,sunset>.25?"#ff9b4152":"#ffcf792b");
  c.globalAlpha=1;
  if(rain||sunset>.01){
    c.fillStyle=rain?"#132c4c2b":"rgba(231,103,28,"+sunset*.065+")";
    c.fillRect(0,0,w,h);
  }
  // Current runs along the river, leaving the deck and approaches clear.
  if(inside(ox+1170*z,oy+585*z,1350*z)){
    c.lineCap="round";c.lineWidth=Math.max(.58,z*.65);
    c.beginPath();
    for(let i=0;i<610;i++){
      const p=(i*33.713+t*(1.6+i%7*.24))%s.gridW;
      const bank=Math.sin(i*70.62)*10,delta=Math.min(Math.abs(p-BRIDGES[0]),Math.abs(p-BRIDGES[1]));
      if(delta<9)continue;
      const x=ox+(p-bank)*4.5*z,y=oy+(p+bank)*2.25*z;
      if(!inside(x,y,20*z))continue;
      const size=(.55+.5*Math.sin(i*3+t*2))*(i%11===0?14:6)*z;
      c.moveTo(x,y);c.lineTo(x+size,y+size*(.3+.14*Math.sin(i*5+t)));
    }
    c.strokeStyle=night>.6?"#60bcdf35":"#e0ffff66";c.stroke();
    for(let i=0;i<2;i++){
      const center=BRIDGES[i],x=ox+center*4.5*z,y=oy+center*2.25*z;
      if(!inside(x,y,210*z))continue;
      c.save();c.translate(x,y);c.scale(z,z);
      for(const pier of [-10,0,10]){
        const px=33-pier*4.5,py=25+pier*2.25;
        c.fillStyle="#d7fbff77";
        for(let k=0;k<30;k++){
          const phase=(t*1.25+k*.137)%1;
          c.globalAlpha=1-phase;
          c.fillRect(px+phase*29+Math.sin(k)*5,py+phase*13+Math.cos(k*6.6)*4,2+(k%3),.65);
        }
      }
      c.globalAlpha=1;
      const down=s.front.bridges[i];
      for(const rail of [-6.7,6.7])for(const u of [-18,-9,0,9,18]){
        if(down&&!u)continue;
        const lx=(rail-u)*4.5,ly=(rail+u)*2.25-16;
        bloom(lx,ly,11+night*8,"#ffbf5d95");
        c.fillStyle="#ffffd4";c.fillRect(lx-1,ly-1,2.4,1.6);
        if(rain||night>.15){
          c.fillStyle="#ffc76760";
          for(let k=0;k<12;k++)c.fillRect(lx+Math.sin(k*12+t*3)*2,ly+16+k*.8,2,.54);
        }
      }
      if(down>425){
        const elapsed=Math.max(0,t-(s.tick-450+down)/10);
        // Two severed sections fall separately, followed by the spray.
        if(elapsed<1.2)for(const dir of [-1,1]){
          c.save(); c.translate(dir*25,-dir*12+elapsed*elapsed*21);
          c.rotate(-.46+dir*elapsed*.83);c.globalAlpha=1-elapsed/1.2;
          c.fillStyle="#414a4f"; c.fillRect(-21,-14,42,28);
          c.fillStyle="#dfb16b";c.fillRect(-19,0,38,.85);c.restore();
        }
        if(!lowFlash&&elapsed<.68){c.globalAlpha=.45*Math.min(1,elapsed/.08)*(1-elapsed/.68);bloom(0,0,82,"#ff992aff");}
        for(let k=0;k<120;k++){
          const q=elapsed-.28-(k%17)*.04;
          if(q<0||q>1.4)continue;
          const theta=k*2.4,r=q*(24+k%59);
          const dy=q*q*90-q*(75+k%48);
          if(dy>0)continue;
          c.globalAlpha=Math.max(0,1-q*.72);
          c.fillStyle=k%6?"#d0f6ff":"#152531";
          c.beginPath();
          c.ellipse(Math.cos(theta)*r,dy+Math.sin(theta)*r*.5,.43+(k%3)*.18,1.6,Math.cos(theta)*.5,0,Math.PI*2);
          c.fill();
        }
      }
      c.restore();
    }
  }
  // Small wet patches catch sky light. Drops expand from fixed points in the scene.
  if(rain)for(const p of [...s.bases,...s.outposts]){
    const [x,y]=project(p);
    if(!inside(x,y,200*z))continue;
    for(let j=0;j<9;j++){
      const dx=x+Math.sin(j*9+p.x)*105*z,dy=y+(24+Math.cos(j*7+p.y)*30)*z;
      const q=(t*1.25+j*.21)%1;
      c.fillStyle="#a2ddff25";c.strokeStyle="rgba(226,245,255,"+((1-q)*.44)+")";c.lineWidth=.7;
      c.beginPath();c.ellipse(dx,dy,12*z,2.7*z,-.12,0,Math.PI*2);c.fill();
      c.beginPath();c.ellipse(dx,dy,q*8*z,q*3*z,0,0,Math.PI*2);c.stroke();
    }
  }
  c.restore();
}
