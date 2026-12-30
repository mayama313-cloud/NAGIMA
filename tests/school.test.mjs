import test from "node:test";
import assert from "node:assert/strict";
import { schoolDoors, doorBoxes, schoolInfo, stairs, bandRow, schoolLayout } from "../src/school.ts";

const location = globalThis.location;
globalThis.location = { search: "?arena=school" };
const world = await import("../src/world.ts?test=school");
if (location === undefined) delete globalThis.location;
else globalThis.location = location;

test("school doors have separate travel paths, even when opened independently", () => {
  const paths = schoolDoors.map((_, i) =>
    Array.from({ length: 21 }, (_, n) => doorBoxes(i, n / 20)).flat());
  const overlaps = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-6 &&
    Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 1e-6;
  for (const [i, path] of paths.entries()) {
    for (let j = 0; j < i; j++)
      assert.ok(!path.some(a => paths[j].some(b => overlaps(a, b))), `doors ${i} and ${j}`);
    assert.ok(!path.some(a => world.walls.some(b => overlaps(a, b))), `door ${i} hits a wall or furniture`);
  }
});

test("school doors block sight when shut and allow walking and sight when open", () => {
  for (const open of [false, true]) {
    world.setDoors(open ? (1 << schoolDoors.length) - 1 : 0, true);
    for (const [x, z, w, d] of schoolDoors) {
      const dx = w < d ? 1 : 0, dz = w > d ? 1 : 0;
      for (const eye of [1, 1.6]) {
        assert.equal(world.clearSight(x - dx, eye, z - dz, dx * 2, 0, dz * 2), open, `door at ${x}, ${z}`);
      }
      if (open) for (let n = -10; n <= 10; n++)
        assert.ok(!world.blocked(x + dx * n / 10, z + dz * n / 10), `door at ${x}, ${z}`);
    }
  }
});

test("school spawns, stair entrances and the laboratory aisle stay clear", () => {
  world.setDoors(0, true);
  for (const { x, z } of [...schoolInfo.tSpawns, ...schoolInfo.ctSpawns])
    assert.ok(!world.blocked(x, z), `spawn ${x}, ${z}`);
  for (const { c, k } of stairs) for (const floor of [k, k + 1])
    for (let i = 0; i < 3; i++)
      assert.ok(!world.blocked(c + i - 31.5, bandRow(floor) - 22.5));
  for (let x = -2; x < 4; x += 0.1) assert.ok(!world.blocked(x, 5));
  for (const [r, row] of schoolLayout.entries()) for (const [c, ch] of [...row].entries())
    if ("DF".includes(ch)) assert.ok(world.blocked(c - 31.5, r - 31.5));
});

test("school scenery leaves doorways clear and places night views only on exterior walls", async t => {
  const { Scene, Raycaster, Vector3 } = await import("three");
  const { buildSchool } = await import("../src/schoolview.ts");
  // Keep the real meshes and material assignments. Only skip canvas painting in Node.
  const original = globalThis.document;
  t.after(() => {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  });
  const paint = new Proxy({ createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (target, key) => target[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => paint }) };
  const scene = new Scene();
  buildSchool(scene);
  const fixed = scene.children.filter(o => o.isMesh && !o.isInstancedMesh);
  const windows = fixed.filter(o => o.material.name === "nightWindow");
  assert.ok(windows.length);
  for (const mesh of windows) {
    mesh.geometry.computeBoundingBox();
    const { x, z } = mesh.geometry.boundingBox.getCenter(new Vector3());
    const row = (z + 32) % 16;
    assert.ok(Math.abs(x + 31) < 0.02 || Math.abs(row - 1) < 0.02 ||
      Math.abs(row - 14) < 0.02, `night view at ${x}, ${z}`);
  }
  for (const [x, z, w, d] of schoolDoors) {
    const dx = w < d ? 1 : 0, dz = w > d ? 1 : 0;
    for (const y of [0.84, 1, 1.6, 2.1]) for (const offset of [-0.65, 0, 0.65]) {
      const start = new Vector3(x - dx + dz * offset, y, z - dz + dx * offset);
      const ray = new Raycaster(start, new Vector3(dx, 0, dz), 0, 2);
      assert.equal(ray.intersectObjects(fixed, false).length, 0, `scenery in doorway at ${x}, ${z}`);
    }
  }
});
