import test from "node:test";
import assert from "node:assert/strict";
import {
  actors, botDifficulty, dt, input, isBotScoped, p, setBotDifficulty, start,
  state as s, tick, updateBot, viewActor,
} from "../src/game.ts";

function recovery(t) {
  const level = botDifficulty;
  t.after(() => setBotDifficulty(level));
  setBotDifficulty(3);
  start(true, 2);
  t.mock.method(Math, "random", () => 0.65);
  for (const a of actors.slice(2)) a.hp = 0;
  Object.assign(s, { count: 2, buyTicks: 0, site: 1, carrier: -1, bx: 9, bz: 19 });
  Object.assign(p, { x: 0, z: -19, y: 0, safe: 0, hp: 500, gun: 2 });
  return Object.assign(actors[1], {
    x: 0, z: 19, y: 0, yaw: 0, pitch: 0, team: 1, gun: 0, primaryGun: 0,
    hp: 100, armor: 0, nade: -1, switchTicks: 0,
  });
}

test("recovery moves right toward the spike while covering a sound to the left", t => {
  const bot = recovery(t);
  Object.assign(bot, { heardUntil: 500, heardX: -6, heardZ: 19 });
  for (let i = 0; i < 50; i++) tick();
  assert.ok(bot.x > 1 && bot.yaw < -0.8);
  assert.ok(Math.abs(bot.pitch) < 0.15);
  for (let i = 0; i < 300 && s.carrier < 0; i++) tick();
  assert.equal(s.carrier, bot.id);
});

test("recovery detects a visible enemy between scans, fires, then resumes picking up", t => {
  const bot = recovery(t);
  p.z = 16.5;
  tick();
  assert.equal(bot.target, p.id);
  for (let i = 0; i < 100 && p.hp === 500; i++) tick();
  assert.ok(p.hp < 500 && bot.ammo[0] < 30);
  assert.equal(s.carrier, -1);
  p.z = -19;
  for (let i = 0; i < 300 && s.carrier < 0; i++) tick();
  assert.equal(s.carrier, bot.id);
});

test("a shot from behind interrupts recovery and the bot turns to return fire", t => {
  const bot = recovery(t);
  bot.z = 16.5;
  Object.assign(p, { z: 19, yaw: 0, pitch: -0.1 });
  input.shot = true;
  tick();
  assert.ok(bot.hp < 100);
  assert.equal(bot.target, -1);
  for (let i = 0; i < 200 && p.hp === 500; i++) tick();
  assert.ok(p.hp < 500);
  assert.equal(bot.target, p.id);
  assert.equal(s.carrier, -1);
});

function encounter(t, gun, roll, spectate = false) {
  const level = botDifficulty;
  t.after(() => setBotDifficulty(level));
  setBotDifficulty(5);
  start(spectate, spectate ? 2 : 1);
  t.mock.method(Math, "random", () => roll);
  s.buyTicks = 0;
  s.count = spectate ? 3 : 2;
  const bot = actors[1], enemy = spectate ? actors[2] : p;
  if (spectate) Object.assign(p, { hp: 0, dead: 1, team: 2 });
  Object.assign(enemy, {
    x: 0, y: 0, z: 17, hp: 10000, team: 1, safe: 0, blind: 1000,
    vx: 0, vy: 0, vz: 0, eye: 1.6,
  });
  Object.assign(bot, {
    x: 0, y: 0, z: 19, yaw: 0, pitch: 0, team: 2, gun, nade: -1, safe: 0,
  });
  return { bot, enemy };
}

test("spectating a defender releases zoom after losing sight or firing", t => {
  const { bot, enemy } = encounter(t, 1, 0.7, true);
  bot.ammo[1] = 5;
  s.carrier = enemy.id;
  for (let i = 0; i < 100 && !s.zoom; i++) {
    bot.reaction = 10;
    tick();
  }
  assert.equal(viewActor(), bot);
  assert.equal(s.zoom, 1);
  assert.ok(isBotScoped(bot));
  enemy.z = 21;
  for (let i = 0; i < 40; i++) tick();
  assert.equal(s.zoom, 0);
  assert.equal(bot.sniperScopeTarget, -1);
  Object.assign(bot, { x: 0, z: 19, yaw: 0 });
  enemy.z = 17;
  for (let i = 0; i < 160 && bot.ammo[1] === 5; i++) tick();
  assert.equal(bot.ammo[1], 4);
  assert.equal(s.zoom, 0);
  assert.equal(bot.sniperScopeTarget, -1);
});

test("alternating high and low navigation targets do not snap the view", t => {
  const { bot, enemy } = encounter(t, 0, 0.7);
  enemy.hp = 0;
  bot.preAimUntil = s.tick + 100;
  for (let i = 0; i < 32; i++) {
    bot.preAim = { x: 0, z: i % 2 ? 17 : 12 };
    const pitch = bot.pitch;
    s.tick++;
    updateBot(bot);
    assert.ok(Math.abs(bot.pitch - pitch) <= 0.85 * dt);
  }
  assert.ok(Math.abs(bot.pitch) < 0.02);
});

for (const [gun, interval] of [[0, 13], [5, 11]]) {
  test(`rifle ${gun} fires a sustained crouched burst before stepping`, t => {
    const { bot } = encounter(t, gun, 0.35);
    const times = [];
    for (let i = 0; i < 180; i++) {
      const before = bot.ammo[gun];
      tick();
      if (bot.ammo[gun] < before) {
        assert.ok(bot.eye < 1.16);
        if (times.length) assert.equal(i - times.at(-1), interval);
        times.push(i);
        if (bot.strafeUntil > s.tick) break;
      }
    }
    assert.equal(times.length, 6);
  });
}

test("a pistol prefers a single shot and step for the same roll", t => {
  const { bot } = encounter(t, 2, 0.35);
  const ammo = bot.ammo[2];
  for (let i = 0; i < 120 && bot.ammo[2] === ammo; i++) tick();
  assert.equal(bot.ammo[2], ammo - 1);
  assert.ok(bot.eye > 1.5 && bot.strafeUntil > s.tick);
  tick();
  assert.ok(Math.abs(bot.vx) > 0);
});
