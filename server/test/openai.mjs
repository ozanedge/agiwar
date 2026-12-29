// Use node --import tsx --test server/test/openai.mjs. No network or real key is needed.
import test from "node:test";
import assert from "node:assert/strict";

test("all three AI roles use bounded Responses API calls and fall back offline", async t => {
  delete process.env.OPENAI_API_KEY;
  process.env.OPENAI_MAX_RPM = "5";
  process.env.FIELD_GENERAL = process.env.ADVISOR = "on";
  const { compilePolicy } = await import("../src/compiler.ts");
  const { createFieldGeneral } = await import("../src/fieldgeneral.ts");
  const { createAdvisor } = await import("../src/advisor.ts");
  const { newGame, spawnUnit } = await import("../src/sim.ts");
  const requests = [];
  const outputs = [
    { aggression: 2, engageRange: 50, retreatHealthPct: 0.1, explorationBias: 0.2, defendRadius: null, mix: { tank: 40, unknown: 99 } },
    { action: "push", target: "all", durationSec: 10, reason: "Advance" },
    { attack: 42, intel: 5, defense: 10, builder: 5, turret: 1, reason: "Reinforce" },
    {},
  ];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, options });
    const result = outputs.shift();
    if (!result) return new Response(null, { status: 429 });
    return Response.json({ status: "completed", output: [
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(result) }] },
    ] });
  });
  assert.equal((await compilePolicy("defend")).source, "stub");
  assert.equal(requests.length, 0);
  process.env.OPENAI_API_KEY = "local-test-only";
  const policy = await compilePolicy("attack", ["tank"]);
  assert.equal(policy.source, "openai");
  assert.equal(policy.spec.aggression, 1);
  assert.equal(policy.spec.engageRange, 30);
  assert.deepEqual(policy.mix, { tank: 40 });

  const g = newGame();
  spawnUnit(g, 0, "aggressive");
  let action;
  createFieldGeneral(0).maybe(g, (_g, _p, kind) => { action = kind; }, () => {});
  createAdvisor(0).maybe(g, () => {}, () => {});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(action, "push");
  assert.equal(g.players[0].camps.find(c => c.id === "aggressive").production.budgetPct, 42);
  // Incomplete policy, HTTP failure, and finally local rate limit.
  for (let i = 0; i < 3; i++) {
    const fallback = await compilePolicy("defend");
    assert.equal(fallback.source, "stub");
    assert.equal(fallback.spec.defendRadius, 15);
  }
  assert.equal(requests.length, 5);
  for (const { url, options } of requests) {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(options.headers.Authorization, "Bearer local-test-only");
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.equal(body.text.format.type, "json_object");
    assert.ok(body.max_output_tokens <= 450);
  }
});
