import type { Graphics } from "pixi.js";

export function drawRadar(g: Graphics, cx: number, beaconY: number, accent: number, pulse: number) {
  const cy = beaconY - 2, radius = 10, start = 0.12;
  // Pixi connects the current point to the arc. Start on the dish to avoid a stroke from (0, 0).
  g.moveTo(cx + radius * Math.cos(start), cy + radius * Math.sin(start))
    .arc(cx, cy, radius, start, Math.PI - 0.32)
    .stroke({ color: accent, width: 3 });
  g.circle(cx, beaconY - 7, 14 + 6 * pulse).stroke({ color: accent, alpha: 0.42, width: 1 });
}
