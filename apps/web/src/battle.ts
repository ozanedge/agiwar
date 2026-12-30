import {lowFlash} from "./lighting";
import type { Fx } from "./fx";
import type { StateMsg } from "../../../shared/types";
import {BRIDGES,RIVER} from "../../../shared/front";
import {elevationAt} from "../../../shared/terrain";
import {surface} from "./landscape";
import {Texture} from "pixi.js";

export function treadTexture(){
  const c=surface(32,32);
  for(const top of [1,24]){
    c.fillStyle="#100f0ca0";c.fillRect(0,top,32,7);
    for(let i=0;i<8;i++){
      c.fillStyle="#080c0e";c.fillRect(4*i,top,2,7);
      c.fillStyle="#ebcb8560";c.fillRect(4*i+2,top,1,7);
    }
  }
  return Texture.from(c.canvas);
}

export function riverFlash(fx:Fx,x:number,y:number,gx:number,gy:number,power:number) {
  if(lowFlash||Math.abs(gy-RIVER)>33)return;
  // A vertical reflection broken up by wavelets. Never paint across the road deck.
  const shore=Math.sign(gy-RIVER)*9+RIVER;
  const mx=gx+Math.max(0,Math.min(21,Math.abs(gy-RIVER)-10));
  if(BRIDGES.slice(0,2).some(l=>Math.abs(mx-l)<9))return;
  const offset=(gx-gy-mx+shore)*4.5;
  for(let i=0;i<9;i++)fx.part({tex:fx.T.glow,x:x-offset+Math.random()*10-5,y:y+(mx+shore-gx-gy)*2.25+i*2-7,
    s0:(3+Math.random()*12)*power,s1:2,squash:.15,tint:0xff9b35,a0:.42,life:195+Math.random()*260});
}

export function structuralDamage(fx:Fx){
  let last:StateMsg|undefined;
  return function damage(s:StateMsg,reset=false){
    const old=last;last=s;
    if(reset||!old||s.seed!==old.seed||s.tick<=old.tick||s.tick-old.tick>6)return;
    for(let i=0;i<s.outposts.length;i++){
      const a=s.outposts[i],prior=old.outposts[i];
      if(!prior)continue;
      const x=(a.x-a.y)*4.5, y=(a.x+a.y)*2.25-elevationAt(a.x,a.y,s.seed,s.gridW,s.gridH);
      if(a.ruinedUntil>s.tick&&prior.ruinedUntil<=old.tick){
        fx.explosion(x,y,2.15,{z:27,sparks:1.6});
        fx.burn(x,y,1.4,6400);
        for(let n=0;n<16;n++){
          const t=n*2.4;
          fx.part({tex:Texture.WHITE,layer:"smoke",x,y,z:35,vx:Math.cos(t)*64,vy:Math.sin(t)*32,
            vz:40+Math.random()*95,grav:215,bounce:true,life:2300,s0:1+n%4,s1:1,vr:n-8,tint:n%3?0x524e43:0xaa8151});
        }
      }else if(a.hp>0&&a.hp<a.maxHp*.5&&a.owner>=0&&Math.floor(s.tick/4)!==Math.floor(old.tick/4)){
        fx.smokePuff(x+8,y,1.15,{z:33,dark:true,vx:-13,vz:20,a:.52,life:2400});
      }
    }
    for(let i=0;i<2;i++)if(s.front.bridges[i]&&!old.front.bridges[i]){
      const x=(BRIDGES[i]-RIVER)*4.5,y=(BRIDGES[i]+RIVER)*2.25;
      fx.explosion(x,y,2.5,{scorch:false,dirt:false});
      fx.ring(x,y,96,0xa9fbff,1370,.7);
      riverFlash(fx,x,y,BRIDGES[i]+10,RIVER,1.6);
    }
    for(const a of s.bases)if(a.hp<=0&&old.bases.some(b=>a.owner===b.owner&&b.hp>0)){
      const x=(a.x-a.y)*4.5,y=(a.x+a.y)*2.25;
      fx.explosion(x,y,4.2,{z:64});
      fx.burn(x,y,2.5,14000);
    }
  };
}
