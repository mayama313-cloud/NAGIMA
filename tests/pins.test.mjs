import test from "node:test";
import assert from "node:assert/strict";
import {
  actors, addMapPing, botDifficulty, mapPings, p, setBotDifficulty, start, state, tick, updateBot
} from "../src/game.ts";

function setup(level) {
  setBotDifficulty(level);
  start(true, 1);
  Object.assign(state, { tick: 300, count: 4, buyTicks: 0, carrier: 0 });
  Object.assign(p, { team: 1, x: -4.5, z: -1 });
  for (const [i, z] of [[1, 10], [2, 5], [3, 0]]) {
    Object.assign(actors[i], { team: i === 3 ? 2 : 1, x: -4.5, y: 0, z, yaw: 0, pitch: 0,
      safe: 0, gun: 0, primaryGun: 0, nade: -1, hp: 100, switchTicks: 0 });
  }
  actors[3].safe = 1000;
  return actors[2];
}

for (const level of [1, 10]) {
  test("go orders preserve scanning and alert pre-aim at level " + level, t => {
    const old = botDifficulty;
    t.after(() => setBotDifficulty(old));
    const bot = setup(level);
    const go = addMapPing("go", -4.5, -1);
    assert.equal(go.bot, bot.id);
    const alert = addMapPing("alert", -4.5, 9);
    updateBot(bot);
    assert.ok(bot.z < 5);
    assert.deepEqual(bot.preAim, alert.goal);
    assert.equal(bot.target, -1);
    assert.equal(go.bot, bot.id);
    actors[3].safe = 0;
    for (let i = 0; i < 40 && bot.target < 0; i++) {
      state.tick++;
      updateBot(bot);
    }
    assert.equal(bot.target, 3);
    actors[3].hp = 0;
    // The recipient slows down within five metres of the stationary caller.
    for (let i = 0; i < 4 * 128 && go.bot !== undefined; i++) {
      state.tick++;
      updateBot(bot);
    }
    assert.ok(Math.hypot(bot.x - p.x, bot.z - p.z) < 0.9);
    assert.equal(go.bot, undefined);
  });
}

test("a downed responder is replaced and pins clear at victory", t => {
  const old = botDifficulty;
  t.after(() => setBotDifficulty(old));
  const bot = setup(1);
  const go = addMapPing("go", -4.5, 1);
  assert.equal(go.bot, 2);
  bot.hp = 0;
  updateBot(actors[1]);
  assert.equal(go.bot, 1);
  addMapPing("alert", -4.5, 9);
  for (const a of actors) if (a.team === 2) a.hp = 0;
  tick();
  assert.ok(state.end);
  assert.equal(mapPings.length, 0);
  addMapPing("go", -4.5, 1);
  assert.equal(mapPings.length, 0);
});
