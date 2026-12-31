import type { UnitSheet } from "./unitSheets";

const TAU = 2 * Math.PI;
type Pen = CanvasRenderingContext2D;
type Colors = [string, string];

// Project an art-space model point (forward x, lateral z, up y) at grid heading θ into holder-local px
// (true 2:1 dimetric, the camera the sheets were baked with).
export function projModel(x: number, y: number, z: number, th: number, sc: number): { x: number; y: number } {
  const X = x * Math.cos(th) - z * Math.sin(th), Z = x * Math.sin(th) + z * Math.cos(th);
  return { x: ((X - Z) / Math.SQRT2) * sc, y: (0.35355 * (X + Z) - 0.86603 * y) * sc };
}

// Lock the entire turn to one scale and pivot, including the separate rotor disc.
// Fitting each trimmed sprite individually would make the model pulse as it turns.
export function modelBounds(j: UnitSheet["j"]) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const f of j.f) {
    left = Math.min(left, f.tx); right = Math.max(right, f.tx + f.w);
    top = Math.min(top, f.ty); bottom = Math.max(bottom, f.ty + f.h);
  }
  const rotor = j.meta?.rotor;
  if (rotor) {
    const [x, y, z, radius] = rotor;
    const r = (radius + Math.hypot(x,z)) * j.res;
    left = Math.min(left, j.ax * j.w - r);
    right = Math.max(right, j.ax * j.w + r);
    top = Math.min(top, j.ay * j.h - y * j.res * .86603 - r / 2);
  }
  const scale = Math.min(254 / (right - left), (j.flyer ? 136 : 149) / (bottom - top));
  return { scale, x: 160 - (left + right) * scale / 2, y: (j.flyer ? 86 : 104) - (top + bottom) * scale / 2 };
}

function glow(c: Pen, x: number, y: number, w: number, h: number, color: string) {
  c.save();
  c.translate(x,y); c.scale(w,h);
  const light = c.createRadialGradient(0,0,0,0,0,1);
  light.addColorStop(0,color); light.addColorStop(1,"transparent");
  c.fillStyle = light; c.fillRect(-1,-1,2,2);
  c.restore();
}

// Draw the static part of the projection once per recipe.
export function drawPlatform(c: Pen, colors: Colors) {
  c.setTransform(c.canvas.width / 320,0,0,c.canvas.height / 200,0,0);
  c.fillStyle = "#04101a"; c.fillRect(0,0,320,200);
  glow(c,160,101,174,130,"#296070");
  colors.forEach((color,i) => glow(c,90+i*140,87,138,119,color+"66"));
  c.strokeStyle = "#74edff12"; c.lineWidth = .8;
  c.beginPath();
  for(let i=-15; i<=15; i++){
    c.moveTo(160+i*12,107); c.lineTo(160+i*32,202);
  }
  for(const y of [109,114,121,131,145,165,193]){ c.moveTo(0,y); c.lineTo(320,y); }
  c.stroke();

  // Instrument marks behind the model and the two halves of the pedestal.
  c.save(); c.translate(160,102); c.rotate(Math.PI/2);
  for (let i=0; i<=72; i++) {
    c.rotate(TAU/144);
    const major = i%6===0;
    c.fillStyle = major ? "#abe6ee88" : "#abe6ee3d";
    c.fillRect(-.55, 91, 1.1, major ? 5 : 2);
  }
  c.restore();
  const rim = c.createLinearGradient(34,0,286,0);
  rim.addColorStop(0,colors[0]); rim.addColorStop(.5,"#8ce8e6"); rim.addColorStop(1,colors[1]);
  for (const [y,r,h,fill,stroke] of [[161,127,31,"#02070d",.35],[157,125,31,"#06121b",.85],[152,123,31,"#0a2029",.55],[152,108,26,"#0c2631",.32],[152,92,22,"#071722",.52]] as const) {
    c.beginPath(); c.ellipse(160,y,r,h,0,0,TAU);
    c.fillStyle=fill; c.fill();
    c.globalAlpha=stroke; c.strokeStyle=rim; c.lineWidth=1.5; c.stroke(); c.globalAlpha=1;
  }
  for(let i=0;i<60;i++){
    const a = i * TAU/60, r = i%5===0 ? 108 : 114;
    c.strokeStyle = rim; c.lineWidth = i%5===0 ? 2.2 : .8;
    c.beginPath(); c.moveTo(160+r*Math.cos(a),152+r*.25*Math.sin(a));
    c.lineTo(160+120*Math.cos(a),152+30*Math.sin(a)); c.stroke();
  }
  for (const [i,color] of colors.entries()) {
    const x = i ? 278 : 42;
    glow(c,x,153,49,17,color+"65");
    glow(c,x,118,10,57,color+"4a");
    c.fillStyle=color; c.fillRect(x-5,151,10,3);
  }
  glow(c,160,150,109,23,"#01060bea");
}

