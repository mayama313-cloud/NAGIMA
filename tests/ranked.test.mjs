import test from "node:test";
import assert from "node:assert/strict";
import {
  applyChange, rankAt, rollBots, strengthGap, points, readRank, RankedMatch, selectMap,
} from "../src/ranked.ts";
import { p, state, actors, tick, start, adr, botStats } from "../src/game.ts";
import { mapId, mapNames, walls, drill, brokenList } from "../src/world.ts";
import { makeNade, nades, FRAG } from "../src/grenade.ts";
import { setupTitle, inArena, showResult } from "../src/rankUI.ts";

test("new ranked games draw from four maps and existing school saves still resume", () => {
  const data = { rp: 0, protectedLoss: false };
  const draws = [0, 0.25, 0.5, 0.75, 0.999999];
  assert.deepEqual(draws.map(n => selectMap(data, () => n)),
    ["ascent", "sapporo", "okinawa", "egypt", "egypt"]);
  assert.equal(selectMap({ ...data, active: { id: "old", map: "school" } }), "school");
});

test("rank boundaries, protection, promotion and floor", () => {
  const names = ["ブロンズ", "シルバー", "ゴールド", "エメラルド", "アクアマリン", "ルビー", "カナ"];
  for (const [i, rp] of [0, 100, 200, 300, 450, 600, 700].entries()) {
    assert.equal(rankAt(rp).name, names[i]);
    if (!i) continue;
    assert.equal(rankAt(rp - 1).name, names[i - 1]);
    const held = applyChange({ rp: rp + 3, protectedLoss: false }, -30);
    assert.deepEqual(held, { rp, protectedLoss: true });
    assert.equal(applyChange(held, -20).rp, rp - 20);
    assert.equal(applyChange(held, 12).protectedLoss, false);
  }
  assert.equal(applyChange({ rp: 2, protectedLoss: false }, -30).rp, 0);
  assert.equal(rankAt(375).progress, 0.5);
  assert.equal(rankAt(750).progress, 1);
});

test("ranked bot levels interpolate between RP targets and keep rising above 700", () => {
  for (const [rp, expected] of [
    [0, 2], [150, 3], [300, 4], [400, 5.25], [500, 6.5],
    [550, 7.25], [600, 8], [650, 8.5], [700, 9], [800, 9.5], [1000, 9.75],
  ]) {
    let sum = 0;
    for (let i = 0; i < 400; i++)
      sum += rollBots(rp, () => (i + 0.5) / 400)[0].tracking;
    assert.equal(sum / 400, expected, `RP ${rp}`);
  }
});

test("nine independent profiles, mirrored team correction and performance priorities", () => {
  let count = 0;
  const bots = rollBots(350, () => (count++ % 100) / 100);
  assert.equal(count, 9 * botStats.length);
  assert.ok(new Set(Object.values(bots[0])).size > 1);
  assert.equal(rollBots(0, () => 0.6)[0].tracking, 2);
  assert.equal(rollBots(700, () => 0.6)[0].tracking, 9);
  const weak = rollBots(0, () => 0);
  const strong = rollBots(700, () => 0.999);
  assert.equal(strengthGap([...weak.slice(0, 4), ...strong.slice(4)]), 9);
  assert.equal(strengthGap([...strong.slice(0, 4), ...weak.slice(4)]), -9);
  for (const won of [true, false]) {
    const score = (gap, k = 12, d = 12, a = 80) => points(won, gap, k, d, a, 13, 7);
    assert.ok(score(-0.2) < score(0) && score(0) < score(0.2));
    assert.equal(score(0, 24, 24) - score(0), 6);
    assert.equal(score(0, 12, 6) - score(0), 3);
    assert.equal(score(0, 12, 12, 160) - score(0), 1);
  }
  assert.equal(points(false, -5, 0, 22, 0, 9, 13), -30);
});

test("round margin applies only to wins and caps at six on either side", () => {
  for (const [lost, bonus] of [[12, 0], [11, 0], [10, 1], [6, 5], [5, 6], [3, 6], [0, 6]]) {
    for (const [t, ct] of [[13, lost], [lost, 13]]) {
      assert.equal(points(true, 0, 0, 10, 80, t, ct), 22 - 9 + bonus);
      assert.equal(points(false, 0, 0, 10, 80, t, ct), -29);
    }
  }
});

