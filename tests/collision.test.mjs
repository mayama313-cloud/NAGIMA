import test from "node:test";
import assert from "node:assert/strict";
import { p, input, state, start, tick } from "../src/game.ts";
import {
  walls,
  actorRadius,
  blocked,
  floorAt,
  canMoveTo,
} from "../src/world.ts";

test("Sapporo cars follow the slope in both directions but retain the hood-to-roof step", async () => {
  const location = globalThis.location;
  try {
    globalThis.location = { search: "?arena=sapporo" };
    const world = await import("../src/world.ts?sapporo-cars");
    for (const center of [-22, 23]) {
      for (const offset of [-1.5, 0, 1.5]) {
        const x = center + offset;
        let y = world.floorAt(x, -14.25);
        for (let i = 1; i <= 60; i++) {
          const z = -15.75 + Math.abs(30 - i) * 0.05;
          assert.ok(world.canMoveTo(x, z, y), `blocked at ${x}, ${z}`);
          y = world.floorAt(x, z, y);
          assert.equal(y, world.groundAt(x, z) + (offset === 0 ? 1.6 : 1));
        }
        if (offset) assert.equal(world.canMoveTo(center + offset * 0.8, -14.25, y), false);
      }
    }
  } finally {
    if (location === undefined) delete globalThis.location;
    else globalThis.location = location;
  }
});

function solo() {
  start(false, 1);
  state.count = 1;
}
function place(x, z, y, yaw) {
  input.keys.clear();
  Object.assign(p, { x, z, y, yaw, vx: 0, vy: 0, vz: 0 });
}
function walk(code, n) {
  input.keys.clear();
  input.keys.add(code);
  for (let i = 0; i < n; i++) {
    tick();
    if (blocked(p.x, p.z, p.y) || p.y < floorAt(p.x, p.z))
      assert.fail("penetration at " + [p.x, p.y, p.z]);
  }
}

test("air steering works at the same speed with walk or crouch held", () => {
  function steer(modifier) {
    solo();
    place(0.42, 4, 0, 0);
    p.vz = 2;
    input.jump = true;
    tick();
    input.jump = false;
    input.keys.add("KeyD");
    if (modifier) input.keys.add(modifier);
    const frames = [];
    for (let i = 0; i < 30; i++) {
      if (i === 15) {
        input.keys.delete("KeyD");
        input.keys.add("KeyA");
      }
      tick();
      assert.ok(p.y > 0);
      frames.push([p.vx, p.vz]);
    }
    input.keys.clear();
    return frames;
  }
  const normal = steer();
  assert.ok(normal[14][0] > 0 && normal[29][0] < 0);
  for (const key of ["ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight"])
    assert.deepEqual(steer(key), normal);
});

test("air crouch and release move the feet without changing the jump arc", () => {
  function jump(crouchAt) {
    solo();
    place(0.42, 4, 0, 0);
    const frames = [];
    for (let i = 0; i < 70; i++) {
      input.jump = i === 0;
      if (i === crouchAt) input.keys.add("ControlLeft");
      if (i === 50) input.keys.delete("ControlLeft");
      tick();
      frames.push({ head: p.y + p.eye, feet: p.y, vy: p.vy });
    }
    return frames;
  }
  const standing = jump(-1);
  for (const startTick of [0, 30]) {
    const crouched = jump(startTick);
    for (const [i, frame] of crouched.entries()) {
      assert.ok(Math.abs(frame.head - standing[i].head) < 1e-9, `head at tick ${i}`);
      assert.equal(frame.vy, standing[i].vy);
    }
    assert.ok(crouched[49].feet - standing[49].feet > 0.5);
    assert.ok(Math.abs(crouched[69].feet - standing[69].feet) < 0.01);
  }
});

function reachesLowCrate(crouchTiming) {
  solo();
  place(3, -1, 0, 0);
  if (crouchTiming === "held") {
    input.keys.add("ControlLeft");
    for (let i = 0; i < 30; i++) tick();
  }
  input.keys.add("KeyW");
  input.jump = true;
  tick();
  input.jump = false;
  assert.ok(p.vy > 0);
  for (let i = 0; i < 120 && p.vy !== 0; i++) {
    if (crouchTiming === "apex" && p.vy <= 1.55) input.keys.add("ControlLeft");
    tick();
  }
  input.keys.clear();
  assert.equal(p.vy, 0);
  return p.y;
}

test("the 1.1m crate requires crouching in flight or jumping from a crouch", () => {
  assert.equal(reachesLowCrate("none"), 0);
  assert.equal(reachesLowCrate("apex"), 1.1);
  assert.equal(reachesLowCrate("held"), 1.1);
});

test("jump from both Heaven decks onto rear 3m crates, then walk back off", () => {
  solo();
  for (const side of [-1, 1]) {
    place(side * 15, -18.5, 2.4, 0);
    input.jump = true;
    walk("KeyW", 90);
    assert.equal(p.y, 3);
    walk("KeyS", 110);
    assert.ok(p.z > -19 && p.y === 2.4);
  }
});

