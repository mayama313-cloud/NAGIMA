import test from "node:test";
import assert from "node:assert/strict";
import { InputLatency } from "../src/latency.ts";

test("latency probe records input, physics, motion and submitted frame", () => {
  const probe = new InputLatency(),
    receivedAt = performance.now();
  probe.receive("KeyW", "KeyW", receivedAt, receivedAt);
  probe.read(128);
  probe.motion(128, 0, 0, -0.5);
  probe.drawn();

  const sample = probe.records[0];
  assert.equal(sample.status, "drawn");
  assert.equal(sample.physicsTick, 128);
  assert.equal(sample.changedTick, 128);
  assert.equal(sample.frame, 1);
  assert.ok(sample.physicsAt >= sample.receivedAt);
  assert.ok(sample.changedAt >= sample.physicsAt);
  assert.ok(sample.drawnAt >= sample.changedAt);
});

test("latency probe records buffered jump launch and cancellation", () => {
  const probe = new InputLatency(),
    receivedAt = performance.now();
  probe.receive("Space", "Space", receivedAt, receivedAt);
  probe.read(7);
  probe.jump(10);
  probe.drawn();
  assert.equal(probe.records[0].status, "drawn");
  assert.equal(probe.records[0].physicsTick, 7);
  assert.equal(probe.records[0].changedTick, 10);

  probe.receive("KeyA", "KeyA", performance.now(), performance.now());
  probe.cancel();
  assert.equal(probe.records[1].status, "cancelled");
});