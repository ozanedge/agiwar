import {lowFlash} from "./lighting";
// Small procedural source textures shared by Pixi and the independent canvas.
// Generate once at load. No image downloads or pixel processing during combat.
const sat=(n:number)=>Math.min(1,Math.max(0,n));
const smooth=(x:number)=>x*x*(3-2*x);
type RGB=[number,number,number];
function paint(w:number,h:number,shader:(x:number,y:number,data:Uint8ClampedArray,i:number)=>void){
  const canvas=document.createElement("canvas");
  canvas.width=w;canvas.height=h;
  const c=canvas.getContext("2d")!;
  const img=c.createImageData(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)
    shader((x+.5)/w,(y+.5)/h,img.data,4*(y*w+x));
  c.putImageData(img,0,0);
  return canvas;
}

// A seeded tile of smooth value noise. Warp low frequencies before adding
// progressively finer ridges so the edge of a rolling plume breaks up.
function noise(seed:number){
  const grid=new Float32Array(4096);
  for(let i=0;i<grid.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    grid[i]=seed/4294967296;
  }
  return (x:number,y:number)=>{
    const i=Math.floor(x),j=Math.floor(y),u=smooth(x-i),v=smooth(y-j);
    const a=(i&63),b=((i+1)&63),c=(j&63)*64,d=((j+1)&63)*64;
    return (grid[c+a]*(1-u)+grid[c+b]*u)*(1-v)+(grid[d+a]*(1-u)+grid[d+b]*u)*v;
  };
}
const heat:RGB[]=[[35,27,35],[61,31,29],[141,39,12],[237,67,5],[255,130,8],[255,167,35],[255,191,73],[255,207,108],[255,219,145]];
function plume(seed:number,fire:boolean){
  const n=noise(seed);
  return paint(128,128,(x,y,data,i)=>{
    const dx=2*x-1,dy=2*y-1,r2=dx*dx+dy*dy;
    if(r2>=1)return;
    let u=x*4+1.25*n(3*x,3*y),v=y*4+1.25*n(3*y+10,3*x);
    let f=0;
    for(let k=0;k<5;k++){
      f+=(.5-Math.abs(n(u,v)-.5)*2)*(.54/(1<<k));
      const t=u;u=1.78*u-1.17*v;v=1.17*t+1.78*v;
    }
    const density=.72-r2+f*.91;
    const opacity=smooth(sat(density*4))*smooth(sat((1-r2)*4.5));
    if(fire){
      const t=sat(.065+density*.85+f*.95+dy*.11)*7.999;
      const j=t|0,ku=t-j;
      for(let k=0;k<3;k++)data[i+k]=heat[j][k]*(1-ku)+heat[j+1][k]*ku;
      data[i+3]=opacity*255;
    }else{
      const l=93-52*dy+f*142+35*r2;
      data[i]=l+3;data[i+1]=l+1;data[i+2]=l+6;
      data[i+3]=opacity*222;
    }
  });
}
// Tapered incandescent wake, narrow colored filament, bright nose at x = .84.
// Colour falls off faster than intensity as the metal cools at the tail.
function streak(color:RGB,tip:RGB){
  return paint(192,48,(x,y,data,i)=>{
    const d=(x-.84)*4,h=(y-.5)*2;
    const head=Math.exp(-d*d*19-h*h*11);
    const trail=smooth(sat(x/.85))*Math.exp(-65*Math.max(0,d)**2);
    const q=h/(.27+x*.73);
    const core=Math.exp(-q*q*56)*trail;
    const glow=Math.exp(-q*q*4.8)*trail;
    for(let k=0;k<3;k++)data[i+k]=color[k]+(tip[k]-color[k])*sat(core*1.8+head*.97);
    data[i+3]=255*sat(core*1.6+glow*.56+head*.78);
  });
}
function makeArt(){
  const seeds=[39,731,5813];
  return {
    flame:seeds.map(seed=>plume(seed,true)),
    cloud:seeds.map(seed=>plume(seed,false)),
    shot:streak([255,123,14],[255,207,123]),motor:streak([255,66,5],[255,184,92]),ion:streak([56,157,231],[123,201,230]),
    glow:paint(96,96,(x,y,data,i)=>{
      const d=4*((x-.5)**2+(y-.5)**2);
      data[i]=255;data[i+1]=91+85*Math.exp(-18*d);data[i+2]=24+59*Math.exp(-40*d);
      data[i+3]=255*Math.exp(-5.3*d);
    })
  };
}
let atlas:ReturnType<typeof makeArt>|undefined;
export function ordnance(){return atlas??=makeArt();}


