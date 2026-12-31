import type {Army} from "../../../shared/doctrine";
import {loadSheet, type UnitSheet} from "./unitSheets";
import {projModel} from "./unitProjection";

export const insignia:Record<Army["id"],string> = {
  kestrel:"M1 4l12 4 3-6 3 6 12-4-4 8-8 2-3 6-3-6-8-2z",
  ember:"M5 15 16 7l11 8v6L16 13 5 21zM5 7 16 0l11 7v5L16 5 5 12z",
  ironclad:"M2 3h6v16H2zM24 3h6v16h-6zM10 6h4V0h4v6h4v12H10z",
  citadel:"M4 2h6v5h3V2h6v5h3V2h6v15l-12 5-12-5zM14 17h4v-5h-4z",
};

// Each scene uses real battlefield models against a horizon drawn for that army.
type Piece = [type:string, x:number, y:number, width:number, heading:number];
const scenes:Record<Army["id"],Piece[]> = {
  kestrel: [["drone",35,29,44,31],["gunship",145,91,173,31]],
  ember: [["nod_rocket",64,90,67,31],["nod_rocket",190,90,71,31],["nod_flamer",122,103,90,31]],
  ironclad: [["humvee",50,76,81,30],["tank",151,100,190,31]],
  citadel: [["nod_turret",194,83,92,31],["nod_turret",90,99,144,0]],
};
const tau = Math.PI * 2;
type Pen=CanvasRenderingContext2D;

function sky(c:Pen, army:Army) {
  const color=army.color;
  const fill=c.createLinearGradient(0,0,0,162);
  fill.addColorStop(0,"#08151f");
  fill.addColorStop(.55,color);
  fill.addColorStop(.98,"#10272c");
  c.fillStyle=fill; c.fillRect(0,0,260,162);
  const haze=c.createRadialGradient(174,56,3,174,56,112);
  haze.addColorStop(0,"#fff5dc88"); haze.addColorStop(1,color+"00");
  c.fillStyle=haze; c.fillRect(0,0,260,145);
  c.fillStyle="#ffefd59c";
  c.beginPath(); c.arc(174,56,22,0,tau); c.fill();
  c.fillStyle="#0b1f3030";
  for(let i=1;i<23;i++)c.fillRect(i*73%280-32,11+i*31%51,18+i*7%81,.7+i%3);
  for(let row=0;row<3;row++){
    c.fillStyle=["#19314655","#162637a8","#11202c"][row];
    c.beginPath(); c.moveTo(0,163);
    for(let x=0;x<=264;x+=6){
      c.lineTo(x,70+row*18+Math.sin(x/22+row*4)*11+Math.sin(x/7+row)*3+Math.cos(x*5)*2);
    }
    c.lineTo(264,163); c.fill();
  }
  if(army.id==="kestrel"){
    c.fillStyle="#bfe9fa60";
    for(let i=0;i<39;i++){
      c.beginPath(); c.ellipse(i*61%295-10,99+i*53%43,10+i%7*4,4+i%7,0,0,tau); c.fill();
    }
    c.strokeStyle="#d8faff70";
    for(const y of [10,15]){
      c.beginPath(); c.moveTo(0,56+y); c.lineTo(140,y); c.stroke();
    }
  } else if(army.id==="ember"){
    for(let i=0;i<20;i++){
      const x=i*47%260, y=43+i*41%50;
      c.fillStyle="#301b22bb"; c.fillRect(x,y,12,106-y);
      c.fillRect(x+2,y-8,1,10);
      c.fillStyle="#fd9f56"; c.fillRect(x+4,y+7,2,3);
    }
    c.fillStyle="#ffaf67";
    for(let i=1;i<34;i++) c.fillRect(i*37%260,26+i*11%85,1.3,2);
  } else if(army.id==="ironclad"){
    for(let i=0;i<3;i++){
      c.fillStyle=["#e2a44d96","#875636c0","#342524"][i];
      c.beginPath(); c.moveTo(0,162);
      for(let x=0;x<=264;x+=4)c.lineTo(x,78+i*17-10*Math.cos(x/49+i*3));
      c.lineTo(264,162); c.fill();
    }
  } else {
    c.fillStyle="#25263d"; c.fillRect(0,72,260,40);
    for(let x=0;x<260;x+=13)c.fillRect(x,66,8,9);
    for(const x of [18,100,217]){
      c.fillStyle="#24253b"; c.fillRect(x,47,22,55); c.fillRect(x-3,42,28,10);
      c.fillRect(x+10,18,1.6,25);
      c.fillStyle="#c4a9ff"; c.fillRect(x+12,19,16,10);
      for(let y=55;y<=82;y+=8)c.fillRect(x+4,y,2,3);
    }
  }
  const fade=c.createLinearGradient(0,72,0,162);
  fade.addColorStop(0,"#03151e00"); fade.addColorStop(1,"#06151e");
  c.fillStyle=fade; c.fillRect(0,72,260,90);
  c.strokeStyle=color+"2e"; c.lineWidth=.6;
  for(let i=-8;i<=8;i++){
    c.beginPath(); c.moveTo(130+i*16,109); c.lineTo(130+i*38,162); c.stroke();
  }
  c.fillStyle=color+"33";
  for(const y of [111,119,131,148])c.fillRect(0,y,260,.5);
}

function place(c:Pen, sheet:UnitSheet, [,x,y,width,direction]:Piece){
  const {j,tex}=sheet, frame=j.f[direction];
  const k=width/frame.w, h=k*frame.h;
  c.save();
  c.translate(x,y);
  c.fillStyle="#030a12aa";
  c.beginPath(); c.ellipse(0,j.flyer?143-y:h*.39,width*.45,width*.065,0,0,tau); c.fill();
  c.shadowColor="#010d17a8"; c.shadowBlur=11; c.shadowOffsetY=7;
  c.drawImage(tex[direction].source.resource as CanvasImageSource,
    frame.x,frame.y,frame.w,frame.h,-width/2,-h/2,width,h);
  c.shadowColor="transparent";
  const rotor=j.meta?.rotor;
  if(rotor){
    const [fx,fy,fz,r]=rotor;
    const hub=projModel(fx,fy,fz,tau*direction/j.dirs,j.res);
    c.translate((j.ax*j.w+hub.x-frame.tx)*k-width/2,(j.ay*j.h+hub.y-frame.ty)*k-h/2);
    c.scale(k*j.res,k*j.res*.5);
    c.fillStyle="#26384430"; c.strokeStyle="#d4f4fc73"; c.lineWidth=.2;
    c.beginPath(); c.arc(0,0,r,0,tau); c.fill(); c.stroke();
    c.rotate(-.38);
    for(let i=0;i<4;i++){
      c.rotate(Math.PI/2);
      c.fillStyle="#0b1520d9"; c.fillRect(0,-.43,r,.86);
      c.fillStyle="#f7d076"; c.fillRect(r-1,-.43,1,.86);
    }
  }
  c.restore();
}

export async function illustrateArmy(canvas:HTMLCanvasElement, army:Army) {
  const c=canvas.getContext("2d");
  if (!c) return;
  c.setTransform(2,0,0,2,0,0);
  sky(c,army);
  const pieces=scenes[army.id];
  const models=await Promise.all(pieces.map(([type])=>loadSheet(type)));
  pieces.forEach((piece,i)=>place(c,models[i],piece));
}
