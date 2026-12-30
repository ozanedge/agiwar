import { BRIDGES, RIVER, ROWS } from "../../../shared/front";
import { CLIFF_SLOPE, heightAt, elevFromHeight } from "../../../shared/terrain";

type Ctx = CanvasRenderingContext2D;
export function surface(w:number,h:number) {
  const c=document.createElement("canvas");
  c.width=w; c.height=h;
  return c.getContext("2d")!;
}
export async function loadArt(name:string) {
  const img=new Image();
  img.src="/units/"+name+".webp";
  try { await img.decode(); return img; } catch { return null; }
}

// Sprite boundaries in the alpine atlas. All positions in the scene are foot positions.
const cols=[0,317,633,940,1254], rows=[0,307,623,932,1254];
export function paintSprite(c:Ctx,sheet:HTMLImageElement,id:number,x:number,y:number,size:number) {
  const i=id%4,j=id>>2;
  c.drawImage(sheet,cols[i]+1,rows[j]+1,cols[i+1]-cols[i]-2,rows[j+1]-rows[j]-2,
    x-size/2,y-size*.88,size,size);
}
export function roll(seed:number) {
  return ()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
}

function materialMap(photo:HTMLImageElement|null) {
  // Mirrored, power-of-two tiles with the seams between source photographs excluded.
  const ctx=surface(512,512);
  for(let i=0;i<4;i++){
    const x=(i%2)*256,y=(i>>1)*256;
    if(photo)ctx.drawImage(photo,5+(i%2)*627,5+(i>>1)*627,616,616,x,y,256,256);
    else {ctx.fillStyle=["#57662c","#655c54","#76614c","#16525c"][i];ctx.fillRect(x,y,256,256);}
  }
  return ctx.getImageData(0,0,512,512).data;
}
const SOIL_OFFSET=256*512*4; // lower-left atlas quadrant
const clamp=(n:number)=>Math.min(1,Math.max(0,n));
export function valley(seed:number,W:number,H:number,sheet:HTMLImageElement|null,photo:HTMLImageElement|null) {
  const random=roll(seed), M=56, nx=W+2*M, ny=H+2*M;
  const originX=Math.ceil((H+2*M)*4.5)+8,originY=Math.ceil(M*4.5)+128;
  const c=surface(Math.ceil((nx+ny)*4.5)+16,Math.ceil((nx+ny)*2.25)+160);
  const {width,height}=c.canvas;
  const buf=c.createImageData(width,height),pixels=buf.data,tex=materialMap(photo);
  const h=new Float32Array(nx*ny),lift=new Float32Array(nx*ny);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const x=i-M,y=j-M, key=j*nx+i;
    const outside=Math.max(0,-x,-y,x-W+1,y-H+1)/M;
    h[key]=heightAt(x,y,seed,W,H)+1.2*outside*outside;
    lift[key]=elevFromHeight(h[key]);
  }
  // Back-to-front scan conversion of the actual terrain heights. Including the exposed
  // downhill walls here avoids hundreds of thousands of transient GPU polygons.
  const bendX=Int16Array.from({length:height},(_,y)=>Math.round(7*Math.sin(.036*y)+11*Math.sin(.021*y)));
  const bendY=Int16Array.from({length:width},(_,x)=>Math.round(10*Math.sin(.029*x)+6*Math.sin(.069*x)));
  const props:{x:number;y:number;id:number;size:number}[]=[];
  const plants:{x:number;y:number;dry:boolean}[]=[];
  const scatter=roll(seed+511);
  const grain=Float32Array.from({length:256*256},()=>scatter()-.5);
  const buildings=ROWS.flatMap(y=>BRIDGES.slice(0,2).map(x=>({x,y})));
  for(let diag=0;diag<nx+ny-1;diag++){
    for(let i=Math.max(1,diag-ny+2);i<=Math.min(diag-1,nx-2);i++){
      const j=diag-i,x=i-M,y=j-M,key=j*nx+i,e=lift[key],v=h[key];
      const cx=originX+(x-y)*4.5,cy=originY+(x+y)*2.25-e;
      const rim=Math.max(0,-x,-y,x-W+1,y-H+1)/M;
      const bank=Math.abs(y-RIVER),lane=Math.min(Math.abs(BRIDGES[0]-x),Math.abs(BRIDGES[1]-x),Math.abs(BRIDGES[2]-x));
      const dx=h[key+4]-h[key-4]||0,dy=h[key+4*nx]-h[key-4*nx]||0;
      // The river drop is a beach. Only show rock faces on real inland obstructions.
      const cliff=bank>17 && (Math.max(Math.abs(dx),Math.abs(dy))>8*CLIFF_SLOPE||v>=.82);

      const ripple=Math.sin(x*.09)+.74*Math.sin(x*.28+seed)+.5*Math.sin(x*.61);
      const shore=bank+ripple*(lane<13?0:1);
      const water=v<.34||shore<13.1;
      // Feather dry sand into grass with a narrow belt of sun-bleached turf.
      const fleck=Math.sin(x*.16+Math.sin(y*.067)*2)+.65*Math.cos(y*.26+x*.17);
      const sand=Math.max(clamp((.417-v+.005*fleck)*32),clamp((18.5+fleck-shore)*.24));
      const wet=clamp((16.5-shore)*.29);
      const upland=clamp((v-.488)*5);
      const apron=Math.min(Math.hypot(x-260,y-20),Math.hypot(x-260,y-780));
      const bend=Math.sin(Math.max(0,bank-18)*.037)*3;
      const road=Math.min(Math.abs(x-BRIDGES[0]-bend),Math.abs(x-BRIDGES[1]-bend),Math.abs(x-BRIDGES[2]-2*bend));
      const approach=clamp((132-bank+fleck*4)/48);
      const trail=bank>12?Math.min(1,Math.max(0,(8+random()*2-road)*.36))*approach:0;
      const paved=Math.max(trail,Math.min(1,Math.max(0,(31+random()*3-apron)*.28)));
      const mat=water?3:cliff?1:0;
      const offset=((mat&1)*256+(mat>>1)*131072)*4;
      const sun=Math.max(.58,Math.min(1.32,1-dx*1.63-dy*.48));
      const mottling=.986+.051*Math.sin(x*.042+Math.sin(y*.064))+.037*Math.sin(y*.105+x*.06)+.029*random();
      const shade=sun*mottling*(1-rim*rim*(3-2*rim));
      const shoal=water?Math.max(0,Math.min(1,(shore-7)/5)):0;
      const foam=water&&lane>12&&Math.abs(shore-12.6)<1.25?random()*.8:0;
      const ford=water&&Math.abs(x-BRIDGES[2])<11? .55:0;
      const rut=1-trail*(.17+random()*.14)*clamp((1.24-Math.abs(Math.abs(road-3.5)-1.35))*1.25);
      const r=water?.54:1.04,g=water?.89:1.03,b=water?.94:1.06;
      const woods=Math.sin(x*.082+Math.sin(y*.05)*2)+Math.cos(y*.079)+Math.sin(.12*(x-y));
      const grove=clamp((woods-.45)*.67);
      const meadowR=94-32*upland-22*grove,meadowG=121-22*upland-21*grove,meadowB=57+3*upland-8*grove;
      const beachR=203-68*wet,beachG=165-63*wet,beachB=109-43*wet;
      const add=water?shoal*16+foam*93+ford*62:0;
      for(let px=Math.ceil(cx-4.5);px<cx+4.5;px++){
        const half=2.25-Math.abs(px-cx)*.5, drop=e-lift[key+(px<cx?nx:1)];
        const top=Math.ceil(cy-half),end=cy+half+Math.max(drop,0)+.7;
        const vShift=bendY[px];
        for(let py=top;py<end;py++){
          const u=px+bendX[py],v=py+vShift;
          const tx=(u&256)?255-(u&255):u&255,ty=(v&256)?255-(v&255):v&255;
          const a=offset+((tx+(ty<<9))<<2),k=(px+py*width)<<2;
          const l=shade*rut*(py>cy+half&&drop>.6?(px<cx?.52:.7):1);
          if(mat===0){
            // Use fine, low contrast grain instead of embedding rock highlights in every
            // patch of turf. Break up field boundaries at sub-cell resolution.
            const noise=grain[(px&255)+((py&255)<<8)];
            const turf=tex[a+1]-104;
            const dry=clamp(sand+4*sand*(1-sand)*(turf*.006+noise*.27));
            const straw=4*dry*(1-dry);
            const detail=(turf*.67+noise*27)*(1-dry*.52);
            const grass=1-dry;
            const soil=tex[a+SOIL_OFFSET+1]*.68;
            pixels[k]=5+l*((meadowR*grass+beachR*dry+straw*15+detail)*(1-paved)+(soil+71)*paved);
            pixels[k+1]=11+l*((meadowG*grass+beachG*dry+straw*7+detail)*(1-paved)+(soil+46)*paved);
            pixels[k+2]=15+l*((meadowB*grass+beachB*dry+detail*.72)*(1-paved)+(soil+23)*paved);
          }else{
            pixels[k]=5+l*(tex[a]*r+add);
            pixels[k+1]=11+l*(tex[a+1]*g+add);
            pixels[k+2]=15+l*(tex[a+2]*b+add);
          }
          pixels[k+3]=255;
        }
      }
      // Low scrub provides scale without hiding vehicles or looking like cover.
      if(sheet&&!water&&!cliff&&rim===0&&paved===0&&apron>38&&scatter()<.0015+.015*grove+.009*(1-Math.abs(sand*2-1)))
        plants.push({x:cx,y:cy,dry:sand>.22});
      // Leave the roads, ford, low meadows and sandy banks open to formations.
      if(!sheet||rim>.3||water||apron<45||lane<19||bank<23||paved>0||sand>.16)continue;
      if(random()>(cliff?.012:woods>1.28&&v>.446?.019:woods>1.37?.003:0))continue;
      if(buildings.some(a=>Math.hypot(x-a.x,y-a.y)<23))continue;
      const id=cliff?(random()<.35?7:10):random()<.13?9:random()<.31?5:random()<.6?8:6;
      const size=(id===7?55:id===10?23:id===5?61:49)*(.56+random()*.75);
      props.push({x:cx,y:cy,id,size});
    }
  }
  c.putImageData(buf,0,0);
  for(const {x,y,dry} of plants){
    const count=3+scatter()*11;
    c.fillStyle=dry?"#95652866":"#32482666";
    c.fillRect(x-3,y,8,1.25);
    for(let i=0;i<count;i++){
      const u=x+scatter()*11-6,v=y+scatter()*3-1;
      c.fillStyle=dry?"#65532399":"#253d19ae";
      c.fillRect(u,v,1.5+scatter()*2,1.25);
      c.fillStyle=dry?"#f4d799cf":i%4===0?"#e7cb73cd":"#97ad45c4";
      c.fillRect(u-.7,v,1+scatter(),-1-scatter()*2.25);
    }
  }
  // Contact occlusion and a second, longer shadow down-sun.
  for(const {x,y,size:s} of props){
    c.fillStyle="rgba(5,14,17,.28)";
    c.beginPath();c.ellipse(x+s*.26,y+s*.058,s*.5,s*.105,.21,0,Math.PI*2);c.fill();
    c.fillStyle="rgba(2,8,11,.43)";
    c.beginPath();c.ellipse(x,y,s*.32,s*.117,0,0,Math.PI*2);c.fill();
  }
  if(sheet){
    for(const p of props){
      c.save();c.translate(p.x,p.y);
      if(random()<.48)c.scale(-1,1);
      paintSprite(c,sheet,p.id,0,0,p.size);
      c.restore();
    }
    for(const a of [...buildings,{x:260,y:20},{x:260,y:780}]){
      const X=originX+(a.x-a.y)*4.5,Y=originY+(a.x+a.y)*2.25-lift[(a.y+M)*nx+a.x+M];
      const factor=a.x===260?2.1:1;
      c.save();c.translate(X,Y);c.scale(factor,factor);
      const contact=c.createRadialGradient(0,0,18,0,0,76);
      contact.addColorStop(0,"#101a1e90");contact.addColorStop(1,"#101a1e00");
      c.save();c.scale(1,.53);c.fillStyle=contact;c.fillRect(-76,-76,152,152);c.restore();
      for(const [u,w] of [[-47,8],[42,16],[56,7]])paintSprite(c,sheet,11,u,w,18+random()*9);
      c.restore();
    }
  }
  return {canvas:c.canvas,minX:-originX,minY:-originY};
}
