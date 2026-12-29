import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { compilePolicies } from "../src/compiler.ts";

const template = parse(readFileSync(new URL("../../deploy/bedrock.yaml", import.meta.url), "utf8"));
const source = template.Resources.Gateway.Properties.Code.ZipFile;
const order = { instructions: "Output JSON", input: "attack", maxTokens: 1024 };
const start = Date.parse("2026-04-01T00:00:00Z");

// Exercise the exact Lambda code shipped in CloudFormation, including cold starts.
function gateway(state, month = "2026-04") {
  class Clock extends Date { static now() { return state.time; } }
  class Command { constructor(input) { this.input = input; } }
  class Ledger {
    async send({ input }) {
      state.writes++;
      if (state.down) throw Error("No ledger");
      const v = input.ExpressionAttributeValues;
      const day = input.ExpressionAttributeNames["#day"];
      if (state.calls >= Number(v[":monthly"].N) || state.days[day] >= Number(v[":daily"].N) ||
          state.next > Number(v[":now"].N)) throw Error("ConditionalCheckFailedException");
      state.next = Number(v[":next"].N);
      state.days[day] = (state.days[day] || 0) + 1;
      state.calls++;
      if (state.uncertain) throw Error("Write response lost");
      return { Attributes: { calls: { N: String(state.calls) } } };
    }
  }
  class Runtime {
    constructor(config) { state.attempts = config.maxAttempts; }
    async send({ input }) {
      state.models.push(input);
      if (state.timeout) throw Error("Timeout after dispatch");
      return { stopReason: "end_turn", output: { message: { content: [{ text: "{}" }] } } };
    }
  }
  const exports = {};
  runInNewContext(source, {
    process: { env: { AWS_REGION: "us-west-2", APPROVED_MONTH: month } },
    Date: Clock, Buffer, AbortSignal, exports,
    require: () => ({ DynamoDBClient: Ledger, UpdateItemCommand: Command, BedrockRuntimeClient: Runtime, ConverseCommand: Command }),
  });
  return exports.handler;
}
const empty = () => ({ time: start, writes: 0, calls: 0, days: {}, models: [] });

test("unapproved months, oversized or unbounded requests, and unavailable ledger fail closed", async () => {
  const s = empty();
  await gateway(s, "off")(order);
  await gateway(s, "2026-03")(order);
  const invoke = gateway(s);
  await invoke({ ...order, maxTokens: 1025 });
  await invoke({ ...order, input: "🦊".repeat(4100) });
  assert.equal(s.writes, 0);
  s.down = true;
  await invoke(order);
  s.down = false;
  s.uncertain = true;
  await invoke(order);
  assert.equal(s.calls, 1);
  assert.equal(s.models.length, 0);
});

test("a lost model response consumes its slot and concurrent cold starts cannot reclaim it", async () => {
  const s = empty();
  s.calls = 1999;
  s.timeout = true;
  const a = gateway(s), b = gateway(s);
  await Promise.all([a(order), b(order)]);
  s.time += 60000;
  await gateway(s)(order);
  assert.equal(s.attempts, 1);
  assert.equal(s.calls, 2000);
  assert.equal(s.models.length, 1);
  assert.equal(s.models[0].modelId, "us.amazon.nova-micro-v1:0");
  assert.equal(s.models[0].inferenceConfig.maxTokens, 1024);
});

test("96/day and 2000/month hold across a full month of requests, then approval expires", async () => {
  const s = empty();
  const invoke = gateway(s);
  for (let day = 0; day < 30; day++) {
    for (let i = 0; i < 120; i++) {
      s.time = start + 86400000 * day + i * 6000;
      await invoke(order);
    }
    assert.equal(s.models.length, Math.min(2000, (day + 1) * 96));
  }
  s.time = Date.parse("2026-05-01T00:01:00Z");
  const writes = s.writes;
  await invoke(order);
  assert.equal(s.writes, writes);
  assert.equal(s.models.length * 2, 4000); // US cents reserved
});

