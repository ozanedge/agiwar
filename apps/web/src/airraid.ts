import {lowFlash} from "./lighting";
import {flightHeight} from "./weapons";
import {INTERCEPT_TICKS,hq,LANES,ROWS,type Flight,type Point} from "../../../shared/front";
import {burst,ordnance,round} from "./ordnance";

type Ctx=CanvasRenderingContext2D;
type Project=(point:Point)=>[number,number];
const clamp=(t:number)=>Math.min(1,Math.max(0,t));
const ease=(v:number)=>{const t=clamp(v);return t*t*(3-2*t);};
const tau=2*Math.PI;
export const altitude=212;
const cell=384; // 4 x 4 orthographic views, baked by scripts/render-bomber.py
let sheet:HTMLImageElement|undefined, shadow:HTMLCanvasElement|undefined;
export function preloadBomber(){
  if(sheet||typeof Image==="undefined")return;
  const img=new Image();
  img.onload=()=>{
    sheet=img;
    // Cache a soft silhouette at half resolution. The shadow follows terrain,
    // while the aircraft maintains its flight level across the hills.
    const mask=document.createElement("canvas");
    mask.width=mask.height=cell*2;
    const c=mask.getContext("2d")!;
    c.filter="blur(2px)";
    c.drawImage(img,0,0,mask.width,mask.height);
    c.filter="none";
    c.globalCompositeOperation="source-in";
    c.fillStyle="#030713";c.fillRect(0,0,mask.width,mask.height);
    shadow=mask;
  };
  img.src="/units/strike.webp";
}

// Project the model in the same basis as the Blender camera. Matching by
// direction also works when air defense shortens the run to a point mid-route.
export function bearing(f:Flight){
  const dx=f.x-f.origin.x,dy=f.y-f.origin.y;
  const angle=Math.atan2(dx+dy,dx-dy);
  let frame=8*f.owner,best=-Infinity;
  const home=hq(f.owner);
  for(const [row,y] of ROWS.entries())for(const [lane,x] of LANES.entries()){
    const tx=x-home.x,ty=y-home.y;
    const dot=(tx*dx+ty*dy)/Math.hypot(tx,ty);
    if(dot>best){best=dot;frame=f.owner*8+row*2+lane;}
  }
  return {frame,cos:Math.cos(angle),sin:Math.sin(angle)};
}

// The camera leads the bomber slightly, then opens up to frame the drop
// and holds the impact site. The pilot can break the follow at any time.
export function raidCamera(f:Flight,tick:number,project:Project,w:number,h:number){
  const [ax,ay]=project(f.origin),[bx,by]=project(f);
  const span=f.end-f.start,remaining=f.end-tick;
  const approach=clamp((tick-f.start+1.3)/span);
  const weight=f.stopped?1:.5*ease(remaining/9)+.5*ease((remaining-12)/10);
  const x=(ax-bx)*(1-approach),y=(ay-by)*(1-approach)-altitude;
  const cx=bx+x*weight,cy=by+y*weight;
  const reveal=f.stopped?0:ease((25-remaining)/10);
  // Fit the faster run on narrow screens too, including the aircraft
  // above the target while the bombs fall and the camera settles.
  const extent=2*Math.max(weight,1-weight)*reveal;
  const zoom=Math.min(2.05,w/(320+Math.abs(x)*extent),h/(225+Math.abs(y)*extent));
  return {x:w*.5-cx*zoom,y:h*.48-cy*zoom,zoom};
}

