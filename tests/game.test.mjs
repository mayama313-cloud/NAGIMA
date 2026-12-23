import test from "node:test";
import assert from "node:assert/strict";
import {
  actors,
  p,
  input,
  state as s,
  start,
  requestJump,
  tick,
  mouse,
  cameraPosition,
  dt,
} from "../src/game.ts";
import { actorRadius, blocked, trace } from "../src/world.ts";
const run = (n) => {
  for (let i = 0; i < n; i++) tick();
};
function duel(gun = 0) {
  s.primary = gun;
  start(false, 1);
  s.count = 2;
  const enemy = actors[1];
  p.x = enemy.x = 0;
  p.z = 6;
  enemy.z = 3;
  p.safe = enemy.safe = p.yaw = 0;
  return enemy;
}
test("raw spike rejection, per tick accumulation and counter strafe", () => {
  duel();
  mouse(301, 0);
  mouse(5, 0);
  mouse(-4, 0);
  tick();
  assert.equal(p.yaw, 0.002);
  input.keys.add("KeyD");
  run(10);
  assert.ok(p.vx > 4);
  input.keys.clear();
  input.keys.add("KeyA");
  tick();
  assert.equal(p.vx, 0);
  tick();
  assert.ok(p.vx < -4.5 && p.vx >= -5.8);
});
test("ground acceleration responds quickly without exceeding the speed cap", () => {
  duel();
  s.count = 1;
  input.keys.add("KeyD");
  input.keys.add("KeyW");
  tick();
  assert.ok(Math.hypot(p.vx, p.vz) > 4.5);
  assert.ok(Math.hypot(p.vx, p.vz) <= 5.8);
  tick();
  assert.ok(Math.hypot(p.vx, p.vz) > 5.5);
  assert.ok(Math.hypot(p.vx, p.vz) <= 5.8);
});
test("jump starts on the first grounded tick and does not repeat", () => {
  duel();
  s.count = 1;
  requestJump(performance.now());
  tick();
  assert.ok(p.vy < 5.8 && p.vy > 5.6);
  assert.ok(p.y > 0);
  tick();
  assert.ok(p.vy < 5.8 && p.vy > 0);
});
test("late jump press is buffered through landing and consumed once", () => {
  duel();
  s.count = 1;
  Object.assign(p, { y: 0.02, vy: -2 });
  requestJump(performance.now());
  tick();
  assert.equal(input.jump, false);
  assert.ok(p.y > 0 && p.vy < 0);
  tick();
  assert.equal(p.y, 0);
  assert.equal(p.vy, 5.8);
  tick();
  assert.ok(p.y > 0 && p.vy < 5.8);
});
test("jump buffer expires instead of launching on a later landing", () => {
  duel();
  s.count = 1;
  Object.assign(p, { y: 4, vy: 1 });
  requestJump(performance.now());
  for (let i = 0; i < 13; i++) tick();
  Object.assign(p, { y: 0, vy: 0 });
  tick();
  assert.equal(p.vy, 0);
  assert.equal(p.y, 0);
});
test("fractional camera motion, short coast and single tick counter tap", () => {
  duel();
  s.count = 1;
  input.keys.add("KeyD");
  const preview = cameraPosition(dt / 2, p.yaw);
  assert.ok(preview.x > 0);
  assert.equal(p.x, 0);
  tick();
  assert.equal(p.x, preview.x * 2);
  assert.ok(p.vx > 3);
  run(12);
  input.keys.clear();
  const released = p.x;
  run(5);
  assert.ok(p.x > released && p.vx > 0 && p.vx < 2);
  const coast = p.x;
  input.keys.add("KeyA");
  tick();
  input.keys.clear();
  run(10);
  assert.equal(p.vx, 0);
  assert.equal(p.x, coast);
  input.keys.add("KeyD");
  run(12);
  input.keys.clear();
  const start = p.x;
  run(24);
  assert.equal(p.vx, 0);
  assert.ok(p.x > start && p.x - start < 0.15);
});
test("AK lethal head hit, body survives, wall blocks", () => {
  let b = duel();
  input.shot = true;
  tick();
  assert.equal(b.hp, 0);
  b = duel();
  p.pitch = -0.16;
  input.shot = true;
  tick();
  assert.ok(b.hp > 0 && b.hp < 100);
  b = duel();
  p.x = b.x = 2;
  p.z = 12;
  b.z = 6;
  input.shot = true;
  tick();
  assert.equal(b.hp, 100);
});
test("scoped bolt-action body hit and semi-auto trigger", () => {
  const b = duel(1);
  input.zoom = input.shot = true;
  p.pitch = -0.16;
  tick();
  assert.equal(s.zoom, 1);
  assert.equal(b.hp, 0);
  duel();
  input.slot = 2;
  run(34);
  input.held = input.shot = true;
  run(25);
  assert.equal(p.ammo[2], 19);
});
test("camera and feet stay clear of the vertical sides of Heaven", () => {
  duel();
  s.count = 1;
  for (const x of [-19, -15, -9, 9, 15, 19]) {
    for (const side of [-1, 1]) {
      Object.assign(p, { x, z: -17 + side * 2.6, y: 0, vz: 0 });
      input.keys.clear();
      input.keys.add(side > 0 ? "KeyW" : "KeyS");
      run(24);
      assert.ok((p.z + 17) * side >= 2 + actorRadius);
      assert.equal(cameraPosition(dt / 2, 0).z, p.z);
      assert.equal(p.y, 0);
    }
  }
});
test("plant locks the first tick, clears inertia and releases on cancellation", () => {
  s.primary = 0;
  start(true, 1);
  Object.assign(p, { x: 15, z: -9, vx: 4, vz: 2 });
  input.keys.add("KeyE");
  input.keys.add("KeyW");
  input.shot = input.held = input.jump = true;
  assert.equal(cameraPosition(dt / 2, 0).z, -9);
  run(12);
  assert.equal(p.use, 12);
  assert.deepEqual([p.x, p.y, p.z, p.vx, p.vz], [15, 0, -9, 0, 0]);
  assert.equal(p.ammo[0], 30);
  input.keys.delete("KeyE");
  tick();
  assert.equal(p.use, 0);
  assert.ok(p.z < -9);
  assert.equal(p.y, 0);
  assert.equal(p.ammo[0], 29);
});
test("kill feed uses the shooter's team and appends the newest kill", () => {
  const enemy = duel();
  input.shot = true;
  tick();
  const first = s.log[0];
  assert.equal(first.ally, true);
  Object.assign(enemy, { hp: 100, target: 0, reaction: 0, cool: 0 });
  p.hp = 1;
  tick();
  assert.equal(s.log[0], first);
  assert.equal(s.log[1].ally, false);
  assert.ok(s.log[1].expiry > first.expiry);
});
test("3s plant, 5s defuse, explosion, timeout", () => {
  start(true, 1);
  for (let i = 1; i < 10; i++) actors[i].reaction = 99999;
  p.x = -15;
  p.z = -9;
  input.keys.add("KeyE");
  for (let i = 0; i < 384; i++) {
    for (let j = 1; j < 10; j++) actors[j].cool = 100;
    tick();
  }
  assert.ok(s.planted);
  s.time = 1;
  tick();
  assert.equal(s.winner, 1);
  start(true, 2);
  s.planted = true;
  s.carrier = -1;
  s.bx = p.x;
  s.bz = p.z;
  input.keys.add("KeyE");
  for (let i = 0; i < 640; i++) {
    for (let j = 1; j < 10; j++) actors[j].cool = 100;
    tick();
  }
  assert.equal(s.winner, 2);
  start(true, 2);
  s.time = 1;
  tick();
  assert.equal(s.winner, 2);
});
test("FFA respawn delay, stable spawns, occlusion", () => {
  start(false, 1);
  assert.equal(s.count, 8);
  assert.equal(new Set(actors.slice(0, 8).map((a) => a.team)).size, 8);
  p.hp = 0;
  p.dead = 320;
  run(319);
  assert.equal(p.hp, 0);
  tick();
  assert.equal(p.hp, 100);
  assert.ok(!blocked(p.x, p.z));
  assert.ok(trace(0, 1, 4, 0, 0, -1) < 4);
});
