import {Container,Graphics,GraphicsPath,Sprite,Text,Texture,TilingSprite} from "pixi.js";
import {ARMIES,armyFor} from "../../../shared/doctrine";
import {insignia} from "./armyArt";
import type {StateMsg} from "../../../shared/types";
import {BRIDGES,RIVER,facilities} from "../../../shared/front";
import {bridgeSurface} from "./crossing";
import {paintSprite,surface} from "./landscape";

// A mirrored strip of real water detail drifts underneath the pier and vehicle layers.
// The alpha ramps hide both banks so passable shallows retain their bed color.
function current(photo:HTMLImageElement){
  const c=surface(512,128);
  c.drawImage(photo,637,651,600,500,0,0,256,128);
  c.save();c.translate(512,0);c.scale(-1,1);
  c.drawImage(photo,637,651,600,500,0,0,256,128);
  c.restore();
  const mask=c.createLinearGradient(0,0,0,128);
  mask.addColorStop(0,"transparent");mask.addColorStop(.19,"white");
  mask.addColorStop(.8,"white");mask.addColorStop(1,"transparent");
  c.globalCompositeOperation="destination-in";c.fillStyle=mask;c.fillRect(0,0,512,128);
  const water=new TilingSprite({texture:Texture.from(c.canvas),width:1,height:84});
  water.anchor.set(.5);water.tileScale.set(.85,84/128);water.alpha=.49;
  water.rotation=Math.atan2(2.25,4.5);
  return water;
}
export function riverDecks(photo:HTMLImageElement|null){
  const textures=[false,true].map(down=>Texture.from(bridgeSurface(down)));
  const root=new Container();
  const water=photo?current(photo):null;
  if(water)root.addChild(water);
  const decks=BRIDGES.slice(0,2).map(x=>{
    const sprite=new Sprite(textures[0]);
    sprite.anchor.set(.5);sprite.scale.set(1/3);
    sprite.position.set((x-RIVER)*4.5,(x+RIVER)*2.25);
    root.addChild(sprite);
    return sprite;
  });
  return {root,advance:(dt:number)=>{
    if(water)water.tilePosition.x=(water.tilePosition.x+Math.min(65,dt)*.016)%(512*.85);
  },update:(state:StateMsg)=>{
    if(water){
      water.width=state.gridW*Math.hypot(4.5,2.25);
      water.position.set((state.gridW*.5-RIVER)*4.5,(state.gridW*.5+RIVER)*2.25);
    }
    decks.forEach((deck,i)=>{deck.texture=textures[state.front.bridges[i]?1:0];});
  }};
}

type Structure=StateMsg["outposts"][number]|StateMsg["bases"][number];
export function monuments(sheet:HTMLImageElement|null) {
  if(!sheet)return null;
  const emblems=new Map(ARMIES.map(a=>[a.id,new GraphicsPath(insignia[a.id],true)]));
  const frames=[0,1,2,3,4].map(id=>{
    const c=surface(320,320);
    paintSprite(c,sheet,id,160,320*.88,320);
    return Texture.from(c.canvas);
  });
  return function landmark(a:Structure,s:StateMsg,x:number,y:number,zoom:number){
    const post="facility" in a?a:null;
    const root=new Container(),g=new Graphics();
    root.position.set(x,y);
    root.zIndex=a.x+a.y;
    const neutral=a.owner<0,ally=a.owner===s.you;
    const color=neutral?0xffd76b:ally?0x36ffd8:0xff514b;
    const size=post?84:190;
    const pulse=.5+.5*Math.sin(s.tick*.55);
    const damage=1-a.hp/a.maxHp;
    const ruinAge=post&&post.ruinedUntil>s.tick?120-post.ruinedUntil+s.tick:-1;
    const collapse=!post&&a.hp<=0?1:ruinAge>=0?Math.min(1,Math.max(0,ruinAge/8)):0;
    const frac=collapse*collapse;
    const phase=s.tick*Math.PI/900;
    const direction=Math.cos(phase)*.29;
    g.ellipse(size*direction,size*.06,size*(.57+Math.abs(direction)*.5),size*.215).fill({color:0x000505,alpha:.36});
    g.ellipse(0,0,size*.5,size*.22).fill({color:0x000515,alpha:.49});
    g.ellipse(0,0,size*.61,size*.305).stroke({color,width:post?1.4:2,alpha:.4+.22*pulse});
    g.ellipse(0,0,size*.56,size*.28).fill({color,alpha:.08});
    root.addChild(g);
    const building=new Sprite(frames[post?facilities.indexOf(post.facility):4]);
    building.anchor.set(.5,.78);
    building.width=size;building.height=size*(1-frac*.8);
    building.tint=frac>.65?0x39312e:!ally&&!neutral?0xffbeb4:damage>.6?0xc4afa0:0xffffff;
    building.rotation=frac*.12;
    root.addChild(building);
    const face=new Graphics();
    const mast=-size*(.74-.62*frac);
    if(ruinAge<0){
      face.circle(0,mast,5+pulse*3).fill({color,alpha:.25});
      face.circle(0,mast,1.85).fill(color);
      const w=post?21:48;
      face.roundRect(-w,mast-10,w*2,4,1).fill(0x08111a);
      face.rect(-w+1,mast-9,(w*2-2)*Math.max(0,1-damage),2).fill(color);
      if(post?.capProgress){
        const start=-Math.PI/2,mid=mast-22;
        face.circle(0,mid,8).stroke({color:0x030809,width:4});
        face.moveTo(0,mid-8).arc(0,mid,8,start,start+Math.PI*2*post.capProgress)
          .stroke({color:post.capOwner===s.you?0x42ffdc:0xff524f,width:3});
      }
    }else{
      for(let i=0;i<14;i++)face.rect(38*Math.cos(i*23),Math.sin(i*11)*15,8,4).fill(i%2?0x453c34:0x292b2c);
    }
    const army=post ? undefined : armyFor(s.armies?.[a.owner]);
    if(army && !collapse){
      // A pennant on the right tower carries the same insignia as the army card.
      const flag=new Graphics();
      flag.rect(-2,-3,2,54).fill(0x93a4aa);
      flag.poly([0,0,38,0,38,28,19,35,0,28]).fill(0x07141d).stroke({color:army.color,width:1.5});
      flag.rect(0,0,38,3).fill(army.color);
      flag.context.translate(3,6).path(emblems.get(army.id)!).fill(army.color);
      flag.position.set(43,-126);
      root.addChild(flag);
    }
    root.addChild(face);
    const label=post?post.bonus.label+(ruinAge>=0?" · "+Math.ceil((post.ruinedUntil-s.tick)/10)+"s":
      post.capProgress?" · "+Math.floor(post.capProgress*100)+"%":neutral||post.linked?"":" · CUT"):ally?"YOUR HQ":"ENEMY HQ";
    const name=new Text({text:army ? label+" · "+army.name.toUpperCase() : label,style:{fontSize:13,fontWeight:"600",fontFamily:"system-ui",fill:color,stroke:{color:0x081012,width:3}}});
    name.anchor.set(.5,1);name.y=mast-(post?.capProgress?33:11);
    name.scale.set(Math.min(1.72,Math.max(.55,1/zoom)));
    root.addChild(name);
    return root;
  };
}