test("all obstacle tops support landings, including overlapping edges and corners", (t) => {
  solo();
  let count = 0;
  for (const b of walls) {
    const dx = b.w / 2 + actorRadius - 0.001,
      dz = b.d / 2 + actorRadius - 0.001;
    for (const x of [b.x - dx, b.x, b.x + dx])
      for (const z of [b.z - dz, b.z, b.z + dz]) {
        const top = Math.max(
          ...walls
            .filter(
              (w) =>
                Math.abs(x - w.x) < w.w / 2 + actorRadius &&
                Math.abs(z - w.z) < w.d / 2 + actorRadius,
            )
            .map((w) => w.h),
        );
        place(x, z, top + 0.4, 0);
        p.vy = -2;
        walk("", 32);
        assert.equal(p.y, top);
        count++;
      }
  }
  t.diagnostic(count + " landings on " + walls.length + " obstacles");
});

test("push against every obstacle and reverse away from exposed faces and corners", (t) => {
  solo();
  let count = 0;
  for (const b of walls) {
    const before = count;
    for (const axis of [0, 1])
      for (const sign of [-1, 1]) {
        const span = (axis ? b.w : b.d) / 2 + actorRadius;
        const offset = (axis ? b.d : b.w) / 2 + actorRadius + 0.015;
        const steps = Math.ceil((2 * span) / 0.2);
        for (let i = 0; i <= steps; i++) {
          const along = ((2 * i) / steps - 1) * (span - 0.002);
          const x = b.x + (axis ? along : sign * offset),
            z = b.z + (axis ? sign * offset : along);
          if (Math.max(Math.abs(x), Math.abs(z)) > 22 || blocked(x, z))
            continue;
          const y = floorAt(x, z);
          if (y >= b.h) continue;
          place(
            x,
            z,
            y,
            axis ? (sign === 1 ? 0 : Math.PI) : (-sign * Math.PI) / 2,
          );
          walk("KeyW", 10);
          walk("KeyS", 9);
          assert.ok(
            sign * (axis ? p.z - z : p.x - x) > 0.06,
            "failed to back out at " + [x, z],
          );
          count++;
        }
      }
    assert.ok(count > before, "no exposed edge tested on " + JSON.stringify(b));
  }
  t.diagnostic(
    count + " contact and retreat checks across " + walls.length + " obstacles",
  );
});

test("every free 10cm sample can exit to mid, including gaps, stairs and ramps", (t) => {
  // Reverse flood fill: for each reached point, find neighbours that can step
  // into it. Descending is allowed without assuming the reverse climb is legal.
  const n = 440,
    size = n * n;
  const coord = (i) => (i + 0.5) / 10 - 22;
  const heights = new Float64Array(size).fill(-1);
  let free = 0;
  for (let i = 0; i < size; i++) {
    const x = coord(i % n),
      z = coord(Math.floor(i / n));
    if (blocked(x, z)) continue;
    heights[i] = floorAt(x, z);
    free++;
  }
  const queue = [220 + 280 * n],
    seen = new Uint8Array(size);
  seen[queue[0]] = 1;
  for (let k = 0; k < queue.length; k++) {
    const a = queue[k],
      x = coord(a % n),
      z = coord(Math.floor(a / n));
    for (const b of [a - 1, a + 1, a - n, a + n]) {
      if (seen[b] || heights[b] < 0 || !canMoveTo(x, z, heights[b])) continue;
      seen[b] = 1;
      queue.push(b);
    }
  }
  assert.equal(queue.length, free);
  t.diagnostic(free + " reachable free samples out of " + size);
});

test("diagonal jumps toward corners leave a way out after landing", (t) => {
  solo();
  let count = 0;
  for (const b of walls)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = b.x + sx * (b.w / 2 + actorRadius + 0.12);
        const z = b.z + sz * (b.d / 2 + actorRadius + 0.12);
        if (Math.max(Math.abs(x), Math.abs(z)) > 22 || blocked(x, z)) continue;
        place(x, z, floorAt(x, z), 0);
        input.jump = true;
        input.keys.add(sx > 0 ? "KeyA" : "KeyD");
        input.keys.add(sz > 0 ? "KeyW" : "KeyS");
        for (let i = 0; i < 95; i++) {
          tick();
          assert.ok(!blocked(p.x, p.z, p.y));
        }
        walk("", 64);
        const { x: ax, y: ay, z: az } = p;
        assert.equal(ay, floorAt(ax, az));
        const escaped = ["KeyA", "KeyD", "KeyW", "KeyS"].some((code) => {
          place(ax, az, ay, 0);
          walk(code, 24);
          return Math.hypot(p.x - ax, p.z - az) > 0.5;
        });
        assert.ok(escaped, "corner trap at " + [ax, ay, az]);
        count++;
      }
  t.diagnostic(count + " diagonal corner jumps");
});
