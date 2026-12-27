import test from "node:test";
import assert from "node:assert/strict";

// Load a separate world even when node --test shares modules between test files.
const location = globalThis.location;
globalThis.location = { search: "?arena=okinawa" };
const world = await import("../src/world.ts?test=okinawa");
if (location === undefined) delete globalThis.location;
else globalThis.location = location;
const { actorRadius, blocked, floorAt, groundAt, trace, clearSight, mapInfo } = world;

test("Okinawa stairs support the full footprint without clipping the sides", () => {
  assert.equal(world.mapId, "okinawa");
  for (const [foot, top, end, north, south, height] of mapInfo.stairs) {
    const sign = Math.sign(top - foot), midZ = (north + south) / 2;
    const x = (foot + top) / 2, h = groundAt(x, midZ);
    for (const [edge, outward] of [[north, -1], [south, 1]]) {
      const close = edge + outward * (actorRadius - 0.01);
      const clear = edge + outward * (actorRadius + 0.01);
      assert.ok(blocked(x, close, 0));
      assert.ok(!blocked(x, clear, 0));
      assert.ok(!blocked(x, close, h));
      assert.equal(floorAt(x, close, h), h);
      assert.equal(floorAt(x, clear, h), 0);
    }
    assert.ok(blocked(end + sign * 0.2, midZ, 0));
    assert.ok(!blocked(end + sign * 0.4, midZ, 0));
    let y = 0;
    for (let i = 0; i <= 140; i++) {
      const nextX = foot + sign * i * 0.05;
      assert.ok(!blocked(nextX, midZ, y));
      y = floorAt(nextX, midZ, y);
      assert.ok(Math.abs(y - groundAt(nextX, midZ)) < 1e-6);
    }
    assert.equal(y, height);
    for (let i = 0; i <= 60; i++) {
      const z = midZ + i * 0.05;
      assert.ok(!blocked(top + sign, z, y));
      assert.equal(floorAt(top + sign, z, y), height);
    }
  }
});
test("short-circuit sight checks match ray tracing before and after wall damage", () => {
  let seed = 1;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32);
  for (let i = 0; i < 5000; i++) {
    if (i === 2500) {
      for (const w of world.walls.slice(0, 30)) world.carve(w.x, 1.5, w.z, 0);
      assert.ok(world.brokenList.length > 0);
    }
    const args = [random() * 60 - 30, random() * 5, random() * 60 - 30,
      random() * 36 - 18, random() * 4 - 2, random() * 36 - 18];
    assert.equal(clearSight(...args), trace(...args) >= 1);
  }
  world.resetWalls();
});
test("angle preparation resumes and returns stable results", () => {
  assert.equal(world.prepareCtAngles(0), false);
  const angles = world.getCtAngles();
  assert.ok(angles.length > 0);
  assert.equal(world.prepareCtAngles(0), true);
  assert.equal(world.getCtAngles(), angles);
});
