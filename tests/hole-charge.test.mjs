import test from "node:test";
import assert from "node:assert/strict";
import { actors, input, p, start, state, tick, tracers } from "../src/game.ts";
import { nadeTuning, HOLE_CHARGE, REMOTE, makeNade, nades } from "../src/grenade.ts";
import { VOXEL, brokenList, drill, isBroken, resetWalls, trace } from "../src/world.ts";

function ready(t) {
  start(false, 1);
  state.count = 1;
  Object.assign(p, { x: -8.5, y: 0, z: -15, yaw: 0, pitch: 0, safe: 0, team: 1,
    vx: 0, vy: 0, vz: 0, nade: HOLE_CHARGE, switchTicks: 0 });
  input.keys.clear();
  input.slot = 4;
  for (let i = 0; i < 41; i++) tick();
  assert.ok(p.nadeEquipped);
  t.after(() => {
    resetWalls();
    nades.length = 0;
  });
}
const delay = 3 * nadeTuning.chargeBeatTicks;
function advance(count) {
  for (let i = 0; i < count; i++) tick();
}
test("charge beeps three times before firing, even with repeated input", t => {
  ready(t);
  const sounds = [], original = state.sound;
  t.after(() => { state.sound = original; });
  state.sound = id => sounds.push([id, state.tick]);
  input.shot = true;
  tick();
  const startTick = state.tick;
  assert.equal(p.chargeTicks, delay);
  input.shot = true;
  input.slot = 1;
  advance(delay - 1);
  assert.equal(p.chargeTicks, 1);
  assert.equal(brokenList.length, 0);
  assert.ok(p.nadeEquipped);
  assert.deepEqual(sounds.filter(([id]) => id === 7).map(([, time]) => time - startTick),
    [0, nadeTuning.chargeBeatTicks, 2 * nadeTuning.chargeBeatTicks]);
  tick();
  assert.equal(p.chargeTicks, 0);
  assert.ok(brokenList.length > 0);
  assert.equal(sounds.filter(([id]) => id === 19).length, 1);
});
test("charge penetrates concrete and multiple targets up to its configured range", t => {
  ready(t);
  const sight = () => trace(p.x, p.eye, p.z, 0, 0, -1);
  assert.ok(sight() < 2);
  p.z = -20 + nadeTuning.chargeRange;
  input.shot = true;
  advance(delay);
  state.count = 5;
  for (const [i, x, z] of [[1, p.x, -18], [2, p.x, -20], [3, p.x, -20.6], [4, p.x + 1, -18]]) {
    Object.assign(actors[i], { x, y: 0, z, team: 2, hp: 100, armor: 25, eye: p.eye,
      safe: 0, vx: 0, vy: 0, vz: 0, switchTicks: 40 });
  }
  nades.push(makeNade(REMOTE, 0, 1, p.x, p.eye, -17.5, 0, 0, 0));
  tick();
  assert.equal(p.nade, -1);
  assert.ok(!p.nadeEquipped);
  assert.equal(nades.length, 0);
  assert.ok(sight() >= nadeTuning.chargeRange);
  assert.ok(trace(p.x, p.eye + 0.4, p.z, 0, 0, -1) < nadeTuning.chargeRange);
  assert.deepEqual(actors.slice(1, 5).map(a => a.hp), [25, 25, 100, 100]);
});
test("secondary fire keeps the activation position and angle after moving and turning", t => {
  ready(t);
  const previous = Math.max(...tracers.map(b => b.serial));
  p.pitch = 0.4;
  const { x, z, eye } = p;
  input.zoom = true;
  tick();
  Object.assign(p, { x: x + 1, yaw: 1.5, pitch: 0 });
  input.keys.add("ControlLeft");
  advance(delay);
  input.keys.clear();
  const beam = tracers.find(b => b.serial > previous && b.tick === state.tick && b.gun === -1);
  assert.ok(beam);
  assert.deepEqual([beam.x, beam.y, beam.z], [x, eye, z]);
  assert.equal(beam.endX, x);
  assert.ok(Math.abs(beam.endZ - z + nadeTuning.chargeRange * Math.cos(0.4)) < 1e-6);
  assert.ok(Math.abs(beam.endY - beam.y - nadeTuning.chargeRange * Math.sin(0.4)) < 1e-6);
  assert.ok(trace(x, eye, z, 0, Math.sin(0.4), -Math.cos(0.4)) >= 5);
  assert.ok(trace(x, eye, z, 0, 0, -1) < 2);
});
test("an enemy bot sidesteps the fixed warning through a wall", t => {
  ready(t);
  input.shot = true;
  tick();
  const x = p.x;
  state.count = 2;
  const bot = actors[1];
  Object.assign(bot, { x, y: 0, z: -18.5, team: 2, hp: 100, armor: 0,
    eye: 1.6, safe: 0, tag: 0, vx: 0, vy: 0, vz: 0, switchTicks: 200, nade: -1 });
  assert.ok(trace(x, p.eye, p.z, 0, 0, -1) < p.z - bot.z);
  p.yaw = Math.PI;
  advance(14);
  assert.ok(Math.abs(bot.x - x) > 0.4);
  advance(delay - 14);
  assert.equal(bot.hp, 100);
  assert.ok(isBroken(x, p.eye, -16.5));
});
test("identical narrow bore across wood, metal and concrete", t => {
  ready(t);
  for (const [x, z] of [[-11.5, -9.5], [-10.5, -14.5], [-8.5, -16.5]]) {
    resetWalls();
    assert.ok(drill(x, 0.6, z + 0.5, 0, 0, -1, 1));
    assert.ok(isBroken(x, 0.6, z));
    assert.equal(brokenList.length, 8);
    assert.ok(!isBroken(x + VOXEL * 1.4, 0.6, z));
    assert.ok(!isBroken(x, 0.6 + VOXEL * 1.4, z));
  }
});
test("drill stops inside a thick wall and clears a diagonal sightline", t => {
  ready(t);
  drill(-15, 1.6, -18.5, -1, 0, 0, 5);
  assert.ok(isBroken(-19.99, 1.6, -18.5));
  assert.ok(!isBroken(-20.01, 1.6, -18.5));
  const args = [-8.5, 1.6, -15, -0.36, 0.48, -0.8];
  assert.ok(trace(...args) < 2);
  drill(...args, 5);
  assert.ok(trace(...args) >= 5);
});