test("one broadcast batches four camps, clamps output and falls back locally on bursts and denial", async t => {
  const camps = ["aggressive", "recon", "defensive", "builder"].map(id => ({ id, prompt: "defend" }));
  const policy = { aggression: 2, engageRange: 50, retreatHealthPct: 0.1, explorationBias: 0.2, defendRadius: null, mix: { tank: 40, unknown: 99 } };
  const calls = [];
  t.mock.method(LambdaClient.prototype, "send", async ({ input }) => {
    calls.push(input);
    const text = calls.length === 1 ? JSON.stringify({ aggressive: policy, recon: {} }) : null;
    return { Payload: Buffer.from(JSON.stringify({ text })) };
  });
  t.mock.method(Date, "now", () => start);
  process.env.BEDROCK_ENABLED = "off";
  const local = await compilePolicies(camps, "anthropic");
  assert.ok(local.every(c => c.source === "stub"));
  assert.equal(calls.length, 0);
  process.env.BEDROCK_ENABLED = "on";
  const result = await compilePolicies(camps, "anthropic");
  assert.equal(result[0].source, "bedrock");
  assert.equal(result[0].spec.aggression, 1);
  assert.equal(result[0].spec.engageRange, 30);
  assert.deepEqual(result[0].mix, { tank: 40 });
  assert.ok(result.slice(1).every(c => c.source === "stub"));
  await compilePolicies(camps, "anthropic");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].FunctionName, "agiwar-bedrock");
  assert.equal(Object.keys(JSON.parse(JSON.parse(calls[0].Payload).input).orders).length, 4);
  Date.now.mock.mockImplementation(() => start + 10000);
  assert.deepEqual(await compilePolicies(camps, "anthropic"), local);
  assert.equal(calls.length, 2);
});

test("paid background actions require opt-in and repeated player edits cannot reset their time limits", async t => {
  const { newGame, spawnUnit } = await import("../src/sim.ts");
  const g = newGame();
  spawnUnit(g, 0, "aggressive");
  let now = start + 60000;
  t.mock.method(Date, "now", () => now);
  const requests = [];
  t.mock.method(LambdaClient.prototype, "send", async ({ input }) => {
    requests.push(input);
    const data = requests.length === 1
      ? { action: "push", target: "all", durationSec: 10, reason: "Advance" }
      : { attack: 42, intel: 5, defense: 10, builder: 5, turret: 1, reason: "Reinforce" };
    return { Payload: Buffer.from(JSON.stringify({ text: JSON.stringify(data) })) };
  });
  process.env.BEDROCK_ENABLED = "on";
  delete process.env.ADVISOR;
  delete process.env.FIELD_GENERAL;
  const idleField = await import("../src/fieldgeneral.ts?idle");
  const idleEconomy = await import("../src/advisor.ts?idle");
  const noop = () => {};
  const flush = () => new Promise(resolve => setImmediate(resolve));
  idleField.createFieldGeneral(0).maybe(g, noop, noop);
  idleEconomy.createAdvisor(0).maybe(g, noop, noop);
  await flush();
  assert.equal(requests.length, 0);
  process.env.FIELD_GENERAL = process.env.ADVISOR = "on";
  const field = (await import("../src/fieldgeneral.ts?enabled")).createFieldGeneral(0);
  const advisor = (await import("../src/advisor.ts?enabled")).createAdvisor(0);
  let action;
  field.maybe(g, (_g, _p, kind) => { action = kind; }, noop);
  await flush();
  assert.equal(action, "push");
  now += 10000;
  advisor.maybe(g, noop, noop);
  await flush();
  assert.equal(g.players[0].camps.find(c => c.id === "aggressive").production.budgetPct, 42);
  now += 10000;
  field.resetGate();
  advisor.resetGate();
  field.maybe(g, noop, noop);
  advisor.maybe(g, noop, noop);
  await flush();
  assert.equal(requests.length, 2);
});

test("offline tank orders keep both factions training their own units", async () => {
  process.env.BEDROCK_ENABLED = "off";
  const { stubAdvise } = await import("../../shared/spec.ts");
  const prompt = "Attack with tanks and never retreat";
  for (const [faction, unit] of [["anthropic", "tank"], ["openai", "nod_lighttank"]]) {
    const [camp] = await compilePolicies([{ id: "aggressive", prompt }], faction);
    assert.equal(camp.spec.retreatHealthPct, 0);
    assert.deepEqual(camp.mix, { [unit]: 100 });
    const budget = stubAdvise(prompt, undefined, faction);
    assert.equal(budget.attack, 58);
    for (const mix of Object.values(budget.mixes)) assert.deepEqual(mix, camp.mix);
  }
});
