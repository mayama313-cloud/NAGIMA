import test from "node:test";
import assert from "node:assert/strict";
import { actors, dt, input, p, start, state, stepProjectile, tick } from "../src/game.ts";
import { blasts, FRAG, MOLOTOV, REMOTE, makeNade, nades, stepNade, zones } from "../src/grenade.ts";
import { resetWalls, trace } from "../src/world.ts";

function setup(t) {
  start(false, 1);
  state.count = 1;
  Object.assign(p, { x: -8.5, y: 0, z: -15, yaw: 0, pitch: 0, safe: 0, armor: 0,
    hp: 100, vx: 0, vy: 0, vz: 0, nade: REMOTE, switchTicks: 0 });
  input.keys.clear();
  t.after(() => {
    resetWalls();
    nades.length = zones.length = 0;
  });
}
function advance(count) {
  for (let i = 0; i < count; i++) tick();
}
function throwAtWall() {
  input.slot = 4;
  advance(41);
  input.shot = true;
  advance(30);
  assert.equal(nades.length, 1);
  assert.ok(nades[0].stuck && nades[0].y > 1);
  return nades[0];
}
test("remote sticks indefinitely, then breaches a wide wall after 64 ticks", t => {
  setup(t);
  const n = throwAtWall();
  const wall = () => trace(p.x + 2.5, 1.5, p.z, 0, 0, -1);
  advance(300);
  assert.equal(nades[0], n);
  p.z = n.z + 0.55;
  const before = wall();
  const sounds = [], original = state.sound;
  t.after(() => { state.sound = original; });
  state.sound = id => sounds.push(id);
  input.slot = 4;
  tick();
  assert.ok(sounds.includes(16));
  advance(63);
  assert.equal(n.fuse, 1);
  assert.equal(p.hp, 100);
  tick();
  assert.equal(nades.length, 0);
  assert.equal(p.hp, 50);
  assert.ok(wall() > before);
});
test("shorter throws and floor attachment", t => {
  setup(t);
  for (const speed of [8, 17]) {
    const launch = type => makeNade(type, 0, 1, p.x, 0.25, p.z, Math.PI, -1, speed);
    const n = launch(REMOTE);
    assert.ok(n.vz < launch(FRAG).vz);
    for (let i = 0; i < 100; i++) stepNade(n, dt);
    assert.ok(n.stuck);
    assert.equal(n.y, 0.08);
  }
});
test("remote follows the hit character", t => {
  setup(t);
  state.count = 2;
  const b = actors[1];
  Object.assign(b, { x: p.x, y: 0, z: p.z + 1, hp: 100 });
  const n = makeNade(REMOTE, 0, 1, p.x, 1, p.z, Math.PI, 0, 17);
  for (let i = 0; i < 16; i++) stepProjectile(n, dt);
  assert.equal(n.carrier.id, 1);
  b.x += 2;
  stepProjectile(n, dt);
  assert.equal(n.x, b.x);
});
for (const triggered of [false, true]) {
  test("shooting a remote disarms it, triggered=" + triggered, t => {
    setup(t);
    const n = throwAtWall();
    if (triggered) {
      input.slot = 4;
      tick();
    }
    p.switchTicks = 0;
    p.pitch = Math.atan2(n.y - p.eye, p.z - n.z);
    input.shot = true;
    tick();
    assert.equal(nades.length, 0);
    advance(65);
    assert.ok(!blasts.some(b => b.serial && b.type === REMOTE));
  });
}
for (const type of [FRAG, MOLOTOV]) {
  test("grenade damage destroys a remote without a chain explosion " + type, t => {
    setup(t);
    const n = throwAtWall();
    n.fuse = 30;
    if (type === FRAG) {
      const frag = makeNade(FRAG, 0, 1, p.x, 1, p.z, 0, 0, 0);
      frag.age = 204;
      nades.push(frag);
    } else zones.push({ type, owner: 0, x: p.x, y: 0, z: p.z, age: 31, life: 100, r: 2.6 });
    tick();
    assert.equal(nades.length, 0);
    assert.ok(!blasts.some(b => b.serial && b.type === REMOTE));
  });
}
