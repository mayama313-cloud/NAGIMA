import test from "node:test";
import assert from "node:assert/strict";
import { input, p, start, state, tick, dt } from "../src/game.ts";
import { blocked, carve, ceilingAt, floorAt, resetWalls, topAt } from "../src/world.ts";
import { FRAG, FLASH, SMOKE, MOLOTOV, makeNade, stepNade } from "../src/grenade.ts";

// A one-metre thick concrete wall with open ground on both sides.
const x = -8.5, z = -16.5;
function setup(t) {
  start(false, 1);
  state.count = 1;
  Object.assign(p, { x, y: 0, z: z + 1.5, yaw: 0, vx: 0, vy: 0, vz: 0 });
  input.keys.clear();
  input.jump = false;
  t.after(() => {
    input.keys.clear();
    resetWalls();
  });
}
test("players walk under the intact lintel, jump against it and cannot walk through intact sides", t => {
  setup(t);
  assert.ok(blocked(x, z));
  assert.ok(carve(x, 1, z, 1.25, 10));
  assert.equal(floorAt(x, z), 0);
  assert.equal(ceilingAt(x, z, 0.34, 1.75), 2.25);
  assert.ok(blocked(x + 1.5, z));
  input.keys.add("KeyW");
  for (let i = 0; i < 100 && p.z > z; i++) tick();
  assert.ok(p.z <= z);
  assert.equal(p.y, 0);
  input.keys.clear();
  input.jump = true;
  let peak = 0;
  for (let i = 0; i < 90; i++) {
    tick();
    peak = Math.max(peak, p.y);
  }
  assert.ok(peak > 0 && peak <= 0.501);
  input.keys.add("KeyW");
  for (let i = 0; i < 60; i++) tick();
  assert.ok(p.z < z - 1);
  resetWalls();
  assert.ok(blocked(x, z));
});
test("low openings require crouching and prevent standing inside", t => {
  setup(t);
  carve(x, 0.625, z, 0.88, 10);
  assert.ok(blocked(x, z));
  assert.equal(blocked(x, z, 0, 0.34, 1.22), false);
  input.keys.add("KeyW");
  input.keys.add("ControlLeft");
  for (let i = 0; i < 160 && p.z > z; i++) tick();
  assert.ok(p.z <= z);
  input.keys.clear();
  for (let i = 0; i < 30; i++) tick();
  assert.ok(p.eye + 0.15 <= 1.5);
  assert.equal(p.y, 0);
});
test("all grenade types pass through a window with a solid sill and ceiling", t => {
  setup(t);
  const throwThrough = type => {
    const n = makeNade(type, 0, 1, x, 1.5, z + 1, 0, 0, 17);
    for (let i = 0; i < 16; i++) stepNade(n, dt);
    return n;
  };
  assert.ok(throwThrough(FRAG).vz > 0);
  carve(x, 1.5, z, 0.60, 10);
  assert.ok(blocked(x, z));
  assert.equal(topAt(x, z, 0.08, 1.5), 1);
  for (const type of [FRAG, FLASH, SMOKE, MOLOTOV]) {
    const n = throwThrough(type);
    assert.ok(n.z < z - 0.9 && n.y < 1.5);
  }
  const n = makeNade(FRAG, 0, 1, x, 1.5, z, 0, Math.PI / 2, 17);
  for (let i = 0; i < 6; i++) stepNade(n, dt);
  assert.ok(n.vy < 0 && n.y < 2);
});
