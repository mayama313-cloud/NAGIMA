import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { advanceLobby } from "./lobby.mjs";
import WebSocket from "ws";
import assert from "node:assert/strict";

// Two independent browser simulation modules, using real sockets and timers.
// Only the DOM, location and the browser's Origin header are supplied here.
if (isMainThread) {
  const code = crypto
    .randomUUID()
    .replaceAll("-", "")
    .slice(0, 12)
    .toUpperCase();
  const launch = (create) =>
    new Worker(new URL(import.meta.url), { workerData: { create, code } });
  const a = launch(true);
  assert.deepEqual(await once(a, "message"), [0]);
  const b = launch(false);
  assert.deepEqual(await once(b, "message"), [5]);
  const results = await Promise.all([a, b].map((w) => once(w, "message")));
  console.dir(results, { depth: 5 });
  for (const [r] of results) {
    assert.ok(r.ping > 0);
    assert.ok(r.moved && r.fired && r.remoteMoved);
    assert.ok(r.rate <= 61 && r.rate > 45);

    for (const phase of r.motion) {
      assert.ok(phase.samples > 30);
      assert.ok(phase.maxCorrectionMm < 1, "unexpected reconciliation error");
      if (phase.name === "stop") assert.ok(phase.endSpeed < 0.001);
      else {
        assert.ok(phase.minSpeed > 4.28 && phase.maxSpeed < 4.31);
        assert.ok(phase.maxSpeed - phase.minSpeed < 0.02);
      }
    }
  }
  await a.terminate();
  await b.terminate();
} else {
  const origin = process.env.TEST_ORIGIN ?? "http://127.0.0.1:8787";
  const token = crypto.randomUUID();
  const url = new URL("/rooms/" + workerData.code, origin);
  url.protocol = origin.startsWith("https") ? "wss:" : "ws:";
  url.searchParams.set("token", token);
  if (workerData.create) url.searchParams.set("create", "1");
  const headers = { Cookie: "nagimaLocal=" + (process.env.TEST_INVITE ?? "1".repeat(32)) };
  const lobby = new WebSocket(url, { origin, headers });
  const map = await new Promise((resolve, reject) => {
    lobby.on("error", reject);
    lobby.on("message", data => {
      const info = JSON.parse(data);
      if (info.draft && !info.draft.paired) parentPort.postMessage(info.id);
      if (info.map) resolve(info.map);
      else advanceLobby(lobby, info);
    });
  });
  lobby.close();
  const els = {};
  const element = () => ({
    disabled: true, children: [],
    append(child) { this.children.push(child); },
    querySelectorAll() { return this.children; },
    before() {}, replaceChildren() {}, setAttribute() {}, classList: { toggle() {} },
  });
  Object.assign(globalThis, {
    window: globalThis,
    location: new URL("?arena=" + map, origin),
    document: { createElement: element, getElementById: (key) => (els[key] ??= element()) },
    WebSocket: class extends WebSocket {
      constructor(url) {
        super(url, { origin, headers });
      }
    },
  });
  const { Online } = await import("../src/online.ts");
  const g = await import("../src/game.ts");
  const client = new Online(
    workerData.code,
    token,
    false,
  );
  const end = Date.now() + 8000;
  while (!els.loadChoices?.children.length) {
    assert.ok(Date.now() < end);
    await wait(10);
  }
  assert.equal(els.ready.disabled, true);
  els.loadChoices.children[0].onclick();
  assert.equal(els.ready.disabled, false);
  if (!workerData.create) parentPort.postMessage(g.p.id);
  client.deploy();
  while (!client.live) {
    assert.ok(Date.now() < end);
    await wait(10);
  }
  const x = g.p.x,
    enemy = g.actors[5 - g.p.id],
    remote = enemy.x;
  const start = performance.now(),
    seq = client.seq;
  const ws = client.socket;
  const motion = [];
  const intervals = [];
  let errors = [];
  ws.addEventListener("message", ({ data }) => {
    if (typeof data !== "string") {
      errors.push(1000 * client.correction);
      intervals.push(client.tickInterval);
    }
  });
  // Stay on the same open spawn lane. Turn 45 degrees for the return leg
  // so diagonal movement covers that lane in the opposite direction.
  async function phase(name, keys, ticks) {
    g.input.keys = new Set(keys);
    client.sample();
    const speeds = [];
    errors = [];
    let prev = { x: g.p.x, z: g.p.z };
    const send = ws.send;
    ws.send = function (data) {
      const speed = Math.hypot(g.p.x - prev.x, g.p.z - prev.z) * 60;
      speeds.push(speed);
      prev = { x: g.p.x, z: g.p.z };
      return send.call(this, data);
    };
    while (speeds.length < ticks) {
      assert.ok(performance.now() - start < 10000);
      client.sample();
      client.display();
      await wait(6);
    }
    ws.send = send;
    const steady = speeds.slice(-16);
    motion.push({
      name,
      samples: errors.length,
      minSpeed: Math.min(...steady),
      maxSpeed: Math.max(...steady),
      endSpeed: steady.at(-1),
      maxCorrectionMm: Math.max(...errors),
      meanCorrectionMm: errors.reduce((a, b) => a + b, 0) / errors.length,
    });
  }
  await wait(250);
  const side = g.p.id ? "KeyD" : "KeyA";
  await phase("straight", [side], 85);
  const moved = Math.abs(x - g.p.x) > 4,
    remoteMoved = Math.abs(remote - enemy.x) > 3;
  await phase("stop", [], 50);
  const mouse = ((g.p.id ? -1 : 1) * Math.PI) / 4 / (0.002 * g.input.sens);
  g.mouse(mouse / 2, 0);
  g.mouse(mouse / 2, 0);
  await phase("diagonal", ["KeyW", g.p.id ? "KeyA" : "KeyD"], 85);
  await phase("stop", [], 50);
  g.input.shot = true;
  client.sample();
  await wait(180);
  parentPort.postMessage({
    motion,
    meanTick: intervals.reduce((a, b) => a + b, 0) / intervals.length,
    maxTick: Math.max(...intervals),
    id: g.p.id,
    ping: client.ping,
    moved,
    remoteMoved,
    fired: g.p.ammo[2] === 8,
    rate: ((client.seq - seq) * 1000) / (performance.now() - start),
  });
}
