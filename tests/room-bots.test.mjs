import assert from "node:assert/strict";
import test from "node:test";
import { rollRoomBots, roomAverage } from "../server/botLevels.mjs";
import {
  actors, botStats, levelOf, maxBotLevel, network, start, state, tick,
} from "../src/game.ts";

test("each team independently draws four levels with the exact selected average", () => {
  for (let average = 1; average <= maxBotLevel; average++) {
    const unique = new Set();
    for (let i = 0; i < 1000; i++) {
      const draws = [(i + 0.5) / 1000, (999.5 - i) / 1000];
      const rolls = rollRoomBots(average, ["spread"], () => draws.shift());
      assert.equal(rolls[4], undefined);
      assert.equal(draws.length, 0);
      for (const first of [0, 5]) {
        const team = rolls.slice(first, first + 4).map(bot => bot.spread);
        assert.ok(team.every(n => Number.isInteger(n) && n >= 1 && n <= maxBotLevel));
        assert.equal(team.reduce((x, y) => x + y) / 4, average);
        if (average > 1 && average < maxBotLevel) assert.ok(new Set(team).size > 1);
        unique.add(team.join(","));
      }
    }
    assert.equal(unique.size > 1, average > 1 && average < maxBotLevel);
  }
});

test("both human seats are skipped and all bot stats survive side changes", t => {
  const previous = network.active;
  t.after(() => { network.active = previous; start(false, 1); });
  network.active = true;
  const draws = [0, 0.999];
  const rolls = rollRoomBots(6, botStats, () => draws.shift());
  start(true, 1, rolls);
  const levels = () => actors.map(a => levelOf(a, "spread"));
  const initial = levels();
  assert.notDeepEqual(initial.slice(1, 5), initial.slice(6));
  for (const a of actors) {
    if (a.id % 5 === 0) continue;
    for (const key of botStats) assert.equal(levelOf(a, key), rolls[a.id - 1].spread);
  }
  for (const round of [12, 27]) {
    Object.assign(state, { round, end: 1 });
    tick();
    assert.deepEqual(levels(), initial);
    for (const side of [1, 2]) {
      const team = actors.filter(a => a.team === side && a.id % 5);
      assert.equal(team.length, 4);
      assert.equal(team.reduce((total, a) => total + levelOf(a, "spread"), 0), 24);
    }
  }
});

test("room average defaults to 3 on missing or invalid input", () => {
  for (const value of [null, undefined, "", "foo", "0", "4.5", "11"])
    assert.equal(roomAverage(value), 3);
  assert.equal(roomAverage("10"), 10);
});