// Keep small squads at their native level of detail and show the full batch.
export function formation(count: number): [number,number,number][] {
  switch (count) {
    case 2: return [[212,59,.61],[108,106,.71]];
    case 3: return [[91,86,.47],[229,86,.47],[160,124,.6]];
    case 5: return [[63,58,.32],[257,58,.32],[104,90,.35],[216,90,.35],[160,119,.41]];
    case 7: return [[111,58,.29],[209,58,.29],[63,98,.31],[160,98,.31],[257,98,.31],[112,137,.36],[208,137,.36]];
    default: return [[160,100,1]];
  }
}

export function drawProjection(c: Pen, base: HTMLCanvasElement, sheet: UnitSheet,
    fit: ReturnType<typeof modelBounds>, colors: Colors, turns: number, seconds: number, count: number) {
  const {j} = sheet;
  const dir = ((Math.round(turns*j.dirs) % j.dirs) + j.dirs) % j.dirs;
  c.setTransform(c.canvas.width / 320,0,0,c.canvas.height / 200,0,0);
  c.drawImage(base,0,0,320,200);
  for (let i=0; i<26; i++) {
    const p = (i*.618 + seconds*(.13 + i%4*.025))%1;
    const x = 34 + (i*113)%252 + 4*Math.sin(p*5+i);
    c.fillStyle = colors[Number(x>160)];
    c.globalAlpha = Math.sin(Math.PI*p)*.65;
    c.fillRect(x,151-p*128,1.45,i%4===0 ? 5 : 1.8);
  }
  c.globalAlpha=1;
  for (let i=0;i<2;i++) {
    const a = seconds*.56 + i*Math.PI;
    c.strokeStyle=colors[i]; c.lineWidth=2;
    c.beginPath(); c.ellipse(160,152,131,35,0,a,a+.78); c.stroke();
  }

  for (const [x,y,size] of formation(count)) {
    c.save();
    c.translate(x,y); c.scale(size,size); c.translate(-160,-100);
    drawModel(c,sheet,fit,dir,seconds);
    c.restore();
  }
}

function drawModel(c:Pen, {j,tex}:UnitSheet, fit:ReturnType<typeof modelBounds>, dir:number, seconds:number) {
  const walk = j.meta?.walk;
  const pose = walk && seconds > 0 ? walk[0] + Math.floor(seconds*6)%walk[1] : 0;
  const index = pose*j.dirs + dir;
  const f = j.f[index];
  const lift = j.flyer ? Math.sin(seconds*2.1)*3 : 0;
  c.save();
  c.translate(fit.x,fit.y+lift); c.scale(fit.scale,fit.scale);
  c.imageSmoothingQuality = "high";
  c.shadowColor = "#000a"; c.shadowBlur = 10; c.shadowOffsetY = 7;
  c.drawImage(tex[index].source.resource as CanvasImageSource, f.x,f.y,f.w,f.h, f.tx,f.ty,f.w,f.h);
  c.shadowColor = "transparent";
  const rotor = j.meta?.rotor;
  if (rotor) {
    const [x,y,z,r] = rotor;
    const hub = projModel(x,y,z,dir*TAU/j.dirs,j.res);
    c.translate(j.ax*j.w+hub.x,j.ay*j.h+hub.y); c.scale(1,.5);
    c.beginPath(); c.arc(0,0,r*j.res,0,TAU);
    c.fillStyle="#08192440"; c.fill(); c.strokeStyle="#ade0e750"; c.stroke();
    c.rotate(seconds*5.2+.36);
    for(let i=0;i<4;i++){
      c.rotate(Math.PI/2);
      c.fillStyle="#12222be0"; c.fillRect(0,-2,r*j.res,4);
      c.fillStyle="#a1cfd6ba"; c.fillRect(0,-2,r*j.res,1);
      c.fillStyle="#f8c476"; c.fillRect(r*j.res-5,-2,4,3);
    }
  }
  c.restore();
}