function line(c:Ctx,x:number,y:number,ex:number,ey:number,ink:string,width:number){
  c.beginPath();c.moveTo(x,y);c.lineTo(ex,ey);
  c.strokeStyle=ink;c.lineWidth=width;c.stroke();
}
function light(c:Ctx,x:number,y:number,r:number,ink:string){
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,ink);g.addColorStop(.17,ink);
  g.addColorStop(.44,ink+"69");g.addColorStop(1,ink+"00");
  c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
}
function designate(c:Ctx,x:number,y:number,remaining:number,ink:string){
  // Bracket the installation with a tightening, broken ring.
  const radius=39+26*ease(remaining/7);
  c.save();c.translate(x,y);c.scale(1,.52);
  c.lineWidth=2.5;c.strokeStyle=ink;
  c.globalAlpha=lowFlash ? .58 : .62+.09*Math.cos(remaining*3);
  for(let i=0;i<4;i++){
    const a=remaining*.44;
    c.beginPath();c.arc(0,0,radius,a,a+.84);c.stroke();
    line(c,0,-radius-3,0,-radius-12,ink,2);
    c.rotate(tau/4);
  }
  c.restore();
}

// A flight releases three finned rounds a fraction of a second apart. Their
// arcs share the aircraft's initial velocity, then fan out across the site.
function payload(c:Ctx,ax:number,ay:number,bx:number,by:number,seconds:number,duration:number){
  const art=ordnance();
  for(let i=-1;i<2;i++){
    const fall=1.44-i*.14;
    const k=1+seconds/fall;
    if(k<0||k>1)continue;
    const x0=bx-(bx-ax)*fall/duration+i*6;
    const y0=by-(by-ay)*fall/duration-altitude+7;
    const x=x0+(bx-x0)*k+i*30*k*k;
    const y=y0+(by-y0-altitude)*k+altitude*k*k+i*7*k*k;
    const a=Math.atan2(by-y0-altitude+2*altitude*k+14*i*k,bx-x0+60*i*k);
    c.save();c.translate(x,y);c.rotate(a);
    c.drawImage(art.motor,-34,-6,35,12);
    light(c,-5,0,6,"#ff8b32");
    c.fillStyle="#aebccd";
    c.beginPath();c.moveTo(-4,0);c.lineTo(-8,-4);c.lineTo(-7,4);c.closePath();c.fill();
    const metal=c.createLinearGradient(0,-2,0,2);
    metal.addColorStop(0,"#f3fcff");metal.addColorStop(.45,"#8595a9");metal.addColorStop(1,"#172639");
    c.fillStyle=metal;c.beginPath();c.ellipse(0,0,7.5,2.4,0,0,tau);c.fill();
    c.fillStyle="#ffd177";c.fillRect(3,-2,1.6,4);
    c.restore();
  }
}

