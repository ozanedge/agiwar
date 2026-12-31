import {projModel} from "./unitProjection";
import type {UnitSheet} from "./unitSheets";

// Each emplacement has a fixed foundation and an independently aimed weapon.
// Bake the 32 headings into a single texture on first use. The inspector and
// battlefield then draw the same frames and share the gun's muzzle coordinates.
const muzzles = {
  arcTower: [0,27,0],
  railTower: [23,16,0],
  flakTower: [17,21,3],
  siegeTower: [25,17,0],
} satisfies Record<string,Point>;
type Tower=keyof typeof muzzles;
export const isForgeTower=(type:string):type is Tower=>Object.hasOwn(muzzles,type);
type Point=[number,number,number];
const tau=2*Math.PI, res=5, size=280, cx=140, cy=187;
const steel="#54647a", slate="#29364b", black="#121d30", silver="#94acbd", copper="#c88850";

export function towerSheet(type:Tower) {
  const canvas=document.createElement("canvas");
  canvas.width=size*8;canvas.height=size*4;
  const c=canvas.getContext("2d")!;
  const j:UnitSheet["j"]={type,res,dirs:32,frames:1,w:size,h:size,ax:cx/size,ay:cy/size,
    flyer:false,pages:[],f:[],meta:{muzzle:muzzles[type]}};
  for(let d=0;d<j.dirs;d++){
    const x=d%8*size,y=Math.floor(d/8)*size;
    c.save();c.translate(x+cx,y+cy);
    const bounds=paintTower(c,type,tau*d/j.dirs);
    c.restore();
    const {tx,ty,w,h}=bounds;
    j.f.push({x:x+tx,y:y+ty,tx,ty,w,h,page:0});
  }
  return {canvas,j};
}

function paintTower(c:CanvasRenderingContext2D,type:Tower,heading:number) {
  const accent={flakTower:"#7fcfe5",arcTower:"#ac96ff",railTower:"#6edcc4",siegeTower:"#f3ae63"}[type];
  let yaw=0, left=0,right=0,top=0,bottom=0;
  const at=(p:Point)=>projModel(...p,yaw,res);
  function face(vertices:Point[],color:string,shade=0){
    c.beginPath();
    for(const v of vertices) {
      const {x,y}=at(v);
      c.lineTo(x,y);
      left=Math.min(left,x);top=Math.min(top,y);
      right=Math.max(right,x);bottom=Math.max(bottom,y);
    }
    c.closePath();c.fillStyle=color;c.fill();
    if(shade){c.fillStyle="rgba(3,9,23,"+shade+")";c.fill();}
    c.lineWidth=.65;c.strokeStyle="#0c172b91";c.stroke();
  }
  function ring(y:number, r:number, n:number):Point[]{
    return Array.from({length:n},(_,i)=>{
      const a=(i+.5)*tau/n;
      return [r*Math.cos(a),y,r*Math.sin(a)];
    });
  }
  function drum(y:number, height:number, r:number, end:number, color:string, n=12, panels=false) {
    const lo=ring(y,r,n),hi=ring(y+height,end,n);
    for(let i=0;i<n;i++) {
      const k=(i+1)%n, a=(i+1)*tau/n+yaw-Math.PI/4;
      if(Math.cos(a)<-.001)continue;
      const shade=.33-.29*Math.sin(a);
      face([lo[i],lo[k],hi[k],hi[i]],color,shade);
      if(panels) {
        const point=(u:number,v:number):Point=>{
          const x=(i:number,l:0|2)=>lo[i][l]*(1-v)+hi[i][l]*v;
          return [x(i,0)*(1-u)+x(k,0)*u,y+v*height,x(i,2)*(1-u)+x(k,2)*u];
        };
        const strip=(a:number,b:number,fill:string)=>face([point(.2,a),point(.8,a),point(.8,b),point(.2,b)],fill);
        strip(.16,.79,slate);
        strip(.21,.6,black);
        strip(.66,.78,i%3===0?accent:silver);
      }
    }
    face(hi,color);
  }
  // Three stepped concrete and steel courses with recessed cooling vents.
  drum(0,1.7,16,16,black);
  drum(1.7,1.5,16,14.5,steel);
  drum(3.2,.6,14,14,accent);
  drum(3.8,4.4,14,12.2,silver,12,true);
  drum(8.2,.9,12.4,12.4,slate);
  drum(9.1,.6,12.4,11.7,steel);
  drum(9.7,1.1,10,10,black,20);
  yaw=heading;
  if(type==="arcTower"){
    drum(10.8,3,9,6,steel,8,true);
    drum(13.8,9,4,3,black);
    for(let i=0;i<4;i++){
      const y=14+i*2.15;
      drum(y,.64,4,4,accent);
      drum(y+.64,.94,6.1-i*.4,5.6-i*.4,copper);
    }
    drum(22.7,1.2,5.6,6.5,steel);
    drum(23.9,1,6.1,6.1,accent);
    drum(24.9,1.2,6.5,4,silver);
    drum(26.1,1.9,3.4,.8,accent,8);
  } else {
    const flak=type==="flakTower", rail=type==="railTower";
    const [length,endY]=muzzles[type];
    const front=Math.cos(yaw-Math.PI/4)>=0;
    function barrel(z:number){
      // Octagonal, tapered gun tube elevated toward the firing point.
      function section(x:number,r:number):Point[]{
        const y=14+(endY-14)*x/length;
        return Array.from({length:8},(_,i)=>{
          const a=tau*(i+.5)/8;
          return [x,y+r*Math.cos(a),z+r*Math.sin(a)];
        });
      }
      function tube(x:number,x2:number,r:number,r2:number,color:string){
        const from=section(x,r),to=section(x2,r2);
        for(let i=0;i<8;i++){
          const k=(i+1)%8;
          const a=(i+1)*tau/8;
          if(Math.cos(a)*.5+Math.sin(a)*Math.cos(yaw+Math.PI/4)*.866<0)continue;
          face([from[i],from[k],to[k],to[i]],color,.36-.33*Math.cos(a));
        }
        if(front)face(to,color,.3);
      }
      const r=rail?1.05:flak?1.2:2;
      const pieces:[number,number,number,number,string][]=[
        [3,10,r*1.6,r*1.35,steel], [10,11,r*1.35,r*1.35,accent],
        [11,length-3,r,r,rail?accent:slate], [length-3,length-2.35,r*1.3,r*1.35,accent],
        [length-2.35,length,r*1.35,r*1.28,steel]
      ];
      for(const piece of front?pieces:pieces.reverse())tube(...piece);
      if(front)face(section(length,r*.83),rail?accent:black);
    }
    const barrels=()=>{
      if(flak||rail){
        const z=(flak?3:2.2)*Math.sign(Math.cos(yaw+Math.PI/4)||1);
        barrel(-z);barrel(z);
      }else barrel(0);
    };
    if(!front)barrels();
    drum(10.8,1,9,9,accent,8);
    drum(11.8,5,9.5,8,rail?slate:steel,8,true);
    drum(16.8,1,8.05,7,silver,8);
    drum(17.8,.6,5,5,black,8);
    drum(18.4,.8,4,3.8,accent,8);
    drum(19.2,.5,3.7,3,slate,8);
    if(front)barrels();
  }
  const tx=cx+Math.floor(left)-2,ty=cy+Math.floor(top)-2;
  return {tx,ty,w:cx+Math.ceil(right)+2-tx,h:cy+Math.ceil(bottom)+2-ty};
}
