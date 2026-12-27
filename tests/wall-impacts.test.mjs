import test from "node:test";
import assert from "node:assert/strict";
import { carve, impactWall, isBroken, penetrate, resetWalls, trace } from "../src/world.ts";

const cut = (x, y, z) => carve(x, y, z, 0.1, 10);

test("a hole removes marks crossing its rim even if their centers survive", t => {
  resetWalls();
  t.after(resetWalls);
  const hit = { x: -8.55, y: 1.25, z: -16, nx: 0, ny: 0, nz: 1, kind: 2 };
  assert.ok(impactWall(hit));
  assert.ok(cut(-8.25, 1.25, -16.25));
  assert.equal(isBroken(hit.x, hit.y, hit.z - 0.01), false);
  assert.equal(impactWall(hit), undefined);
  assert.equal(impactWall({ ...hit, x: -8.25 }), undefined);
  assert.ok(impactWall({ ...hit, x: -8.75 }));
});

test("an oblique shot into a hole leaves a mark on the actual inner face", t => {
  resetWalls();
  t.after(resetWalls);
  cut(-8.25, 1.25, -16.25);
  const dx = -0.4, dz = -Math.sqrt(1 - dx * dx);
  const hit = penetrate(-8.3, 1.25, -16.25 - dz * 0.5, dx, 0, dz, 0.1).surfaces[0];
  assert.deepEqual([hit.nx, hit.ny, hit.nz], [1, 0, 0]);
  const mark = { ...hit, x: -8.5, y: 1.25, z: -16.25 };
  assert.ok(impactWall(mark));
  cut(-8.75, 1.25, -16.25);
  assert.equal(impactWall(mark), undefined);
});

test("a detached wall fragment loses both its geometry and collision", t => {
  resetWalls();
  t.after(resetWalls);
  const x = -8.25, y = 1.25, z = -16.25;
  cut(x, y - 0.5, z);
  cut(x, y + 0.5, z);
  cut(x - 0.5, y, z);
  cut(x + 0.5, y, z);
  assert.ok(!isBroken(x, y, z));
  assert.ok(trace(x, y, -15.5, 0, 0, -1) < 1);
  cut(x, y, z - 0.5);
  assert.ok(isBroken(x, y, z));
  assert.ok(trace(x, y, -15.5, 0, 0, -1) > 1.5);
  assert.ok(!isBroken(x, y + 1, z));
});
