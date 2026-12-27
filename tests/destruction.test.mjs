import test from "node:test";
import assert from "node:assert/strict";
import { input, p, start, state, tick, dt } from "../src/game.ts";
import { blocked, carve, ceilingAt, floorAt, resetWalls, topAt, trace } from "../src/world.ts";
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
test("knife cuts the wall at the crosshair for level, raised and lowered aim", t => {
  setup(t);
  for (const pitch of [0, 0.5, -0.5]) {
    resetWalls();
    Object.assign(p, { pitch, knifeEquipped: true, knifeCooldown: 0 });
    const ray = height => trace(p.x, height, p.z, 0, Math.sin(pitch), -Math.cos(pitch));
    const before = ray(p.eye), below = ray(p.eye - 0.65);
    input.shot = true;
    tick();
    assert.ok(ray(p.eye) > before);
    assert.equal(ray(p.eye - 0.65), below);
  }
});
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

test("Sapporo cover breaks easily and only fragile material takes extra damage beyond the radius", async () => {
  const location = globalThis.location;
  let world;
  try {
    globalThis.location = { search: "?arena=sapporo" };
    world = await import("../src/world.ts?sapporo-destruction");
  } finally {
    if (location === undefined) delete globalThis.location;
    else globalThis.location = location;
  }
  const { carve, isBroken, resetWalls } = world;
  // H, M, o
  for (const [x, z] of [[0, -19], [-24.5, -18.5], [-11, -27]]) {
    resetWalls();
    assert.ok(carve(x, 0.625, z, 0.38, 0.75));
    assert.ok(isBroken(x, 0.625, z));
    assert.ok(!isBroken(x + 0.75, 0.625, z));
    resetWalls();
    carve(x, 0.625, z, 0.55, 1.5);
    assert.ok(isBroken(x + 0.75, 0.625, z));
  }
  resetWalls();
  // The boundary between # and M is at x = -26.
  assert.equal(carve(-26.625, 0.625, -18.5, 0.38, 0.75), false);
  carve(-25.875, 0.625, -18.5, 0.4, 5);
  assert.ok(isBroken(-25.125, 0.625, -18.5));
  assert.ok(!isBroken(-26.625, 0.625, -18.5));
  resetWalls();
  carve(0, 0.625, -19, 0);
  assert.ok(isBroken(3, 0.625, -19));
  assert.ok(!isBroken(4, 0.625, -19));
});
