import test from "node:test";
import assert from "node:assert/strict";
import { actors, p, start, state as s, updateBot, botDifficulty, setBotDifficulty, seesThreat } from "../src/game.ts";
import { nades, HOLE_CHARGE, REMOTE, FRAG, FLASH, SMOKE, MOLOTOV, predictNade } from "../src/grenade.ts";
import { grenadeTarget } from "../src/botGrenades.ts";

function setup(t, roll = 0.25) {
  const level = botDifficulty;
  t.after(() => setBotDifficulty(level));
  setBotDifficulty(6);
  t.mock.method(Math, "random", () => roll);
}

function scenario(type, distance = 10) {
  start(false, 1);
  s.count = 2;
  s.tick = 31;
  p.hp = 0;
  return Object.assign(actors[1], {
    team: 2, x: 0, y: 0, z: 19, yaw: -Math.PI / 2, pitch: 0, safe: 0,
    nade: type, switchTicks: 0, heardTick: 30, heardUntil: 200, heardX: -distance, heardZ: 19,
  });
}

test("bots retain charge range, charge delay and remote trajectory", t => {
  setup(t);
  for (const distance of [4, 8, 10, 12, 14, 16, 18, 20, 22, 24]) {
    const bot = scenario(HOLE_CHARGE, distance);
    updateBot(bot);
    assert.equal(bot.chargeTicks, distance <= 10 ? 78 : 0);
    const remote = scenario(REMOTE, distance);
    updateBot(remote);
    assert.equal(remote.nadeCooldown, distance >= 7 && distance <= 22 ? 415 : 0);
    const pitch = new Map([[8, 0.22], [10, 0.42], [12, 0.67]]).get(distance);
    assert.equal(nades.length, pitch ? 1 : 0);
    if (pitch) assert.ok(Math.abs(nades[0].vy - Math.sin(pitch) * 10.2) < 1e-8);
  }
});

function approach(type) {
  const bot = scenario(type);
  s.tick = 25;
  bot.vx = -3;
  bot.nadeSound = { kind: "sound", tick: 21, x: -10, z: 19 };
  return bot;
}

test("all four throws predict actual travel with momentum and watch the landing area", t => {
  setup(t, 0.2);
  for (const type of [FLASH, FRAG, SMOKE, MOLOTOV]) {
    const bot = approach(type);
    updateBot(bot);
    assert.equal(nades[0]?.type, type);
    assert.deepEqual(bot.throwWatch.land, predictNade(nades[0], 1 / 128));
    assert.ok(bot.throwWatch.until > bot.throwWatch.burst);
  }
});

test("unseen movement does not change a throw, and fresh visual contact cancels it", t => {
  setup(t, 0.2);
  const locations = [];
  for (const x of [5, 12, -2]) {
    const bot = approach(FRAG);
    Object.assign(p, { team: 1, hp: 100, x, y: 0, z: 19, safe: 0 });
    assert.equal(seesThreat(bot), x < 0);
    updateBot(bot);
    if (x < 0) assert.equal(nades.length, 0);
    else locations.push(bot.throwWatch.land);
  }
  assert.deepEqual(locations[0], locations[1]);
});

test("expired sound, stationary flash and overlapping allied throw are rejected", t => {
  setup(t, 0.2);
  const stale = approach(FRAG);
  stale.nadeSound.tick -= 512;
  updateBot(stale);
  assert.equal(nades.length, 0);
  const flash = approach(FLASH);
  flash.vx = 0;
  updateBot(flash);
  assert.equal(nades.length, 0);
  const bot = approach(FRAG);
  p.team = bot.team;
  p.throwWatch = { tick: 20, x: -10, z: 19, land: { x: -9, z: 19 } };
  updateBot(bot);
  assert.equal(nades.length, 0);
});

test("reserve for late play unless a bomb cue warrants an immediate throw", t => {
  setup(t, 0.2);
  for (const [time, kind, expected] of [[95, "sound", 0], [65, "sound", 1], [95, "objective", 1]]) {
    const bot = approach(FRAG);
    Object.assign(s, { bomb: true, time: time * 128, carrier: 0 });
    bot.reserveNade = true;
    bot.nadeSound.kind = kind;
    updateBot(bot);
    assert.equal(nades.length, expected);
  }
});

test("high skill narrows prediction error without eliminating it; aging increases it", t => {
  setup(t, 0.2);
  const bot = approach(MOLOTOV);
  const clue = { ...bot.nadeSound, kind: "objective" };
  const error = (age, skill) => {
    const goal = grenadeTarget(bot, clue, age, skill);
    return Math.hypot(goal.x - clue.x, goal.z - clue.z);
  };
  assert.ok(error(0, 1) > 0 && error(0, 1) < error(0, 0));
  assert.ok(error(0, 1) < error(2, 1));
});
