import { UNIT_STATS, type UnitType } from "../../../shared/units";
import { isForgeTower, towerSheet } from "./forgeTowers";
import { Assets, Rectangle, Texture } from "pixi.js";

// Pre-rendered 3D sprite sheets (apps/web/baker → public/units): each unit type is rendered from the
// game's exact iso camera at DIRS headings (+ animation frames for walkers), loaded lazily the first
// time the type appears. Until its sheet arrives a unit uses the legacy vector art, then swaps.
interface SheetFrame { x: number; y: number; w: number; h: number; tx: number; ty: number; page: number }
interface SheetJson {
  type: string; res: number; dirs: number; frames: number; w: number; h: number; ax: number; ay: number; flyer: boolean;
  pages: string[]; f: SheetFrame[]; sf?: SheetFrame[]; spages?: string[]; sw?: number; sh?: number;
  meta?: { rotor?: [number, number, number, number]; wingtip?: [number, number, number]; muzzle?: [number, number, number]; walk?: [number, number] };
}
export interface UnitSheet { j: SheetJson; tex: Texture[]; shadow: Texture[] | null }
const UNIT_BASE = `${(import.meta as any).env?.BASE_URL ?? "/"}units/`;
export const sheets = new Map<string, UnitSheet>();
const loading = new Map<string, Promise<UnitSheet>>();
let bakedTypes: Set<string> | null = null;
fetch(UNIT_BASE + "manifest.json").then((r) => (r.ok ? r.json() : { types: [] })).then((m) => { bakedTypes = new Set(m.types); }).catch(() => { bakedTypes = new Set(); });

async function readSheet(type: string): Promise<UnitSheet> {
  const tower = isForgeTower(type) ? towerSheet(type) : undefined;
  const j: SheetJson = tower?.j ?? await (await fetch(UNIT_BASE + type + ".json")).json();
  const load = (names: string[]) => Promise.all(names.map((n) => Assets.load<Texture>({ src: UNIT_BASE + n, data: { autoGenerateMipmaps: true, scaleMode: "linear" } })));
  const pages = tower ? [Texture.from(tower.canvas)] : await load(j.pages), spages = j.spages ? await load(j.spages) : null;
  const mk = (f: SheetFrame, src: Texture[], W: number, H: number) => new Texture({ source: src[f.page].source, frame: new Rectangle(f.x, f.y, f.w, f.h), orig: new Rectangle(0, 0, W, H), trim: new Rectangle(f.tx, f.ty, f.w, f.h) });
  return { j, tex: j.f.map((f) => mk(f, pages, j.w, j.h)), shadow: spages && j.sf ? j.sf.map((f) => mk(f, spages, j.sw ?? j.w, j.sh ?? j.h)) : null };
}

// The bench and the battlefield share the same in-flight request, image and textures.
export function loadSheet(type: string): Promise<UnitSheet> {
  const cached = sheets.get(type);
  if (cached) return Promise.resolve(cached);
  const current = loading.get(type);
  if (current) return current;
  const model = UNIT_STATS[type as UnitType]?.model;
  const request = (model ? loadSheet(model) : readSheet(type)).then(sheet => {
    sheets.set(type, sheet);
    return sheet;
  }).finally(() => loading.delete(type));
  loading.set(type, request);
  return request;
}

export function sheetFor(type: string): UnitSheet | null {
  const hit = sheets.get(type);
  const model=UNIT_STATS[type as UnitType]?.model ?? type;
  if (!hit && (isForgeTower(type) || bakedTypes?.has(model)) && !loading.has(model)) {
    loadSheet(type).catch(error => {
      bakedTypes?.delete(model); // keep vector art if a battlefield asset fails
      console.warn("unit sheet", type, error);
    });
  }
  return hit ?? null;
}
