import {surface,roll} from "./landscape";

// Deck coordinates are grid cells, vertical offsets are world pixels.
// Paint once at 3x for a readable steel structure even in Director close-ups.
export function bridgeSurface(broken:boolean) {
  const c=surface(930,660),rand=roll(333);
  c.scale(3,3);c.translate(155,110);
  type Vertex=[number,number,number];
  const point=([x,y,h]:Vertex)=>[(x-y)*4.5,(x+y)*2.25-h] as const;
  function path(vertices:Vertex[],ink:string,w=0) {
    c.beginPath();
    c.moveTo(...point(vertices[0]));
    for(let i=1;i<vertices.length;i++)c.lineTo(...point(vertices[i]));
    if(w){c.strokeStyle=ink;c.lineWidth=w;c.stroke();}
    else{c.closePath();c.fillStyle=ink;c.fill();}
  }
  function girder(a:Vertex,b:Vertex,w:number){
    path([a,b],"#101922",w+.8);
    path([a,b],"#495356",w);
    path([[a[0],a[1],a[2]+w*.38],[b[0],b[1],b[2]+w*.38]],"#e2c495",.38);
  }
  function lamp(x:number,y:number) {
    const [px,py]=point([x,y,16]);
    path([[x,y,1],[x,y,16]],"#162026",1.35);
    const g=c.createRadialGradient(px,py,0,px,py,10);
    g.addColorStop(0,"#fffbaa");g.addColorStop(.23,"#ffa032a0");g.addColorStop(1,"#ff8e1100");
    c.fillStyle=g;c.fillRect(px-10,py-10,20,20);
    c.fillStyle="#fffde1";c.fillRect(px-1.35,py-1,2.7,1.8);
    for(let i=0;i<8;i++){
      c.fillStyle=i%2?"#ffc67260":"#f1943140";
      c.fillRect(px-rand()*3,py+16+i*1.2,2+rand()*3,.8);
    }
  }
  for(const y of [-10,0,10]){
    const [a,b]=point([1,y,-10]);
    for(let j=0;j<35;j++){
      c.beginPath();c.ellipse(a+rand()*40-12,b+rand()*10-3,rand()*7,.28,.35,0,Math.PI*2);
      c.fillStyle="#addcde91";c.fill();
    }
    path([[-6,y,-4],[6,y,-4],[6,y,-13],[-6,y,-13]],"#242d31");
    path([[6,y-1,-4],[6,y+1,-4],[6,y+1,-13],[6,y-1,-13]],"#786c5b");
    if(broken&&y===0)path([[-6,y-1,-4],[6,y-1,-4],[6,y+1,-4],[-6,y+1,-4]],"#676157");
  }
  for(const [lo,hi] of broken?[[-18,-9],[9,18]]:[[-18,18]]){
    path([[-7,lo,-6],[8,lo,-9],[9,hi,-10],[-6,hi,-6]],"#02111d90");
    path([[7,lo,1],[7,hi,1],[7,hi,-6],[7,lo,-6]],"#222d31");
    path([[-7,lo,1],[7,lo,1],[7,hi,1],[-7,hi,1]],"#42464a");
    for(let y=lo;y<hi;y+=.22){
      path([[-6.8,y,1],[6.8,y,1]],rand()<.6?"#b9c1ba21":"#171c2338",rand()*1.25);
    }
    for(const x of [-4,-2,2,4])path([[x,lo,1],[x,hi,1]],"#171b2666",2.2);
    for(let y=lo;y<hi-1;y+=3)path([[0,y,1],[0,y+1.5,1]],"#e9c189",.83);
    for(const y of [-10,0,10]){
      if(y<lo||y>hi)continue;
      path([[6.7,y-1.2,-4],[8,y-1.2,-5],[8,y+1.2,-5],[6.7,y+1.2,-4]],"#c0ad8d");
      path([[8,y-1.2,-5],[8,y+1.2,-5],[8,y+1.2,-16],[8,y-1.2,-16]],"#655e51");
      path([[6.7,y+1.2,-4],[8,y+1.2,-5],[8,y+1.2,-16],[6.7,y+1.2,-16]],"#272d30");
    }
    for(const side of [-1,1]){
      const x=side*6.7;
      path([[x*.84,lo,1],[x*.84,hi,1]],"#efdfb9",.74);
      girder([x,lo,2],[x,hi,2],2.4);
      girder([x,lo,6],[x,hi,6],.9);
      for(let y=lo;y<hi;y+=1.5)path([[x,y,2],[x,y,6]],"#223540",.65);
      const height=(y:number)=>Math.min(17,4+(18-Math.abs(y))*2);
      for(let y=lo;y<hi;y+=3){
        const h=height(y),k=height(y+3);
        girder([x,y,h],[x,y+3,k],2.1);
        girder([x,y,h],[x,y,2],1.2);
        girder([x,y,2],[x,y+1.5,(h+k)/2],1.1);
        girder([x,y+1.5,(h+k)/2],[x,y+3,2],1.1);
      }
      for(let y=lo;y<=hi;y+=9)lamp(x,y);
      if(broken){
        const y=lo===9?lo:hi;
        for(let n=0;n<6;n++)girder([x,y,rand()*12],[x+rand()*2,y-Math.sign(y)*rand()*5,-rand()*8],1.4);
      }
    }
  }
  return c.canvas;
}
