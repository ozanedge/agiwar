import { askJSON, bedrockEnabled } from "./bedrock.js";
import type { BehaviorSpec, Camp } from "../../shared/types.js";
import { SPEC_SCHEMA_HINT, clampSpec, stubCompile, stubMix } from "../../shared/spec.js";
import { trainableFor, roleName, UNIT_STATS, type UnitType, type Faction } from "../../shared/units.js";

// pull a clean unit mix (weights over the faction's trainable types) out of whatever the LLM returned
function parseMix(raw: any, trainable: UnitType[]): Partial<Record<UnitType, number>> | null {
  const m = raw?.mix;
  if (!m || typeof m !== "object") return null;
  const out: Partial<Record<UnitType, number>> = {};
  let total = 0;
  for (const u of trainable) { const w = Math.max(0, Math.min(100, Math.round(Number(m[u]) || 0))); if (w > 0) { out[u] = w; total += w; } }
  return total > 0 ? out : null;
}

const SYSTEM = `Compile the camp orders for a real-time strategy game. Return one JSON object
keyed by the supplied camp IDs. Each value is that camp's own doctrine. Newer orders take
precedence over earlier ones. For EACH value follow this schema: ${SPEC_SCHEMA_HINT}
Use only units from the supplied roster for mix. No markdown.`;

/** The most recent command line from a commander's accumulated memory (latest = highest priority). */
export const latestOrder = (mem: string) => {
  const lines = mem.trim().split("\n").map((l) => l.replace(/^[•\-\s]+/, "").trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : "";
};

export interface CompileResult {
  spec: BehaviorSpec;
  mix: Partial<Record<UnitType, number>> | null; // unit composition the general wants trained
  source: "bedrock" | "stub";
}

// A broadcast gets one request for the entire staff. Invalid or missing camp entries
// fall back separately, so a partial answer can never drop a player's command.
export async function compilePolicies(camps: Pick<Camp, "id" | "prompt">[], faction: Faction): Promise<CompileResult[]> {
  const trainable = trainableFor(faction);
  let answer: Record<string, unknown> = {};
  if (bedrockEnabled()) {
    const roster = trainable.map(u => [u, UNIT_STATS[u].label, roleName(u)]);
    const orders = Object.fromEntries(camps.map(c => [c.id, c.prompt.slice(-1400)]));
    try {
      answer = await askJSON(SYSTEM, JSON.stringify({ roster, orders }), camps.length === 1 ? 300 : 1024);
    } catch {
      // This includes normal budget denials. Source is reported to the player below.
    }
  }
  return camps.map(({ id, prompt }) => {
    const raw = answer[id] as Partial<BehaviorSpec> | undefined;
    if (raw && [raw.aggression, raw.engageRange, raw.retreatHealthPct, raw.explorationBias].every(Number.isFinite)
        && (raw.defendRadius == null || Number.isFinite(raw.defendRadius))) {
      return { spec: clampSpec(raw), mix: parseMix(raw, trainable), source: "bedrock" };
    }
    const latest = latestOrder(prompt) || prompt;
    return { spec: stubCompile(latest), mix: stubMix(latest, faction), source: "stub" };
  });
}
