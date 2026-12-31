import test from "node:test";
import assert from "node:assert/strict";
import { actors, adr, p, start, state } from "../src/game.ts";
import { formatKd, sortByKills } from "../src/scoreboard.ts";

test("normal match ADR counts damage exactly once, including the final round", () => {
  start(true, 2);
  state.round = 21;
  Object.assign(p, { damageDealt: 2100, kills: 24, deaths: 8 });
  p.roundDamage[1] = 1900;
  p.roundDamage[21] = 200;
  assert.equal(adr(p), 100);
  assert.equal(formatKd(p), "3.00");
});

test("the scoreboard sorts by kills, then ADR and K/D, including zero deaths", () => {
  start(true, 1);
  const rows = actors.slice(0, 4);
  for (const a of rows) Object.assign(a, { kills: 5, deaths: 2, damageDealt: 100 });
  rows[1].kills++;
  rows[2].deaths = 0;
  rows[3].damageDealt++;
  assert.equal(formatKd(rows[2]), "5.00");
  assert.deepEqual(sortByKills(rows).map(a => a.id), [1, 3, 2, 0]);
});
