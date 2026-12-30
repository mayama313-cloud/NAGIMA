import test from "node:test";
import assert from "node:assert/strict";
import {
  actors, p, state as s, start, botDifficulty, setBotDifficulty,
  botNoiseEvents, stepGain, updateBot, movementTuning,
} from "../src/game.ts";
import { clueRisk, slowSpeed } from "../src/botPace.ts";

function course(t, speed) {
  const previous = botDifficulty;
  t.after(() => setBotDifficulty(previous));
  setBotDifficulty(1);
  start(true, 1);
  Object.assign(s, { count: 2, carrier: -1, bx: 0, bz: 11, buyTicks: 0 });
  Object.assign(p, { x: -1, z: 19, y: 0, vx: speed, vz: 0, safe: 0 });
  return Object.assign(actors[1], { x: 0, z: 19, y: 0, yaw: 0,
    team: 1, safe: 0, nade: -1, switchTicks: 0 });
}

for (const [speed, expected, gain] of [[4.3, 4.3, 1], [2.55, 2.55, 0.22], [0, slowSpeed, 0]]) {
  test(`bot follows nearby player's pace at ${speed} m/s without freezing`, t => {
    const a = course(t, speed);
    for (let i = 0; i < 110; i++) {
      s.tick++;
      s.time--;
      updateBot(a);
      assert.ok(Math.abs(Math.hypot(a.vx, a.vz) - expected) < 1e-6);
    }
    assert.ok(a.z < 18);
    const steps = botNoiseEvents.filter(n => n.actor === a.id && (n.id === 4 || n.id === 15));
    assert.equal(steps.length ? stepGain(a.id) : 0, gain);
    assert.equal(stepGain(p.id), 1);
  });
}

test("a close sound in front matters more than a distant, old or rear clue", () => {
  const risk = (z, age) => clueRisk({ x: 0, z: 0 }, 0, -1, { x: 0, z }, age, 4);
  assert.ok(risk(-24, 0) > 0);
  assert.ok(risk(-6, 0) > risk(-24, 0));
  assert.ok(risk(-6, 0) > risk(6, 0));
  assert.ok(risk(-6, 0) > risk(-6, 2));
  assert.equal(risk(-6, 4), 0);
});

test("combat overrides a walking teammate until contact breaks", t => {
  const a = course(t, movementTuning.walkSpeed);
  const enemy = actors[2];
  s.count = 3;
  Object.assign(enemy, { team: 2, hp: 100, safe: 0, x: 0, y: 0, z: 17 });
  Object.assign(a, { target: 2, strafeUntil: 30, reaction: 0, crouchUntil: 10 });
  s.tick = 1;
  updateBot(a);
  assert.equal(a.pace.mode, "run");
  assert.ok(Math.abs(Math.hypot(a.vx, a.vz) - movementTuning.runSpeed) < 1e-6);
  enemy.hp = 0;
  s.tick++;
  updateBot(a);
  assert.ok(Math.hypot(a.vx, a.vz) <= movementTuning.walkSpeed);
});
