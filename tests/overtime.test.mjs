import test from "node:test";
import assert from "node:assert/strict";
import { actors, p, start, state as s, tick, vote, DRAW, input } from "../src/game.ts";
import { awardDraw, readRank, RankedMatch } from "../src/ranked.ts";

function finishRound(ct = true) {
  s.buyTicks = 0;
  s.time = 1;
  if (!ct) for (const a of actors) if (a.team === 2) a.hp = 0;
  tick();
  assert.equal(s.winner, ct ? 2 : 1);
  s.end = 1;
  tick();
}
function tie() {
  Object.assign(s, { round: 24, t: 12, ct: 11 });
  finishRound();
  assert.equal(s.voteMs, 15000);
}
test("regulation still starts at 1500, swaps at 13 and ends at 13-11", () => {
  start(true, 1);
  assert.equal(p.cash, 1500);
  Object.assign(s, { round: 12, t: 6, ct: 5 });
  finishRound();
  assert.deepEqual([s.round, p.team, p.cash], [13, 2, 1500]);
  Object.assign(s, { round: 24, t: 11, ct: 12 });
  finishRound();
  assert.deepEqual([s.ct, s.t, s.matchWinner, s.voteMs], [13, 11, 2, 0]);
});
test("late draw vote cannot override the deadline", () => {
  start(true, 1);
  tie();
  s.voteDeadline = Date.now() - 1;
  vote(0, 24, true);
  assert.deepEqual([s.round, s.matchWinner, p.cash], [25, 0, 2000]);
});
test("12-12 freezes play, ignores bots and accepts one human draw vote", () => {
  start(true, 1);
  tie();
  const frozen = [s.tick, s.time, s.round, p.cash];
  vote(1, 24, false);
  for (let i = 0; i < 128; i++) tick();
  assert.deepEqual([s.tick, s.time, s.round, p.cash], frozen);
  vote(0, 24, true);
  assert.equal(s.matchWinner, DRAW);
});
test("two full OTs, uncapped carry, swap and votes at 15-15 and 18-18", () => {
  start(true, 1);
  tie();
  for (const base of [24, 30]) {
    const team = p.team;
    vote(0, base, false);
    for (let i = 0; i < 6; i++) {
      assert.equal(s.round, base + i + 1);
      assert.equal(p.team, i < 3 ? team : 3 - team);
      assert.equal(p.cash, [2000, 6000, 12000][i % 3]);
      if (i % 3 === 0) assert.ok(actors.every(a => a.roundStartCash === 2000));
      finishRound();
    }
    assert.deepEqual([s.t, s.ct, s.voteMs], [(base+6)/2, (base+6)/2, 15000]);
  }
  vote(0, 36, true);
  assert.equal(s.matchWinner, DRAW);
});
test("OT plays all six even if one team wins all six", () => {
  start(true, 1);
  tie();
  vote(0, 24, false);
  for (let i = 0; i < 6; i++) {
    assert.equal(s.matchWinner, 0);
    if (!i) p.cash = 100000;
    if (i === 1) assert.equal(p.cash, 104000);
    finishRound(i < 3);
  }
  assert.deepEqual([s.t, s.ct, s.matchWinner, s.voteMs], [18, 12, 1, 0]);
});
test("OT kill adds 1000", () => {
  start(true, 1);
  tie();
  vote(0, 24, false);
  s.buyTicks = 0;
  Object.assign(p, { gun: 0, primaryGun: 0, cool: 0, switchTicks: 0, yaw: 0, pitch: 0 });
  Object.assign(actors[5], { x: p.x, y: p.y, z: p.z - 1, hp: 1, armor: 0, safe: 0 });
  input.shot = true;
  tick();
  assert.equal(p.cash, 3000);
});
test("ranked OT save and resume, draw gives exactly 5 RP per profile", t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => prior ? Object.defineProperty(globalThis, "localStorage", prior) : delete globalThis.localStorage);
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k),
  }});
  const match = new RankedMatch(readRank());
  match.begin(readRank());
  tie();
  vote(0, 24, false);
  for (let i = 0; i < 6; i++) finishRound();
  match.save();
  const resumed = new RankedMatch(readRank());
  assert.equal(resumed.begin(readRank()), undefined);
  vote(0, 30, true);
  assert.equal(resumed.finish().after, 5);
  for (const rp of [98, 700]) {
    data.set("nagima.ranked", JSON.stringify({ rp }));
    awardDraw();
    assert.equal(readRank().rp, rp + 5);
  }
});
