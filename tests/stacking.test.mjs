import test from "node:test";
import assert from "node:assert/strict";
import { actors, p, state, input, start, tick, spread, addMapPing, updateBot } from "../src/game.ts";

function setup(t, count = 2) {
  start(false, 1);
  state.count = count;
  input.keys.clear();
  t.after(() => input.keys.clear());
  for (const a of actors.slice(0, count)) Object.assign(a, {
    x: -4.5, y: 0, z: a === p ? 6 : 1, yaw: 0, eye: 1.6, vx: 0, vy: 0, vz: 0,
    hp: 100, safe: 10000, team: p.team, gun: 0, switchTicks: 0, nade: -1,
  });
  return actors[1];
}
function run(n) {
  for (let i = 0; i < n; i++) tick();
}

test("right ping brings the closest ally over, holds a crouch and supports a same-level jump tuck", t => {
  const bot = setup(t);
  const pin = addMapPing("crouch", -4.5, 4);
  assert.equal(pin.bot, bot.id);
  run(300);
  assert.ok(Math.abs(bot.z - 4) < 0.22);
  assert.ok(bot.eye < 1.08);
  input.jump = true;
  input.keys.add("KeyW");
  run(25);
  input.keys.add("ControlLeft");
  run(26);
  input.keys.delete("KeyW");
  run(37);
  input.keys.clear();
  run(100);
  assert.ok(Math.abs(p.y - 1.22) < 0.001);
  assert.equal(p.airSeconds, 0);
  const still = spread(p), offset = p.z - bot.z;
  assert.ok(still < 0.003);
  addMapPing("go", -4.5, -2);
  run(35);
  assert.equal(pin.bot, undefined);
  assert.ok(bot.z < 3.2 && p.y > 1.74);
  assert.ok(Math.abs(p.z - bot.z - offset) < 0.001);
  assert.ok(spread(p) > still + 0.01);
  input.jump = true;
  tick();
  assert.ok(p.vy > 5);
});

test("a pin at the caller's feet holds the adjacent spot while the caller jumps", t => {
  const bot = setup(t, 4);
  actors[2].z = -3;
  Object.assign(actors[3], { team: p.team + 1, z: 7 });
  const pin = addMapPing("crouch", p.x, p.z);
  assert.equal(pin.bot, bot.id);
  // Once assigned, isolate the pair from unrelated patrols pushing into them.
  state.count = 2;
  run(420);
  const { x, z } = bot;
  assert.ok(Math.hypot(x - p.x, z - p.z) < 0.84);
  assert.ok(bot.eye < 1.08);
  input.jump = true;
  run(22);
  input.keys.add("ControlLeft");
  run(55);
  assert.equal(bot.x, x);
  assert.equal(bot.z, z);
  assert.ok(bot.eye < 1.08);
});

test("a whole stack follows the bottom actor, including enemies, and loses support on death", t => {
  const base = setup(t, 8);
  for (let i = 1; i <= 7; i++) {
    const rider = actors[(1 + i) % 8];
    Object.assign(rider, { z: base.z, y: i * 1.75, team: rider === p ? p.team : p.team + 1 });
  }
  assert.equal(addMapPing("go", -4.5, 5).bot, base.id);
  const still = spread(p);
  for (let i = 0; i < 30; i++) {
    state.tick++;
    updateBot(base);
  }
  assert.ok(base.z > 1.25);
  for (const a of actors.slice(0, 8)) assert.equal(a.z, base.z);
  assert.ok(spread(p) > still);
  actors[7].hp = 0;
  actors[7].dead = 1000;
  tick();
  assert.ok(p.vy < 0);
});
