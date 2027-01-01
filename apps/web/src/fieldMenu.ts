import type {Point} from "../../../shared/front";
import type {Aim} from "../../../shared/fireSupport";
import {type Choice,type Icon,type Target} from "./fieldOrders";
import "./fieldMenu.css";

const paths:Record<Icon,string>={
  cluster:"M3 11 6 4l3 7-3-1zM15 11l3-7 3 7-3-1zM8.5 19l3.5-9 3.5 9-3.5-1zM6 13v3m12-3v3m-6 4v2",
  siege:"M7 12 16 3l5-1-1 5-9 9zM8 11H4l-2 3 5 1 2 2 1 5 3-2v-6M3 21l3-3M14 5l5 5",
  flag:"M5 21V4m0 1q4-3 8 0t7 0v10q-4 3-7 0t-8 0",
  supply:"M5 21V4m0 1q4-3 8 0t7 0v6q-3 3-7 0t-8 0m10 4v7m-3.5-3.5h7",
  tower:"M4 20h16M7 20l2-9h6l2 9M6 11V6h12v5zM12 6V2m0 15v3",
  shield:"M12 3l8 3v5q0 6-8 10-8-4-8-10V6zM8 11l3 3 5-5",
  attack:"M5 18 18 5M8 5h10v10M4 10l2 2m6 6 2 2",
  plane:"M12 2q2 0 2 7l7 5v2l-7-2v4l2 2v1l-4-1-4 1v-1l2-2v-4l-7 2v-2l7-5q0-7 2-7z",
  blast:"M5 20h14M9 16l-6-6 6 1-1-8 5 6 6-5-2 8 5 1-6 3",
  map:"m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15",
  inspect:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6M7 10h6m-3-3v6",
  resume:"M4 11a8 8 0 1 1 2 7M4 4v7h7",
  center:"M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"
};

type Options={
  pick:(local:Point)=>Target|null;
  describe:(target:Target)=>{title:string;status:string;tone:string;rows:Choice[]}|null;
  run:(choice:Choice)=>void;
  stopPan:()=>void;
  aim:(target?:Aim)=>void;
};

export function menuPosition(p:Point,w:number,h:number,mw:number,mh:number){
  const place=(pos:number,size:number,limit:number)=>{
    const side=pos+size+20<=limit?pos+12:pos-size-12;
    return Math.max(8,Math.min(side,limit-size-8));
  };
  return {x:place(p.x,mw,w),y:place(p.y,mh,h)};
}

