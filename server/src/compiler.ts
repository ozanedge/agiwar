import { askJSON, hasKey } from "./openai.js";
import type { BehaviorSpec } from "../../shared/types.js";
import { SPEC_SCHEMA_HINT, clampSpec, stubCompile, stubMix } from "../../shared/spec.js";
import { TRAINABLE, UNIT_STATS, UnitType } from "../../shared/units.js";

// pull a clean unit mix (weights over the faction's trainable types) out of whatever the LLM returned
function parseMix(raw: any, trainable: UnitType[]): Partial<Record<UnitType, number>> | null {
  const m = raw?.mix;
  if (!m || typeof m !== "object") return null;
  const out: Partial<Record<UnitType, number>> = {};
  let total = 0;
  for (const u of trainable) { const w = Math.max(0, Math.min(100, Math.round(Number(m[u]) || 0))); if (w > 0) { out[u] = w; total += w; } }
  return total > 0 ? out : null;
}

const SYSTEM = `You are the doctrine compiler for a real-time strategy game. A player's "general" \
describes, in plain language, how their troops should behave. Translate that style into a behavior \
spec the game engine can execute. The notes are in chronological order; the player's MOST RECENT order \
carries the most weight and OVERRIDES earlier notes wherever they conflict — make the spec clearly \
reflect that latest order. ${SPEC_SCHEMA_HINT}`;

/** The most recent command line from a commander's accumulated memory (latest = highest priority). */
export const latestOrder = (mem: string) => {
  const lines = mem.trim().split("\n").map((l) => l.replace(/^[•\-\s]+/, "").trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : "";
};

export interface CompileResult {
  spec: BehaviorSpec;
  mix: Partial<Record<UnitType, number>> | null; // unit composition the general wants trained
  source: "openai" | "stub";
}

export async function compilePolicy(prompt: string, trainable: UnitType[] = TRAINABLE): Promise<CompileResult> {
  const offline = (): CompileResult => {
    const latest = latestOrder(prompt) || prompt;
    return { spec: stubCompile(latest), mix: stubMix(latest) ?? stubMix(prompt), source: "stub" };
  };
  if (!hasKey()) return offline();
  const roster = trainable.map((u) => `${u} (${UNIT_STATS[u].label}: ${UNIT_STATS[u].blurb})`).join(", ");
  try {
    const input = `General's accumulated style (chronological):\n"""${prompt}"""\n\nMOST RECENT ORDER (top priority — make the spec clearly obey this, overriding earlier notes on conflict):\n"${latestOrder(prompt)}"\n\nThis army can train ONLY these units — use these exact keys in the optional "mix" object: ${roster}.\n\nReturn only the JSON spec.`;
    const json = await askJSON(SYSTEM, input, 400);
    const required = ["aggression", "engageRange", "retreatHealthPct", "explorationBias"];
    if (!required.every(k => Number.isFinite(json[k])) ||
        (json.defendRadius != null && !Number.isFinite(json.defendRadius))) return offline();
    return { spec: clampSpec(json), mix: parseMix(json, trainable), source: "openai" };
  } catch {
    console.warn("[compiler] OpenAI unavailable, using keyword orders");
    return offline();
  }
}
