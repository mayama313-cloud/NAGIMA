import test from "node:test";
import assert from "node:assert/strict";
import { actors, start, tick, state as s, c4Age, c4ExpansionTicks,
  c4MaxRadius, input, p } from "../src/game.ts";
import { actorRadius, mapInfo } from "../src/world.ts";

function setup(team = 1) {
  start(true, team);
  Object.assign(s, { planted: true, carrier: -1, buyTicks: 0, time: 1, bx: 0, bz: 3 });
  for (const a of actors) a.hp = 0;
  Object.assign(p, { hp: 100, armor: 100, x: 0, y: 0, z: 3, vy: 0, vx: 0, vz: 0 });
}

test("C4 kills on contact, including armored players and bots, without awarding a kill", () => {
  setup();
  Object.assign(actors[5], { hp: 100, x: 0, y: 0, z: 10 });
  s.bz = 10;
  tick();
  assert.equal(s.winner, 1);
  assert.equal(c4Age(), 0);
  const contact = Math.ceil((Math.hypot(p.x, p.z - s.bz) - actorRadius) * c4ExpansionTicks / c4MaxRadius);
  for (let i = 1; i < contact; i++) tick();
  assert.equal(p.hp, 100);
  tick();
  assert.equal(p.hp, 0);
  assert.equal(p.deaths, 1);
  assert.equal(p.kills, 0);
  assert.equal(p.diedLastRound, true);
  assert.equal(s.log.at(-1).weapon, "C4");
  for (let i = contact; i < c4ExpansionTicks; i++) tick();
  assert.equal(actors[5].hp, 0);
  assert.equal(p.deaths, 1);
});

test("C4 leaves distant survivors alive and resets next round", () => {
  setup();
  s.bz = -17;
  tick();
  for (let i = 0; i < c4ExpansionTicks; i++) tick();
  assert.equal(p.hp, 100);
  while (s.end) tick();
  assert.equal(c4Age(), -1);
});

test("a completed defuse on the final tick prevents the wave", () => {
  setup(2);
  p.use = 639;
  input.keys.add("KeyE");
  tick();
  input.keys.delete("KeyE");
  assert.equal(s.winner, 2);
  assert.equal(c4Age(), -1);
  assert.equal(p.hp, 100);
});

function plantedBot(team, time) {
  setup(3 - team);
  const { x, z } = mapInfo.sites[0];
  Object.assign(s, { count: 2, bx: x, bz: z, bombY: 0, site: 0, time });
  Object.assign(p, { x: 0, z: 18, safe: 5000 });
  return Object.assign(actors[1], {
    team, x, y: 0, z, hp: 100, safe: 0, nade: -1, switchTicks: 0,
    hasKit: team === 2, kitEquipped: false, use: 0,
    // Hold still until the escape decision so timing depends only on the route.
    blind: 5000,
  });
}

test("C4 retreat starts earlier for a longer route and clears the entire blast", () => {
  for (const close of [true, false]) {
    const bot = plantedBot(1, 8 * 128);
    if (!close) Object.assign(bot, { x: 2, z: -7.5 });
    let started;
    for (let i = 0; i < 8 * 128; i++) {
      tick();
      if (bot.vx || bot.vz) started ??= s.time / 128;
    }
    assert.ok(close ? started > 4 && started < 7 : started > 0 && started < 3);
    assert.ok(Math.hypot(bot.x - s.bx, bot.z - s.bz) > c4MaxRadius + actorRadius);
    assert.equal(c4Age(), 0);
    for (let i = 0; i < c4ExpansionTicks; i++) tick();
    assert.equal(bot.hp, 100);
  }
});

test("C4 retreat accounts for kit equip time and the last possible defuse tick", () => {
  const deadline = 16 + 5 * 128;
  for (const remaining of [deadline, deadline - 1]) {
    const bot = plantedBot(2, remaining);
    tick();
    assert.equal(bot.kitEquipped, remaining === deadline);
    assert.equal(!!(bot.vx || bot.vz), remaining < deadline);
    for (let i = 1; i < remaining + c4ExpansionTicks; i++) tick();
    assert.equal(s.winner, remaining === deadline ? 2 : 1);
    assert.equal(bot.hp, 100);
  }
});

test("C4 retreat preserves a defuse already on track to finish at zero", () => {
  const bot = plantedBot(2, 100);
  Object.assign(bot, { kitEquipped: true, use: 540 });
  for (let i = 0; i < 100; i++) tick();
  assert.equal(s.winner, 2);
  assert.equal(c4Age(), -1);
});
