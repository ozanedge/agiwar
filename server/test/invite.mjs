// Run from the repo root after building with VITE_WS_URL=/ws.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import WebSocket from "ws";

test("invite-only host serves the build and pairs two authenticated players", { timeout: 20000 }, async t => {
  const password = randomBytes(24).toString("hex");
  const port = 19787;
  const origin = "http://localhost:" + port;
  const sockets = "ws://localhost:" + port + "/ws";
  const child = spawn(process.execPath, ["--import", "tsx", "server/src/index.ts"], {
    env: { ...process.env, PORT: String(port), INVITE_HOST: "on", GAME_PASSWORD: password, FIELD_GENERAL: "off", ADVISOR: "off" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => { throw Error("Failed to start test host"); }),
  ]);
  assert.equal((await fetch(origin + "/healthz")).status, 200);
  assert.match(await (await fetch(origin)).text(), /Invite password/);
  assert.equal((await fetch(origin + "/units/manifest.json")).status, 401);
  const login = (value, mode) => fetch(origin, {
    method: "POST", headers: { origin }, redirect: "manual",
    body: new URLSearchParams({ password: value, mode }),
  });
  assert.equal((await login("wrong", "solo")).status, 401);
  const response = await login(password, "solo");
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/?solo");
  const auth = response.headers.get("set-cookie");
  assert.ok(auth.includes("Secure") && auth.includes("HttpOnly"));
  const cookie = auth.split(";")[0];
  const headers = { cookie };
  assert.match(await (await fetch(origin, { headers })).text(), /\/assets\/index-/);
  assert.equal((await fetch(origin + "/units/manifest.json", { headers })).status, 200);
  assert.equal((await fetch(origin + "/server/src/index.ts", { headers })).status, 404);
  for (const opts of [{ origin }, { origin: "https://example.org", headers }]) {
    const denied = new WebSocket(sockets, opts);
    const [error] = await once(denied, "error");
    assert.match(error.message, /403/);
  }
  function play(faction) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(sockets, { origin, headers });
      t.after(() => ws.terminate());
      ws.on("error", reject);
      ws.on("message", raw => {
        const m = JSON.parse(raw);
        if (m.type === "doctrineOffer") ws.send(JSON.stringify({ type: "chooseArmyDoctrine", id: "balanced", faction }));
        if (m.type === "state" && m.tick >= 4 && m.units.length) resolve(m);
      });
    });
  }
  const [a, b] = await Promise.all([play("anthropic"), play("openai")]);
  assert.equal(a.seed, b.seed);
  assert.notEqual(a.you, b.you);
  assert.equal(a.faction, "anthropic");
  assert.equal(b.faction, "openai");
});
