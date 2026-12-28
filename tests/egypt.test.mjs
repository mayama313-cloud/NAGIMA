import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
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

test("Mid stairs connect both ways to B beneath the intact lid", () => {
  const { depth } = egyptCrypt;
  let x = -4.5,
    z = 14.5,
    y = 0;
  for (const [gx, gz, gy] of [
    [22, -10, -depth],
    [-4.5, 14.6, 0],
  ]) {
    for (let i = 0; i < 1400 && Math.hypot(x - gx, z - gz) > 0.1; i++) {
      const step = world.verandaStep(x, z, y, gx, gz, gy);
      const angle = Math.atan2((step?.z ?? gz) - z, (step?.x ?? gx) - x);
      x += Math.cos(angle) * 0.05;
      z += Math.sin(angle) * 0.05;
      assert.ok(world.canMoveTo(x, z, y, world.standingHeight), [x, y, z].join());
      const floor = world.floorAt(x, z, y);
      assert.ok(Math.abs(floor - y) < 0.22);
      y = floor;
    }
    assert.ok(Math.hypot(x - gx, z - gz) < 0.11, [x, y, z].join());
    assert.equal(y, gy);
    if (gy < 0) {
      assert.ok(world.inPlantSite(x, z, y));
      assert.ok(!world.inPlantSite(x, z, 0));
    }
  }
});

test("the tunnel blocks shots between levels and allows fire under the pyramid", () => {
  for (const [x, z] of [
    [0, 0],
    [8, -1],
    [22, -10],
  ]) {
    assert.equal(world.floorAt(x, z, -2.4), -2.4);
    assert.ok(world.floorAt(x, z, 0) >= 0);
    assert.equal(world.ceilingAt(x, z, 0.3, -0.65), -0.25);
    assert.ok(world.trace(x, -1, z, 0, 3, 0) < 1);
    assert.ok(world.trace(x, 2, z, 0, -3, 0) < 1);
  }
  assert.ok(world.clearSight(-4, -1, 0, 16, 0, 0));
  assert.ok(world.clearSight(14, -1, -5.75, 7, 0, 0));
  assert.ok(!world.clearSight(14, -1, -5.75, 0, 0, 4));
});

test("a jump under the closed lid cannot land on a stair without headroom", () => {
  const { canMoveTo, standingHeight, actorRadius, ceilingAt } = world;
  const y = ceilingAt(19, -7.9, actorRadius, -0.4) - standingHeight;
  assert.ok(canMoveTo(19, -8, y, standingHeight));
  assert.ok(!canMoveTo(19, -8.02, y, standingHeight));
  assert.ok(canMoveTo(19, -7.98, y, standingHeight));
  assert.ok(canMoveTo(19, -8.02, y, 1.22));
});

test("the crypt marks share damage with the surface seals and reset with the walls", t => {
  t.after(() => world.resetWalls());
  const { seals, z0 } = egyptCrypt;
  const strike = x => world.strikeCryptSeal(x, seals.y, z0, 0.38, 0.75);
  assert.ok(!strike(23));
  assert.ok(!world.strikeCryptSeal(seals.xs[0], seals.y, z0 + 1, 0.38, 0.75));
  for (let i = 0; i < 12; i++) strike(seals.xs[0]);
  assert.equal(world.sealProgress(0), 1);
  assert.equal(world.sealProgress(1), 0);
  assert.ok(!world.cryptOpen());
  const east = world.walls.find(w => w.kind === "Q" && w.x > egyptCrypt.x1);
  world.carve(east.x, 0.8, east.z, 0);
  assert.ok(world.cryptOpen());
  assert.ok(world.canMoveTo(19, -8.02, -2, world.standingHeight));
  world.resetWalls();
  assert.ok(!world.cryptOpen());
  for (const x of seals.xs) {
    const dist = world.penetrate(x, seals.y, -10, 0, 0, -1, 0.75).end;
    for (let i = 0; i < 12; i++) world.strikeCryptSeal(x, seals.y, -10 - dist, 0.38, 0.75);
  }
  assert.ok(world.cryptOpen());
});

test("map pins distinguish the tunnel, the ground above it and solid rock", () => {
  assert.equal(world.mapFloor(22, -10, 0), 0);
  assert.equal(world.mapFloor(22, -10, -1), -egyptCrypt.depth);
  assert.ok(world.mapFloor(0, 0, 0) > 0);
  assert.equal(world.mapFloor(0, 0, -1), -egyptCrypt.depth);
  assert.equal(world.mapFloor(0, 15, -1), undefined);
});

test("bots yield on Egypt routes without losing their destinations", () => {
  // The shared test process has already loaded game.ts with the default map.
  execFileSync(process.execPath, [fileURLToPath(new URL("./egypt-traffic.mjs", import.meta.url))]);
});
