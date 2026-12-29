import test from "node:test";
import assert from "node:assert/strict";
import { loads, buildLoads } from "../src/loads.ts";
import { RankedMatch, readRank } from "../src/ranked.ts";
import {
  actors, p, start, state, buyWeapon, buyNade, buyArmor, buyBruteArmor, buyCrackArmor,
  botBuy, loadAllows,
} from "../src/game.ts";

test("ranked load selection, duplicate choices, purchase checks and resume", t => {
  const storage = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  } });
  const original = loads.splice(0, loads.length, ...buildLoads({
    a: ["M4A1", "アーマー", "フラッシュ"],
    b: ["AWP", "ブルートアーマー", "フラグ"],
  }, ["Pistol"]));
  assert.deepEqual(loads[0].weapons, [2, 5]);
  t.after(() => {
    loads.splice(0, loads.length, ...original);
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
    start(false, 1);
  });
  t.mock.method(Math, "random", () => 0.25);
  function begin() {
    const data = readRank();
    const match = new RankedMatch(data);
    assert.equal(match.begin(data), undefined);
    return match;
  }
  const session = begin();
  assert.ok(actors.every(a => a.roundStartCash === 1500));
  assert.ok(actors.slice(1).every(a => a.cash < a.roundStartCash));
  assert.equal(p.loadId, "");
  assert.equal(buyNade(0), false);
  assert.ok(actors.slice(1).every(a => a.loadId === "a"));
  assert.equal(session.selectLoad("unknown"), false);
  assert.equal(session.selectLoad("a"), true);
  assert.equal(session.selectLoad("b"), false);
  p.cash = 20000;
  assert.equal(buyWeapon(1), false);
  assert.equal(buyNade(1), false);
  assert.equal(buyBruteArmor(), false);
  assert.equal(buyCrackArmor(), false);
  assert.equal(p.cash, 20000);
  assert.equal(buyWeapon(5), true);
  assert.equal(buyArmor(), true);
  assert.equal(buyNade(0), true);
  const bot = actors[1];
  bot.cash = 20000;
  botBuy(bot);
  assert.deepEqual([bot.primaryGun, bot.sideGun, bot.armor, bot.nade], [5, 2, 50, 0]);
  session.save();
  start(false, 1);
  const resumed = begin();
  assert.ok(actors.every(a => a.roundStartCash === 1500));
  assert.ok(actors.every(a => a.loadId === "a"));
  assert.equal(resumed.selectLoad("b"), false);
  assert.equal(state.round, 1);
  for (const bomb of [true, false]) {
    start(bomb, 1);
    assert.ok(actors.every(a => a.loadId === null));
    assert.equal(loadAllows(p, "weapons", 1), true);
  }
});
