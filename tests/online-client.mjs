import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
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
  for (const [r] of results) {
    assert.ok(r.ping > 0);
    assert.ok(r.moved && r.fired && r.remoteMoved);
    assert.ok(r.rate <= 61 && r.rate > 45);
    console.log(r);
  }
  await a.terminate();
  await b.terminate();
} else {
  const origin = process.env.TEST_ORIGIN ?? "http://127.0.0.1:8787";
  const els = {};
  Object.assign(globalThis, {
    window: globalThis,
    location: new URL(origin),
    document: { getElementById: (key) => (els[key] ??= { disabled: true }) },
    WebSocket: class extends WebSocket {
      constructor(url) {
        super(url, { origin });
      }
    },
  });
  const { Online } = await import("../src/online.ts");
  const g = await import("../src/game.ts");
  const client = new Online(
    workerData.code,
    crypto.randomUUID(),
    workerData.create,
  );
  const end = Date.now() + 8000;
  while (els.ready?.disabled !== false) {
    assert.ok(Date.now() < end);
    await wait(10);
  }
  parentPort.postMessage(g.p.id);
  client.ready = true;
  while (!client.live) {
    assert.ok(Date.now() < end);
    await wait(10);
  }
  const z = g.p.z,
    enemy = g.actors[5 - g.p.id],
    remote = enemy.z;
  const start = performance.now(),
    seq = client.seq;
  g.input.keys.add("KeyW");
  g.input.shot = true;
  g.mouse(12, 5);
  while (performance.now() - start < 1250) {
    client.sample();
    client.predict();
    client.predict();
    client.display();
    await wait(16);
  }
  parentPort.postMessage({
    id: g.p.id,
    ping: client.ping,
    moved: Math.abs(z - g.p.z) > 1,
    remoteMoved: Math.abs(remote - enemy.z) > 1,
    fired: g.p.ammo[2] === 8,
    rate: ((client.seq - seq) * 1000) / (performance.now() - start),
  });
}