// Canvas counterparts for strategic flights and the low-power map. Derive
// particle positions from event age so scrubbing a replay is deterministic.
type Context=CanvasRenderingContext2D;
function stamp(c:Context,image:HTMLCanvasElement,x:number,y:number,r:number,alpha:number,ry=r){
  if(alpha<=0||r<=0)return;
  c.globalAlpha=sat(alpha);
  c.drawImage(image,x-r,y-ry,2*r,2*ry);
}
export function burst(c:Context,x:number,y:number,r:number,t:number,seed:number,air=false){
  if(t<0||t>3.2)return;
  const a=ordnance();
  const spread=1-Math.exp(-t*7);
  c.save();
  const rise=smooth(sat(t/(lowFlash ? .16 : .075)));
  if(!air&&t<.65){
    if(!lowFlash)stamp(c,a.glow,x,y,3.1*r,(.6-t)*rise*.56,1.55*r);
    const radius=r*(.45+2.7*spread);
    c.globalAlpha=(lowFlash ? .24 : .48)*rise*(1-t/.65)**2;
    c.strokeStyle="#ffdda4";c.lineWidth=r*.05;
    c.beginPath();c.ellipse(x,y,radius,radius*.48,0,0,Math.PI*2);c.stroke();
  }
  for(let i=0;i<6;i++){
    const angle=seed+i*2.4;
    const u=t*(.31+i*.013);
    const dx=Math.cos(angle)*r,dy=Math.sin(angle)*r;
    stamp(c,a.cloud[i%3],x+dx*spread+u*r,y+dy*.55*spread-r*(.4+u*2.4),
      r*(.22+spread*.74+u*.85),Math.min(t*3,(1-u)*.72));
  }
  if(t<1.35){
    for(let i=0;i<10;i++){
      const angle=seed+i*2.4;
      const reach=(1-i*.078)*r*spread;
      const age=t/(.56+i*.042);
      if(age>=1)continue;
      c.save();c.translate(x+Math.cos(angle)*reach,y+Math.sin(angle)*reach*.6-r*(.12+t*(.9+i*.1)));
      c.rotate(angle+t*(i%2?1:-1));
      stamp(c,a.flame[i%3],0,0,r*(.4+spread*.54),rise*(1-age**1.6)*(lowFlash ? .42 : .94));
      c.restore();
    }
    if(!lowFlash){
      stamp(c,a.glow,x,y-r*(.2+t),r*1.35,rise*(.44-.91*t));
      stamp(c,a.glow,x,y-r*.2,r*3.1,rise*(.5-t*2),r*.16);
    }
    for(let i=0;i<(lowFlash ? 6 : 24);i++){
      const angle=seed+i*2.4,k=t/(.53+(i%6)*.15);
      if(k>=1)continue;
      const speed=r*(1.4+i%4);
      const vx=Math.cos(angle)*speed,vy=Math.sin(angle)*speed*.6;
      const height=r*(2.1+i%5);
      const sx=x+vx*k,sy=y+vy*k-height*k*(1-k);
      c.save();c.translate(sx,sy);c.rotate(Math.atan2(vy-height*(1-2*k),vx));
      stamp(c,a.shot,0,0,r*(.48-.31*k),rise*(1-k)*(lowFlash ? .48 : .81),r*.14);
      c.restore();
    }
  }
  c.restore();
}

// Parametric flight with a tangent-aligned nose. The wake samples the same
// parabola as the head, so it bends over the apex and ends at the muzzle.
export function round(c:Context,ax:number,ay:number,bx:number,by:number,k:number,arc:number,
                      size:number,kind:"shot"|"motor"|"ion",trail=true){
  const a=ordnance(),dx=bx-ax,dy=by-ay;
  const x=ax+dx*k,y=ay+dy*k-4*k*(1-k)*arc;
  const vy=dy-4*arc*(1-2*k);
  const length=Math.max(1,Math.hypot(dx,dy)+2*arc);
  c.save();
  if(trail){
    const n=Math.min(45,Math.ceil(length/(3*size)));
    for(let i=1;i<=n;i++){
      const v=k-i/n;
      if(v<0)break;
      const age=i/n;
      const sx=ax+dx*v,sy=ay+dy*v-4*v*(1-v)*arc;
      const drift=Math.sin(i*1.63)*3*age;
      stamp(c,a.cloud[i%3],sx,sy+(drift-7*age)*size,(3+8*age)*size,.26*(1-age));
      if(!lowFlash&&kind!=="ion"&&age<.34)stamp(c,a.glow,sx,sy,4*size,(.34-age)*1.8);
    }
  }
  c.translate(x,y);
  c.rotate(Math.atan2(vy,dx));
  if(!lowFlash&&kind!=="ion")stamp(c,a.glow,0,0,12*size,.38);
  const len=Math.min(33*size,length*k+size*6);
  c.globalAlpha=lowFlash ? .65 : .94;
  c.drawImage(a[kind],-.84*len,-7*size,len,14*size);
  c.restore();
}
