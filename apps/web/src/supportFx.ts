import {WEAPONS,lastImpact,type Aim,type Salvo} from "../../../shared/fireSupport";
import type {Point} from "../../../shared/front";
import {lowFlash} from "./lighting";
import {burst,ordnance,round} from "./ordnance";

type Project=(p:Point)=>[number,number];
type Context=CanvasRenderingContext2D;
const tau=Math.PI*2;

// Project the ground circle through the same terrain samples as the units.
// A preview is local to the player. A committed target is visible to both.
export function drawZone(c:Context,aim:Aim,project:Project,ink:string,label:string) {
  const [x,y]=project(aim),r=WEAPONS[aim.weapon].radius;
  c.save();
  c.strokeStyle=ink;c.fillStyle=ink;
  let top=y;
  c.beginPath();
  for(let i=0;i<80;i++){
    const a=i*tau/80;
    const [px,py]=project({x:aim.x+r*Math.cos(a),y:aim.y+r*Math.sin(a)});
    top=Math.min(top,py);
    if(i===0)c.moveTo(px,py);else c.lineTo(px,py);
  }
  c.closePath();c.lineWidth=1.8;
  c.globalAlpha=lowFlash?.055:.09;c.fill();
  c.globalAlpha=.92;c.setLineDash([10,5]);c.stroke();c.setLineDash([]);
  c.beginPath();
  c.ellipse(x,y,14,7,0,0,tau);
  for(const sign of [-1,1]){
    c.moveTo(x+sign*7,y);c.lineTo(x+sign*24,y);
    c.moveTo(x,y+sign*4);c.lineTo(x,y+sign*14);
  }
  c.stroke();
  c.font="bold 12px ui-monospace, monospace";c.textAlign="center";
  const half=Math.ceil(c.measureText(label).width/2)+10;
  const labelY=Math.min(y-52,Math.max(6,top-30));
  c.fillStyle="#06131bf5";c.fillRect(x-half,labelY,2*half,23);
  c.fillStyle=ink;c.fillRect(x-half,labelY,3,23);c.fillRect(x+half-3,labelY,3,23);
  c.fillText(label,x,labelY+16);
  c.restore();
}

function shock(c:Context,x:number,y:number,r:number,t:number){
  if(t<0||t>1.05)return;
  const k=t/1.05,spread=r*(1-(1-k)**3);
  c.save();
  c.beginPath();c.ellipse(x,y,spread,spread*.5,0,0,tau);
  c.globalAlpha=Math.min(1,k*14)*(1-k)**2*(lowFlash?.25:.54);
  c.strokeStyle="#f5b469";c.lineWidth=2+r*.025*k;c.stroke();
  c.globalAlpha*=.58;
  const {cloud}=ordnance();
  for(let i=0;i<36;i++){
    const a=i*tau/36,d=spread*(.95+.04*Math.cos(i*7)),size=r*(.07+.045*Math.sin(i*23))*k;
    c.drawImage(cloud[i%3],x+d*Math.cos(a)-size,y+.5*d*Math.sin(a)-size,2*size,1.24*size);
  }
  c.restore();
}

// All velocities, launch times and offsets derive from the simulation tick.
// The same event can be scrubbed, resumed from a save or viewed tactically.
export function drawSalvo(c:Context,s:Salvo,project:Project,z:number,tick:number,you:number){
  const w=WEAPONS[s.weapon],age=tick-s.start;
  if(age<0 || tick>lastImpact(s)+35)return;
  const [x,y]=project(s),radius=4.5*Math.SQRT2*w.radius*z;
  const heavy=s.weapon==="siege",side=s.owner===0?-1:1;
  const ink=s.owner===you?"#ffcd7d":"#ff8672";
  const next=w.impacts.find(delay=>delay>age);
  for(const [wave,delay] of w.impacts.entries()){
    const t=(age-delay)/10;
    if(t< -1.25||t>3.5)continue;
    const seed=s.start*.31+wave*2.4+s.owner;
    shock(c,x,y,radius,t);
    // A single heavy penetrator or a fan of shells with staggered arrivals.
    const count=heavy?9:7;
    for(let i=0;i<count;i++){
      const a=seed+i*2.4;
      const variation=Math.sin(seed*4+i*51);
      const d=i===0?0:w.radius*(heavy?.43+.23*variation:Math.sqrt(i/count)*.89);
      const [bx,by]=i===0?[x,y]:project({x:s.x+d*Math.cos(a),y:s.y+d*Math.sin(a)});
      const elapsed=t-(heavy?(i?.11+i*.015:0):i*.041);
      if(elapsed<0){
        if(heavy&&i)continue;
        const k=1+elapsed/(heavy?1.25:.88);
        if(k<=0)continue;
        const ax=x+side*(heavy?330:390)*z,ay=y-(heavy?620:375)*z;
        const arc=(heavy?88:132+i*6)*z;
        round(c,ax,ay,bx,by,k,arc,Math.max(.85,z*(heavy?2.55:1.25)),heavy?"motor":"shot");
        if(heavy){
          // Align the casing and tail fins with the tangent of the ballistic arc.
          c.save();c.translate(ax+(bx-ax)*k,ay+(by-ay)*k-4*k*(1-k)*arc);
          c.rotate(Math.atan2(by-ay-4*arc*(1-2*k),bx-ax));c.scale(z,z);
          c.fillStyle="#242d38";c.strokeStyle="#b6b8ae";c.lineWidth=1.3;
          c.beginPath();c.moveTo(13,0);c.lineTo(2,-4);c.lineTo(-13,-4);c.lineTo(-21,-9);
          c.lineTo(-19,0);c.lineTo(-21,9);c.lineTo(-13,4);c.lineTo(2,4);
          c.closePath();c.fill();c.stroke();c.fillStyle="#ef9d47";c.fillRect(-4,-4,4,8);
          c.restore();
        }
      }else{
        const size=heavy?(i?24+10*variation:72):i?25+8*variation:33;
        burst(c,bx,by,size*z,elapsed,seed+i*7);
      }
    }
  }
  if(next!==undefined){
    const title=(s.owner===you?"":"INCOMING ")+w.name.toUpperCase();
    drawZone(c,s,project,ink,title+" · "+((next-age)/10).toFixed(1)+"s");
  }
}
