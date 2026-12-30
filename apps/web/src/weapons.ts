import {UNIT_STATS} from "../../../shared/units";
// ---- WEAPONS: every unit fires a realistic weapon CLASS; the class drives the projectile look, timing,
// muzzle flash and impact. Particles/beams live in fx.ts (sprite particle engine, additive light).
export type WClass = "mg" | "hmg" | "gatling" | "autocannon" | "cannon" | "heavy" | "artillery" | "rocket" | "mlrs" | "missile" | "flame" | "laser" | "obelisk" | "tesla" | "rail";
export interface Weapon {
  speed: number; arc: number; burst: number; gap: number; spread: number; // timing: ms-per-cell factor, lob height, rounds per server shot
  tracer: number; len: number; width: number;                              // projectile look
  flash: number; smoke: boolean; blast?: boolean;                          // muzzle
  boom: number;                                                            // explosive impact size (0 = bullets: sparks / dirt)
  beam?: number; beamW?: number;                                           // instant beam weapons: lifetime ms + width
}
export const WEAPONS: Record<WClass, Weapon> = {
  mg:         { speed: 0.5, arc: 0, burst: 3, gap: 55, spread: 5, tracer: 0xffb050, len: 9, width: 1.1, flash: 0.55, smoke: false, boom: 0 },
  hmg:        { speed: 0.55, arc: 0, burst: 3, gap: 75, spread: 6, tracer: 0xffa040, len: 12, width: 1.5, flash: 0.8, smoke: false, boom: 0 },
  gatling:    { speed: 0.45, arc: 0, burst: 7, gap: 26, spread: 7, tracer: 0xffc060, len: 11, width: 1.3, flash: 0.9, smoke: false, boom: 0 },
  autocannon: { speed: 0.6, arc: 1, burst: 2, gap: 120, spread: 4, tracer: 0xffd070, len: 12, width: 1.9, flash: 1.0, smoke: true, boom: 0.35 },
  cannon:     { speed: 0.75, arc: 2, burst: 1, gap: 0, spread: 0, tracer: 0xffe6a0, len: 16, width: 2.4, flash: 1.6, smoke: true, blast: true, boom: 0.95 },
  heavy:      { speed: 0.85, arc: 3, burst: 1, gap: 0, spread: 0, tracer: 0xffe6a0, len: 18, width: 3.0, flash: 2.1, smoke: true, blast: true, boom: 1.35 },
  artillery:  { speed: 2.0, arc: 70, burst: 1, gap: 0, spread: 0, tracer: 0xffd890, len: 6, width: 2.2, flash: 2.4, smoke: true, blast: true, boom: 1.7 },
  rocket:     { speed: 1.2, arc: 6, burst: 1, gap: 0, spread: 0, tracer: 0xffc060, len: 6, width: 1.8, flash: 0.9, smoke: true, boom: 0.8 },
  mlrs:       { speed: 1.9, arc: 55, burst: 4, gap: 140, spread: 14, tracer: 0xffc060, len: 6, width: 1.8, flash: 1.2, smoke: true, boom: 1.0 },
  missile:    { speed: 1.0, arc: 0, burst: 1, gap: 0, spread: 0, tracer: 0xfff0c0, len: 6, width: 1.7, flash: 0.8, smoke: true, boom: 0.85 },
  flame:      { speed: 0.9, arc: 0, burst: 1, gap: 0, spread: 0, tracer: 0xff9a30, len: 0, width: 0, flash: 0.6, smoke: false, boom: 0 },
  laser:      { speed: 0, arc: 0, burst: 1, gap: 0, spread: 0, tracer: 0xff5a3a, len: 0, width: 0, flash: 0.7, smoke: false, boom: 0, beam: 280, beamW: 1.4 },
  obelisk:    { speed: 0, arc: 0, burst: 1, gap: 0, spread: 0, tracer: 0xff3a2a, len: 0, width: 0, flash: 1.4, smoke: false, boom: 0.9, beam: 420, beamW: 2.6 },
  tesla:      { speed: 0, arc: 0, burst: 1, gap: 0, spread: 0, tracer: 0x8fd8ff, len: 0, width: 0, flash: 0.9, smoke: false, boom: 0, beam: 200, beamW: 1.3 },
  rail:       { speed: 0, arc: 0, burst: 1, gap: 0, spread: 0, tracer: 0xbfe0ff, len: 0, width: 0, flash: 1.6, smoke: true, boom: 1.0, beam: 320, beamW: 2.0 },
};
const WEAPON_OF: Record<string, WClass> = {
  gunner: "mg", spitter: "mg", nod_spitter: "rocket", rocket: "rocket", nod_rocket: "rocket", nod_bike: "rocket", nod_flamer: "flame",
  humvee: "hmg", nod_buggy: "hmg", devourer: "hmg", nod_devourer: "rocket", titan: "hmg", nod_titan: "autocannon",
  turret: "autocannon", nod_turret: "gatling", baseturret: "heavy", warmech: "autocannon", nod_warmech: "cannon",
  tank: "cannon", nod_lighttank: "cannon", mammoth: "heavy", nod_mammoth: "rail", siege: "artillery", nod_siege: "mlrs",
  tesla: "tesla", nod_tesla: "laser", railwalker: "rail", nod_railwalker: "obelisk", singularity: "rail", nod_singularity: "heavy",
  gunship: "autocannon", nod_gunship: "autocannon", nod_dronewing: "hmg", spore: "rocket", nod_spore: "rocket",
};
export const weaponOf = (kind: string): WClass => WEAPON_OF[kind] ?? ((UNIT_STATS as Record<string, { flying?: boolean }>)[kind]?.flying ? "missile" : "mg");
// At normal range even the fastest tracer stays visible across several frames.
// This only controls visuals. Hits still resolve on the simulation tick.
export function duration(w:Weapon,cells:number){
  return w.beam??Math.max(96,Math.min(480,124+cells*5.5)*w.speed);
}
