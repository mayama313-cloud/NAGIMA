import test from "node:test";
import assert from "node:assert/strict";
import { actors, start, tick, state as s, c4Age, c4ExpansionTicks,
  c4MaxRadius, input, p } from "../src/game.ts";
import { actorRadius } from "../src/world.ts";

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
