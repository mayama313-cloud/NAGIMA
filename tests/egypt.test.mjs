import test from "node:test";
import assert from "node:assert/strict";
import { egyptCrypt } from "../src/egypt.ts";
import { paintEgyptWall } from "../src/egyptview.ts";

const location = globalThis.location;
globalThis.location = { search: "?arena=egypt" };
const world = await import("../src/world.ts?test=egypt");
if (location === undefined) delete globalThis.location;
else globalThis.location = location;

test("crypt walls, stair sides and sarcophagus keep the full player footprint clear", t => {
  const { actorRadius, blocked, floorAt, groundAt, cryptOpen, walls, carve } = world;
  const { depth, stairX, stairEnd, x0, x1, z0, z1, cover } = egyptCrypt;
  t.after(() => {
    world.resetWalls();
    assert.ok(!cryptOpen());
  });
  assert.ok(!cryptOpen());
  for (const seal of walls.filter(w => w.kind === "Q")) carve(seal.x, 0.8, seal.z, 0);
  assert.ok(cryptOpen());
  for (const [x, z, dx, dz] of [
    [x0, -6.6, 1, 0], [x1, -10, -1, 0], [22, z0, 0, 1], [22, z1, 0, -1],
    [stairX, -11, 1, 0], [cover[0], -7.5, -1, 0],
  ]) {
    const near = actorRadius - 0.01, clear = actorRadius + 0.01;
    assert.ok(blocked(x + near * dx, z + near * dz, -depth));
    assert.ok(!blocked(x + clear * dx, z + clear * dz, -depth));
    assert.ok(floorAt(x + near * dx, z + near * dz, 0) > -depth);
    assert.equal(groundAt(x + near * dx, z + near * dz), -depth);
  }
  for (const dir of [1, -1]) {
    let y = dir > 0 ? 0 : -depth;
    for (let i = 0; i <= 120; i++) {
      const z = (dir > 0 ? z0 : stairEnd) + dir * i * 0.05;
      assert.ok(!blocked(19, z, y));
      const next = floorAt(19, z, y);
      assert.ok(Math.abs(next - y) <= 0.22);
      y = next;
    }
    assert.equal(y, dir > 0 ? -depth : 0);
  }
});

test("the cat paw ends underneath the gold cap", () => {
  const paw = world.walls.find(w => w.kind === "b");
  const boxes = [];
  paintEgyptWall((...args) => boxes.push(args), paw);
  const base = boxes[0], cap = boxes.at(-1);
  assert.ok(Math.abs(base[1] + base[4] / 2 - (cap[1] - cap[4] / 2)) < 1e-6);
  assert.ok(Math.abs(cap[1] + cap[4] / 2 - paw.h) < 1e-6);
});