test("ranked examples and equal performance over different match lengths", () => {
  assert.equal(points(true, 0, 14, 14, 80, 13, 11), 22);
  assert.equal(points(true, 0, 20, 6, 160, 13, 3), 38);
  assert.equal(points(false, 0, 14, 14, 80, 11, 13), -20);
  assert.equal(points(false, 0, 5, 14, 40, 3, 13), -25);
  // Same rates across 16, 20 and 24 rounds. Extra rounds only reduce the win bonus.
  for (const [rounds, bonus] of [[16, 6], [20, 4], [24, 0]]) {
    const score = won => points(won, 0, rounds / 2, rounds / 2, 80, 13, rounds - 13);
    assert.equal(score(true), 21 + bonus);
    assert.equal(score(false), -21);
  }
});

test("resume bomb state, finish once, rematch and penalize a broken save", t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
    start(false, 1);
  });
  assert.equal(readRank().rp, 0);
  assert.ok(Object.hasOwn(mapNames, selectMap(readRank())));
  const begin = () => {
    const session = new RankedMatch(readRank());
    assert.equal(session.begin(readRank()), undefined);
    return session;
  };
  const first = begin();
  assert.equal(state.bomb, true);
  assert.equal(selectMap(readRank()), mapId);
  for (let i = 0; i < 128; i++) tick();
  Object.assign(state, { t: 4, ct: 2, round: 7, planted: true, carrier: -1, time: 2400, buyTicks: 0 });
  Object.assign(p, { hp: 37, damageDealt: 700, cash: 1900 });
  p.roundDamage[7] = 120;
  p.ammo[2] = 2;
  actors[3].hp = 0;
  nades.push(makeNade(FRAG, 0, p.team, p.x, p.y + 1, p.z, 0, 0, 4));
  const wall = walls.find(w => w.material.soft && !w.material.armored);
  drill(wall.x, 0.5, wall.z, 1, 0, 0, 1);
  const holes = [...brokenList];
  assert.ok(holes.length);
  first.save();
  start(false, 1);
  const resumed = begin();
  assert.deepEqual(resumed.bots, first.bots);
  assert.deepEqual([state.t, state.ct, state.round, state.time, state.planted], [4, 2, 7, 2400, true]);
  assert.deepEqual([p.hp, p.cash, p.ammo[2], actors[3].hp, adr(p)], [37, 1900, 2, 0, 100]);
  assert.ok(p.ammo instanceof Int16Array && actors[1].nadeSeen instanceof Map);
  assert.equal(nades.length, 1);
  assert.deepEqual(brokenList, holes);
  tick();
  state.matchWinner = p.team;
  Object.assign(state, { t: 13, ct: 3, round: 16 });
  const result = resumed.finish();
  assert.ok(result.after > 0);
  assert.equal(result.roundBonus, 6);
  assert.equal(result.after, points(true, strengthGap(resumed.bots), p.kills, p.deaths, adr(p), 13, 3));
  assert.equal(readRank().rp, result.after);
  assert.throws(() => first.finish());
  store.set("nagima.ranked", JSON.stringify({ rp: 155, protectedLoss: false }));
  begin();
  assert.equal(state.round, 1);
  store.set("nagima.ranked.match", "{");
  const broken = new RankedMatch(readRank());
  assert.equal(broken.begin(readRank()).penalty, true);
  assert.equal(readRank().rp, 125);
  assert.equal(readRank().active, undefined);
  assert.throws(() => broken.finish(true));
});

test("result animates from old RP, then the same title can open a fresh arena", t => {
  const elements = {}, events = {}, frames = [];
  const el = id => elements[id] ??= { style: {}, focus() {} };
  const created = [];
  const mocks = {
    document: {
      getElementById: el,
      querySelector: el,
      body: { append: frame => created.push(frame) },
      createElement: () => ({ contentWindow: {}, remove() { this.removed = true; } }),
    },
    location: { pathname: "/", origin: "https://example.test" },
    localStorage: { getItem: () => null },
    window: { addEventListener: (key, fn) => events[key] = fn },
    requestAnimationFrame: fn => frames.push(fn),
  };
  for (const [key, value] of Object.entries(mocks)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  setupTitle(() => {});
  for (const [before, after, from, to] of [[85, 116, 85, 16], [116, 101, 16, 1]]) {
    el("ranked").onclick();
    assert.ok(inArena());
    const frame = created.at(-1);
    assert.match(frame.src, /ranked=1&arena=/);
    showResult({ before, after, won: after > before, roundBonus: after > before ? 6 : 0 });
    assert.equal(el("rankDetail").textContent.includes("ラウンド差ボーナス +6 RP"), after > before);
    assert.equal(el("rankFill").style.width, from + "%");
    frames.shift()(performance.now() + 2000);
    assert.equal(el("rankFill").style.width, to + "%");
    events.message({ source: frame.contentWindow, origin: location.origin, data: "rankExit" });
    assert.ok(frame.removed && !inArena());
  }
  assert.notEqual(created[0], created[1]);
});