function airframe(c:Ctx,f:Flight,age:number,x:number,y:number,ground:number,ink:string){
  const art=ordnance(),{frame,cos,sin}=bearing(f);
  const size=158,sc=size/50;
  const u=cell*(frame%4),v=cell*(frame>>2);
  const angle=Math.atan2(.5*sin,cos);
  const offset=(a:number,b:number,h=0):[number,number]=>[
    sc*(cos*a+sin*b),sc*(.5*(sin*a-cos*b)-.866*h)];
  const cruise=Math.hypot(f.x-f.origin.x,f.y-f.origin.y)*10/(f.end-f.start);
  const speed=cruise*Math.hypot(6.364*cos,3.182*sin);
  const length=Math.min(285,Math.min(1.6,age)*speed);
  const pulse=lowFlash ? 1 : 1+.04*Math.cos(7*age);
  c.save();c.translate(x,y);
  if(shadow){
    c.save();c.globalAlpha*=.42;
    c.drawImage(shadow,u/2,v/2,cell/2,cell/2,-size/2+8,ground-y-size/2+6,size,size);
    c.restore();
  }
  for(const side of [-1,1]){
    // Thin wake vortices at the wing tips, wider condensation behind the engines.
    for(const [a,b,r] of [[-10,20.45,1.25],[-9.7,4.1,4.1]]){
      const [ox,oy]=offset(a,b*side);
      c.save();c.translate(ox,oy);c.rotate(angle);
      if(length>1){
        // Layer a narrow vortex over a soft fringe. Sample along the wake
        // by distance so its ripples drift behind the moving wing.
        const vapor=c.createLinearGradient(0,0,-length,0);
        vapor.addColorStop(0,"#efffffe0");vapor.addColorStop(.28,"#c5def590");vapor.addColorStop(1,"#aac8e300");
        for(const spread of [3.2,2.65,2.1,1.55,1.1,.74,.42]){
          c.save();
          c.globalAlpha*=.34*Math.exp(-spread*.79);
          c.fillStyle=vapor;c.beginPath();
          for(const sign of [1,-1])for(let i=0;i<=30;i++){
            const t=sign===1?i/30:1-i/30;
            const wave=Math.sin(age*5-t*17+side);
            const drift=side*t*(7+3*Math.sin(age*3-t*9))+t*(3*wave+Math.sin(t*39-age*7));
            c.lineTo(-t*length,drift+sign*r*spread*(.27+t*(1.4+.48*wave)));
          }
          c.closePath();c.fill();c.restore();
        }
      }
      c.restore();
    }
    for(let j=0;j<2;j++){
      const [ex,ey]=offset(-9.64+j*1.22,side*(3.23+j*2.14),1);
      c.save();c.translate(ex,ey);c.rotate(angle);
      c.globalAlpha*=lowFlash ? .47 : .78;
      c.drawImage(art.ion,-55*pulse,-7,65*pulse,14);
      c.drawImage(art.ion,-26*pulse,-10,31*pulse,20);
      c.restore();
    }
  }
  if(sheet)c.drawImage(sheet,u,v,cell,cell,-size/2,-size/2,size,size);
  // Navigation lights follow the mesh. Friendly and hostile lights are
  // readable at night without outlining the aircraft.
  c.globalAlpha*=lowFlash ? .45 : .75;
  for(const side of [-1,1]){
    const [tx,ty]=offset(-9.5,20.5*side,.62);
    light(c,tx,ty,lowFlash ? 5 : 6+1.6*Math.cos(age*4),ink);
    const [ex,ey]=offset(-9.4,side*3.23,1);
    if(sin<.6)light(c,ex,ey,10*pulse,"#4ea5ff");
  }
  c.restore();
}


function countermeasures(c:Ctx,x:number,y:number,angle:number,sec:number){
  const art=ordnance();
  c.save();c.translate(x,y);c.rotate(angle);
  for(let n=0;n<4;n++){
    const age=sec-.14*n;
    if(age<0)continue;
    for(const side of [-1,1]){
      const reach=side*(52+n*17);
      const px=-110*age-26,py=reach*(1-Math.exp(-age*2.3));
      c.strokeStyle="#dbd3c960";c.lineWidth=1.8;
      c.beginPath();c.moveTo(-26,0);c.quadraticCurveTo(px*.57,py,px,py);c.stroke();
      c.save();c.translate(px,py);c.globalAlpha*=lowFlash ? .38 : .76;
      c.rotate(Math.atan2(reach*2.3*Math.exp(-age*2.3),-110));
      c.drawImage(art.motor,-24,-4,28,8);
      light(c,0,0,10,"#ffab4a");c.restore();
    }
  }
  c.restore();
}

