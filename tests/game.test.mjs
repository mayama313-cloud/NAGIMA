import test from "node:test";
import assert from "node:assert/strict";
import {
  actors,
  p,
  input,
  state as s,
  start,
  tick,
  mouse,
} from "../src/game.ts";
import { blocked, trace } from "../src/world.ts";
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
  assert.ok(p.vx > 0 && p.vx < 4.2);
  run(3);
  assert.equal(p.vx, 0);
  tick();
  assert.ok(p.vx < 0 && p.vx > -1.5);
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
