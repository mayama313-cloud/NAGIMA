import test from "node:test";
import assert from "node:assert/strict";
import {
  p, input, state as s, start, tick, dt, movementTuning, jumpChargeSound,
  botNoiseEvents, equip, droppedWeapons, dropCurrentWeapon, tryPickup,
} from "../src/game.ts";

function setup(t) {
  start(false, 1);
  s.count = 1;
  Object.assign(p, { x: 0, y: 0, z: 18, yaw: 0, pitch: 0, safe: 0, switchTicks: 0 });
  input.keys.clear();
  t.after(() => input.keys.clear());
}
function run(n) {
  for (let i = 0; i < n; i++) tick();
}
const sounds = id => botNoiseEvents.filter(e => e.actor === p.id && e.id === id).length;

test("crouch charges once at two seconds and launches at running speed", t => {
  setup(t);
  input.keys.add("ControlLeft");
  run(2 / dt - 1);
  assert.equal(sounds(jumpChargeSound), 0);
  tick();
  assert.equal(p.jumpCharge, 2);
  equip(2);
  run(50);
  assert.equal(p.jumpCharge, 2);
  assert.equal(sounds(jumpChargeSound), 1);
  input.keys.add("KeyD");
  input.jump = true;
  tick();
  assert.ok(Math.abs(p.vy + 18 * dt - 13.2) < 1e-6);
  assert.equal(p.vx, movementTuning.runSpeed);
  assert.equal(sounds(11), 0);
  assert.equal(p.jumpCharge, 0);
});

test("release, fire, throw, drop and pickup interrupt a charged jump", t => {
  setup(t);
  input.keys.add("ControlRight");
  run(256);
  input.keys.clear();
  tick();
  assert.equal(p.jumpCharge, 0);
  input.keys.add("ControlRight");
  run(256);
  input.shot = true;
  tick();
  assert.equal(p.jumpCharge, 0);
  run(256);
  assert.ok(dropCurrentWeapon());
  assert.equal(p.jumpCharge, 0);
  run(256);
  const [drop] = droppedWeapons;
  p.pitch = Math.atan2(drop.y + 0.22 - p.y - p.eye, p.z - drop.z);
  assert.ok(tryPickup(p));
  assert.equal(p.jumpCharge, 0);
  p.nade = 0;
  equip(4);
  run(256);
  assert.equal(p.jumpCharge, 2);
  input.shot = true;
  tick();
  assert.equal(p.jumpCharge, 0);
});

for (const key of ["ShiftLeft", "ControlRight", "KeyD"]) {
  test("takeoff sound with " + key, t => {
    setup(t);
    input.keys.add(key);
    input.jump = true;
    tick();
    assert.ok(p.vy > 0);
    assert.equal(sounds(11), Number(key === "KeyD"));
  });
}

test("landing sound requires more than 0.2 seconds in the air", t => {
  setup(t);
  for (const n of [25, 26]) {
    Object.assign(p, { y: 9 * dt * dt * n * n, vy: 0 });
    run(n);
    assert.equal(p.y, 0);
    assert.equal(sounds(10), Number(n * dt > 0.2));
  }
});