function detonation(c:Ctx,x:number,y:number,t:number,seed:number,air:boolean){
  const art=ordnance();
  c.save();c.translate(x,y);
  if(!air){
    // Expanding pressure front and a broken ring of dust around the site.
    const reach=134*(1-Math.exp(-t*4.9));
    c.save();c.scale(1,.5);
    c.globalAlpha=(lowFlash ? .23 : .48)*ease(t/.09)*(1-clamp(t/.88))**2;
    c.beginPath();c.arc(0,0,reach,0,tau);
    c.lineWidth=1.8+t*4;c.strokeStyle="#ffe9c5";c.stroke();
    for(let i=0;i<34&&t<1.6;i++){
      const a=i*2.4+seed;
      const r=reach*(.84+.14*Math.cos(i*17));
      const size=(15+t*35)*(.9+.32*Math.sin(i*16));
      c.save();c.translate(r*Math.cos(a),r*Math.sin(a));c.rotate(a+t);
      c.globalAlpha=(.29+.14*Math.sin(i*12))*ease(t*9)*(1-t/1.6);
      c.drawImage(art.cloud[i%3],-size,-size,2*size,2*size);
      c.restore();
    }
    c.restore();
  }
  // Shards trail luminous fragments and smoke along ballistic arcs.
  if(t<1.7){
    for(let i=0;i<15;i++){
      const a=seed+i*2.4, vx=Math.cos(a)*(92+i%4*48);
      const vy=Math.sin(a)*57-105-(i%5)*38;
      const k=t/(.8+i%6*.17);
      if(k>=1)continue;
      const dx=vx*t,dy=vy*t+197*t*t;
      if(dy>(air?altitude:0)+i%4*5)continue;
      c.save();c.globalAlpha=1-k;
      for(let j=1;j<6;j++){
        const s=t-j*.028;
        if(s<0)break;
        c.globalAlpha=(1-k)*.34;
        c.drawImage(art.cloud[(j+i)%3],vx*s-6,vy*s+197*s*s-6,12,12);
      }
      c.globalAlpha=1-k;c.translate(dx,dy);c.rotate(Math.atan2(vy+394*t,vx));
      c.globalAlpha*=lowFlash ? .47 : .78;c.drawImage(art.motor,-23,-5,28,10);c.restore();
    }
  }
  burst(c,0,0,air?29:36,t,seed,air);
  if(air){
    burst(c,24,-7,18,t-.12,seed+7,true);
    burst(c,-31,12,17,t-.2,seed+3,true);
  }else{
    burst(c,-30,-7,23,t-.075,seed+5);
    burst(c,30,7,26,t-.15,seed+8);
    burst(c,0,-19,31,t-.26,seed+3,true);
  }
  if(!lowFlash&&t<.35){
    c.globalAlpha=.34*ease(t/.09)*(1-t/.35)**2;
    c.drawImage(art.glow,-145,-81,290,162);
    c.drawImage(art.glow,-193,-7,386,14);
  }
  c.restore();
}

// All coordinates below are in unzoomed world pixels, with the impact at
// (0,0). The event clock also drives the fly-through in paused/seeked replays.
export function drawRaid(c:Ctx,f:Flight,tick:number,project:Project,z:number,ink:string){
  const t=(tick-f.end)/10,age=(tick-f.start)/10,duration=(f.end-f.start)/10;
  if(age<0||t>3.5||duration<=0)return;
  const [tx,ty]=project(f),[sx,sy]=project(f.origin);
  const ax=(sx-tx)/z,ay=(sy-ty)/z;
  const k=age/duration;
  const x=ax*(1-k),ground=ay*(1-k);
  const climb=56*ease(t/1.5);
  const y=ground-altitude-climb;
  c.save();c.translate(tx,ty);c.scale(z,z);
  if(t>=0)detonation(c,0,f.stopped?-altitude:0,t,f.start+f.owner,f.stopped);
  if(t<0&&f.stopped&&f.battery){
    const [mx,my]=project(f.battery);
    const a=(mx-tx)/z,b=(my-ty)/z-flightHeight(f.battery.unit);
    const chase=clamp(1+t*10/INTERCEPT_TICKS);
    countermeasures(c,x,y,Math.atan2(-ay,-ax),chase*INTERCEPT_TICKS/10);
    round(c,a,b,0,-altitude,chase,45,1.95,"ion");
  }else if(t<0){
    designate(c,0,0,-t,ink);
    payload(c,ax,ay,0,0,t,duration);
  }
  if(t<0||(!f.stopped&&t<1.65)){
    c.globalAlpha=1-ease((t-1.05)/.6);
    const [,terrain]=project({x:f.origin.x+(f.x-f.origin.x)*k,y:f.origin.y+(f.y-f.origin.y)*k});
    airframe(c,f,age,x,y,(terrain-ty)/z,ink);
  }
  c.restore();
}
