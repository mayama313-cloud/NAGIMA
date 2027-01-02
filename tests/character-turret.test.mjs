import test from "node:test";
import assert from "node:assert/strict";
import { actors, p, state, start, hitActor, tick, updateBot, botDifficulty, setBotDifficulty } from "../src/game.ts";
import { nades, makeNade, TURRET, zones, SMOKE } from "../src/grenade.ts";

for (const eye of [1.6, 1.07]) for (const yaw of [0, Math.PI / 2, 2.3]) {
  test(`head and arm edges at eye ${eye}, yaw ${yaw}`, () => {
    const actor = { x: 0, y: 0, z: 0, yaw, eye, step: 0, vx: 0, vz: 0 };
    function shot(x, y) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const hit = hitActor(x*c + 3*s, y + eye - 1.6, x*s - 3*c, -s, 0, c, actor);
      return !Number.isFinite(hit.dist) ? "miss" : hit.head ? "head" : "body";
    }
    assert.equal(shot(0.109, 1.6), "head");
    assert.equal(shot(0.111, 1.6), "miss");
    assert.equal(shot(0.12, 1.68), "head");
    assert.equal(shot(0, 1.7), "miss");
    for (const side of [-1, 1]) {
      assert.equal(shot(side * 0.259, 1.2), "body");
      assert.equal(shot(side * 0.261, 1.2), "miss");
      assert.equal(shot(side * 0.24, 1.261), "miss");
    }
  });
}

function setup(t, gun = 0) {
  t.mock.method(Math, "random", () => 0.5);
  const previous = botDifficulty;
  t.after(() => {
    setBotDifficulty(previous);
    nades.length = zones.length = 0;
  });
  setBotDifficulty(5);
  start(false, 1);
  state.count = 2;
  const bot = actors[1];
  Object.assign(p, { x: -4, y: 0, z: 10, safe: 0 });
  Object.assign(bot, { x: -4, y: 0, z: 7, yaw: 0, pitch: 0, safe: 0, gun, primaryGun: gun, cool: 0 });
  bot.ammo[gun] = 10;
  const turret = makeNade(TURRET, p.id, p.team, -4, 0.08, 3, 0, 0, 0);
  turret.stuck = true;
  nades.push(turret);
  return { bot, turret };
}

for (const [gun, shots] of [[0, 5], [1, 1], [8, 1]]) {
  test(`gun ${gun} destroys a visible hostile turret in ${shots} shots`, t => {
    const { bot, turret } = setup(t, gun);
    for (let i = 0; i < 384 && !turret.dud; i++) tick();
    assert.equal(turret.dud, true);
    assert.equal(bot.ammo[gun], 10 - shots);
  });
}

test("a visible enemy takes priority during turret fire", t => {
  const { bot, turret } = setup(t);
  for (let i = 0; i < 128 && !turret.vy; i++) tick();
  assert.equal(turret.vy, 1);
  Object.assign(p, { x: -3, z: 2, safe: 0 });
  tick();
  assert.equal(bot.target, p.id);
  for (let i = 0; i < 256 && p.hp === 100; i++) tick();
  assert.ok(p.hp < 100);
  assert.equal(turret.vy, 1);
});

test("arm extends forward from the vest in a side view", () => {
  const actor = { x: 0, y: 0, z: 0, yaw: 0, eye: 1.6 };
  const side = z => hitActor(-3, 1.2, z, 1, 0, 0, actor);
  assert.equal(side(-0.449).head, false);
  assert.equal(side(-0.451).dist, Infinity);
  assert.equal(side(0.16).dist, Infinity);
});

for (const reason of ["friendly", "smoke", "airborne", "broken", "wall"]) {
  test("bot ignores turret when " + reason, t => {
    const { bot, turret } = setup(t);
    if (reason === "friendly") turret.team = bot.team;
    if (reason === "airborne") turret.stuck = false;
    if (reason === "broken") turret.dud = true;
    if (reason === "smoke") zones.push({ type: SMOKE, x: -4, y: 0, z: 5, age: 256, life: 1500, r: 3 });
    const wall = reason === "wall";
    if (wall) Object.assign(turret, { x: 0, z: 6 });
    for (let i = 0; i < 64; i++) {
      state.tick++;
      Object.assign(bot, { x: wall ? 0 : -4, z: wall ? 10 : 7, yaw: 0, pitch: Math.atan2(-1.27, 4) });
      updateBot(bot);
    }
    assert.equal(bot.ammo[0], 10);
  });
}