export function fieldMenu(stage:HTMLElement,canvas:HTMLCanvasElement,options:Options){
  const menu=document.createElement("div"),mark=document.createElement("div");
  menu.id="field-menu";menu.hidden=true;
  menu.setAttribute("role","menu");
  mark.id="field-mark";mark.hidden=true;mark.setAttribute("aria-hidden","true");
  const title=document.createElement("strong"),status=document.createElement("small");
  const head=document.createElement("div");
  head.append(title,status);menu.append(head);
  stage.append(mark,menu);
  canvas.tabIndex=0;
  canvas.setAttribute?.("aria-label","Battlefield. Right-click or hold for orders, or press Shift and F10.");
  canvas.setAttribute?.("aria-haspopup","menu");
  let opened:{target:Target;local:Point}|null=null;
  let hold:number|undefined,origin:Point|undefined,suppressTap=false;
  const buttons:HTMLButtonElement[]=[];
  let lastLayout="",preview=-1;
  function aimAt(i:number,rows=opened ? options.describe(opened.target)?.rows : undefined){
    preview=i;
    const action=rows?.[i]?.action;
    options.aim(action?.type==="fireSupport"?action:undefined);
  }
  menu.onpointerleave=()=>aimAt(-1);
  function close(focus=false){
    if(!opened)return;
    opened=null;menu.hidden=mark.hidden=true;lastLayout="";aimAt(-1);
    if(focus)canvas.focus?.({preventScroll:true});
  }
  function activate(i:number){
    // Fetch the current cost, cooldown and target again before dispatch.
    if(!opened)return;
    const row=options.describe(opened.target)?.rows[i];
    if(!row||row.blocked||row.label!==buttons[i].dataset.label){refresh();return;}
    close(true);
    options.run(row);
  }
  function refresh(){
    if(!opened)return;
    const model=options.describe(opened.target);
    if(!model){close();return;}
    // Movement changes a command's coordinates but not its button. Keep
    // focus stable and avoid forcing layout for every simulation snapshot.
    const layout=JSON.stringify([model.title,model.status,model.tone,
      model.rows.map(r=>[r.label,r.detail,r.blocked,r.hint])]);
    if(preview>=0)aimAt(preview,model.rows);
    if(layout===lastLayout)return;
    lastLayout=layout;
    title.textContent=model.title;
    status.textContent=model.status;
    menu.dataset.tone=mark.dataset.tone=model.tone;
    menu.setAttribute("aria-label",model.title+" · "+model.status);
    while(buttons.length>model.rows.length)buttons.pop()!.remove();
    model.rows.forEach((row,i)=>{
      let b=buttons[i];
      if(!b){
        b=document.createElement("button");
        b.type="button";b.tabIndex=-1;b.setAttribute("role","menuitem");
        b.onclick=()=>activate(i);
        b.onpointerenter=b.onfocus=()=>aimAt(i);
        b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span></span><small></small>';
        buttons.push(b);menu.append(b);
      }
      b.dataset.label=row.label;
      b.dataset.icon=row.icon;
      b.querySelector("path")!.setAttribute("d",paths[row.icon]);
      b.querySelector("span")!.textContent=row.label;
      b.querySelector("small")!.textContent=row.detail??"";
      let note=b.querySelector("em");
      if(row.blocked||row.hint){
        if(!note){note=document.createElement("em");b.append(note);}
        note.textContent=row.blocked??row.hint!;
      }else note?.remove();
      b.disabled=!!row.blocked;
    });
    const pos=menuPosition(opened.local,stage.clientWidth,stage.clientHeight,menu.offsetWidth,menu.offsetHeight);
    menu.style.left=pos.x+"px";menu.style.top=pos.y+"px";
  }
  function open(local:Point){
    close();
    const target=options.pick(local);
    if(!target)return;
    options.stopPan();
    stage.classList.add("orders-used");
    opened={target,local};
    menu.hidden=mark.hidden=false;menu.scrollTop=0;
    mark.style.left=local.x+"px";mark.style.top=local.y+"px";
    refresh();
    if(opened)buttons.find(b=>!b.disabled)?.focus({preventScroll:true});
  }
  const localPoint=(e:MouseEvent)=>{
    const rect=canvas.getBoundingClientRect();
    return {x:e.clientX-rect.left,y:e.clientY-rect.top};
  };
  function cancelHold(){
    clearTimeout(hold);hold=undefined;origin=undefined;
  }
  canvas.addEventListener("contextmenu",e=>{
    e.preventDefault();cancelHold();
    if(suppressTap&&opened)return;
    suppressTap=true;
    open(localPoint(e));
  });
  // Only touch needs the timer. Moving a finger still pans the battlefield.
  canvas.addEventListener("pointerdown",e=>{
    cancelHold();suppressTap=false;
    if(e.pointerType!=="touch"||!e.isPrimary)return;
    const start=origin=localPoint(e);
    hold=window.setTimeout(()=>{suppressTap=true;open(start);},550);
  });
  window.addEventListener("pointermove",e=>{
    if(!origin)return;
    const here=localPoint(e);
    if(Math.hypot(here.x-origin.x,here.y-origin.y)>7)cancelHold();
  });
  window.addEventListener("pointerup",cancelHold);
  window.addEventListener("pointercancel",cancelHold);
  window.addEventListener("pointerdown",e=>{
    if(opened&&!menu.contains(e.target as Node))close();
  },true);
  window.addEventListener("blur",()=>{cancelHold();close();});
  window.addEventListener("resize",()=>close());
  canvas.addEventListener("wheel",()=>close(),{passive:true});
  menu.addEventListener("contextmenu",e=>e.preventDefault());
  menu.addEventListener("wheel",e=>e.stopPropagation(),{passive:true});
  window.addEventListener("keydown",e=>{
    if(e.target===canvas&&(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10"))){
      e.preventDefault();e.stopImmediatePropagation();
      open({x:stage.clientWidth/2,y:stage.clientHeight/2});
      return;
    }
    if(!opened)return;
    if(e.key==="Tab"){close(true);return;}
    if(!["Escape","ArrowUp","ArrowDown","Home","End","Enter"," "].includes(e.key)){
      if(!e.shiftKey&&!e.altKey&&!e.ctrlKey&&!e.metaKey)close();
      return;
    }
    e.preventDefault();e.stopImmediatePropagation();
    if(e.key==="Escape"){close(true);return;}
    const active=buttons.filter(b=>!b.disabled);
    const i=active.indexOf(document.activeElement as HTMLButtonElement);
    if(e.key==="Enter"||e.key===" "){if(!e.repeat)active[i]?.click();return;}
    const n=active.length;
    active[e.key==="Home"?0:e.key==="End"?n-1:(i+(e.key==="ArrowUp"?n-1:1))%n]?.focus();
  },true);
  return {close,refresh,suppressTap:()=>suppressTap};
}
