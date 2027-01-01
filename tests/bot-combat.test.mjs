import { mapInfo } from "../src/world.ts";
import { sees } from "../src/tactics.ts";
import { zones, SMOKE } from "../src/grenade.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  actors, botDifficulty, botProfile, botStats, cap, guns, movementTuning, footstepTuning, enemySightings, dt, input, isBotScoped, p, setBotDifficulty, start,
  state as s, matchSnapshot, shoot, tick, tracers, updateBot, updateEnemySightings, viewActor, equip, botNoiseEvents,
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

test("weapon switches play audio without revealing the player to a nearby enemy bot", t => {
  const bot = recovery(t);
  Object.assign(p, { team: 2, z: 14, gun: 0, primaryGun: 0, sideGun: 2, knifeOwned: true, nade: 0 });
  bot.blind = 100;
  const audio = t.mock.method(s, "sound", () => {});
  for (const slot of [2, 3, 4, 1]) {
    const before = audio.mock.callCount();
    equip(slot);
    assert.ok(audio.mock.calls.slice(before).some(call => call.arguments[0] === 9));
    assert.ok(!botNoiseEvents.some(e => e.actor === p.id && e.id === 9));
    s.tick++;
    updateBot(bot);
    assert.equal(bot.heardPositions[p.id], undefined);
  }
  p.switchTicks = 0;
  shoot(p);
  updateBot(bot);
  assert.ok(bot.heardPositions[p.id]?.gun);
});

test("clearing counts each living opponent once across hearing and the minimap", t => {
  const bot = recovery(t);
  Object.assign(s, { count: 4, tick: 10 });
  for (const enemy of [p, actors[2], actors[3]]) Object.assign(enemy, {
    team: 2, hp: 100, safe: 0, switchTicks: 0, gun: 0, yaw: 0, pitch: 0,
    x: -8 + enemy.id * 4, z: -19, y: 0,
  });
  shoot(p);
  shoot(actors[2]);
  const records = enemySightings[bot.team];
  Object.assign(records[p.id], { visible: true, x: -7, y: 0, z: -18 });
  updateBot(bot);
  assert.equal(bot.knownEnemies, undefined);
  Object.assign(records[3], { visible: true, x: 4, y: 0, z: -19 });
  s.tick++;
  updateBot(bot);
  assert.deepEqual(bot.knownEnemies.map(e => e.id).sort(), [0, 2, 3]);
  assert.equal(bot.knownEnemies.find(e => e.id === 0).x, -7);
  records[0].visible = false;
  records[0].lostAt = -Infinity;
  actors[3].hp = 0;
  p.x = 15;
  s.tick++;
  updateBot(bot);
  assert.deepEqual(bot.knownEnemies.map(e => e.id).sort(), [0, 2]);
  assert.equal(bot.knownEnemies.find(e => e.id === 0).x, bot.heardPositions[0].x);
  assert.ok(bot.heardPositions[0].x < 0);
  s.tick = bot.heardPositions[0].until;
  updateBot(bot);
  assert.equal(bot.knownEnemies, undefined);
});

test("the last defender retains a teammate's last fix without tracking the hidden enemy", t => {
  const bot = recovery(t);
  Object.assign(s, { count: 3, tick: 16, carrier: p.id });
  Object.assign(p, { team: 1, x: -6, z: 19 });
  Object.assign(bot, { team: 2, yaw: Math.PI / 2 });
  const ally = Object.assign(actors[2], { team: 2, hp: 100, safe: 0,
    x: -3, y: 0, z: 19, yaw: -Math.PI / 2, pitch: 0 });
  updateEnemySightings();
  assert.equal(enemySightings[2][p.id].visible, true);
  ally.hp = 0;
  p.x = -9;
  s.tick++;
  updateEnemySightings();
  updateBot(bot);
  assert.equal(enemySightings[2][p.id].visible, false);
  assert.equal(bot.knownEnemies[0].x, -6);
  assert.equal(bot.knownEnemies[0].radius, 0);
  s.tick += 32;
  updateBot(bot);
  assert.ok(bot.knownEnemies[0].radius > 1);
});

test("a CT abandons unrelated angles and widens the search as a sighting ages", t => {
  const bot = recovery(t);
  Object.assign(s, { tick: 64, carrier: p.id });
  p.team = 1;
  Object.assign(bot, { team: 2, preAim: { x: 8, z: 19 }, preAimUntil: 500,
    ctPost: { x: 0, z: 19, arrived: true, site: 0, look: { x: 8, z: 19 } } });
  bot.pace.peek = { x: 7, y: 0, z: 19, ux: 1, uz: 0, until: 100 };
  const record = enemySightings[2][p.id];
  Object.assign(record, { visible: true, x: -6, y: 0, z: 19 });
  updateBot(bot);
  assert.ok(bot.yaw < 0);
  assert.equal(bot.pace.peek, undefined);
  assert.equal(bot.preAim.x, -6);
  assert.equal(bot.knownEnemies[0].radius, 0);
  Object.assign(record, { visible: false, lostAt: 64 * dt });
  let previous = 0;
  for (const now of [80, 112]) {
    s.tick = now;
    updateBot(bot);
    const offset = Math.hypot(bot.preAim.x - record.x, bot.preAim.z - record.z);
    assert.ok(offset > previous && offset <= bot.knownEnemies[0].radius + 1e-6);
    previous = offset;
  }
  s.tick = 64 + 2 / dt;
  updateBot(bot);
  assert.equal(bot.knownEnemies, undefined);
});

function objectiveSquad(t, planted) {
  recovery(t);
  Object.assign(s, { count: 4, planted, bx: 0, bz: 12, time: 40 * 128 });
  p.team = planted ? 1 : 2;
  const squad = actors.slice(1, 4);
  for (const a of squad) Object.assign(a, {
    team: 3 - p.team, hp: 100, armor: 0, safe: 0, hasKit: planted,
    x: a.id === 3 ? 1 : 0, y: 0, z: a.id === 1 ? 19 : 20.5,
    yaw: 0, pitch: 0, gun: 0, primaryGun: 0, nade: -1, switchTicks: 0,
  });
  return squad;
}

for (const task of ["attack", "defense"]) {
  test(task + " followers pre-aim a flank shot before peeking, even on a fixed route", t => {
    const [lead, ...followers] = objectiveSquad(t, task === "defense");
    Object.assign(s, { planted: false, carrier: task === "attack" ? followers[0].id : p.id, time: 90 * 128 });
    lead.hp = 1;
    Object.assign(p, { x: -5, z: 19, yaw: Math.PI / 2, pitch: -0.04, switchTicks: 0 });
    for (const a of followers) {
      Object.assign(a, { preAim: { x: 7, z: 19 }, preAimUntil: 500, seenTick: s.tick, seenX: 7, seenZ: 19 });
      if (task === "defense") a.ctPost = { x: 7, z: 19, site: 0, arrived: false };
    }
    input.shot = true;
    tick();
    assert.equal(lead.hp, 0);
    for (const a of followers) {
      assert.ok(a.yaw < 0 && a.yaw > -0.1);
      assert.equal(a.target, -1);
      assert.equal(a.pace.mode, "stop");
    }
    for (let i = 0; i < 120; i++) tick();
    for (const a of followers) {
      assert.equal(a.target, p.id);
      assert.ok(a.ammo[0] < cap[0]);
    }
  });
}

test("a carrier keeps aiming at the last shot while advancing even after another sound", t => {
  const bot = recovery(t);
  Object.assign(s, { carrier: bot.id, time: 90 * 128 });
  Object.assign(p, { x: -6, z: 19, yaw: -Math.PI / 2, switchTicks: 0 });
  input.shot = true;
  tick();
  const shot = bot.shotClue;
  assert.ok(shot && shot.x < -5);
  Object.assign(p, { x: 6, z: 19 });
  Object.assign(bot, { heardX: 6, heardZ: 19, heardUntil: s.tick + 400 });
  for (let i = 0; i < 160; i++) tick();
  const bearing = Math.atan2(shot.x - bot.x, bot.z - shot.z);
  assert.ok(Math.abs(bot.yaw - bearing) < 0.1);
  assert.ok(Math.hypot(bot.x, bot.z - 19) > 0.5);
  assert.equal(bot.target, -1);
  assert.equal(bot.ammo[0], cap[0]);
  s.tick = shot.until;
  updateBot(bot);
  assert.equal(bot.shotClue, undefined);
});

for (const planted of [true, false]) {
  const task = planted ? "retake" : "recovery";
  test(task + " covers both flanks while moving toward the spike", t => {
    const [lead, left, right] = objectiveSquad(t, planted);
    lead.hp = 0;
    for (let i = 0; i < 55; i++) tick();
    assert.ok(left.z < 20 && right.z < 20);
    assert.ok(left.yaw < -0.6 && right.yaw > 0.6);
  });

  test(task + " followers turn and return fire after a flank shot kills the leader", t => {
    const [lead, ...followers] = objectiveSquad(t, planted);
    lead.hp = 1;
    Object.assign(p, { x: -5, z: 19, yaw: Math.PI / 2, pitch: -0.04, switchTicks: 0 });
    for (const a of followers) Object.assign(a, {
      seenX: 6, seenZ: 19, seenTick: s.tick,
      preAim: { x: s.bx, z: s.bz }, preAimUntil: 500,
    });
    input.shot = true;
    tick();
    assert.equal(lead.hp, 0);
    for (const a of followers) {
      assert.equal(a.heardTarget, p.id);
      assert.equal(a.target, -1);
      assert.ok(a.yaw < 0 && a.yaw > -0.1);
    }
    for (let i = 0; i < 120; i++) tick();
    for (const a of followers) {
      assert.equal(a.target, p.id);
      assert.ok(a.ammo[0] < cap[0]);
    }
    assert.ok(p.hp < 500);
  });

  test(task + " checks the shot location without tracking a hidden shooter", t => {
    const [lead, follower] = objectiveSquad(t, planted);
    lead.hp = 1;
    Object.assign(p, { x: -5, z: 19, yaw: Math.PI / 2, pitch: -0.04, switchTicks: 0 });
    input.shot = true;
    tick();
    Object.assign(p, { x: 6, z: 19 });
    for (let i = 0; i < 65; i++) tick();
    assert.ok(follower.yaw < -0.9);
    assert.equal(follower.target, -1);
    assert.equal(follower.ammo[0], cap[0]);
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

test("vertical combat flick takes half the former pitch step", t => {
  const { bot, enemy } = encounter(t, 0, 0.5, true);
  setBotDifficulty(1);
  Object.assign(enemy, { z: 7, eye: 1.07, crouchUntil: s.tick + 200 });
  for (let i = 0; i < 20 && bot.target !== enemy.id; i++) tick();
  assert.equal(bot.target, enemy.id);
  const pitch = bot.pitch;
  tick();
  assert.ok(Math.abs(Math.abs(bot.pitch - pitch) - botProfile().aimRate * dt * 0.72 / 2) < 1e-8);
});

test("a low-level bot hits a crouched bot at 12 metres with zero spread", t => {
  const { bot, enemy } = encounter(t, 0, 0.5, true);
  setBotDifficulty(1);
  Object.assign(enemy, { z: 7, eye: 1.07, crouchUntil: s.tick + 200 });
  const ammo = bot.ammo[0], hp = enemy.hp;
  for (let i = 0; i < 160 && bot.ammo[0] === ammo; i++) tick();
  assert.equal(bot.ammo[0], ammo - 1);
  assert.ok(enemy.hp < hp);
});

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


test("blind fire overrides pre-aim only at or above the threshold and turns before firing", t => {
  const bot = recovery(t);
  Object.assign(bot, { yaw: 1.2, preAim: { x: 8, z: 19 }, preAimUntil: 500,
    heardX: -6, heardZ: 19, heardTick: s.tick, heardUntil: s.tick + 300 });
  zones.push({ type: SMOKE, x: -3, y: 0, z: 19, age: 100, r: 2 });
  t.after(() => zones.length = 0);
  const ammo = bot.ammo[0];
  setBotDifficulty(4);
  updateBot(bot);
  assert.ok(bot.yaw > 1.2);
  setBotDifficulty(10);
  updateBot(bot);
  assert.ok(bot.yaw < 1.2 && bot.yaw > 1);
  assert.equal(bot.ammo[0], ammo);
  for (let i = 0; i < 80; i++) {
    s.tick++;
    updateBot(bot);
  }
  assert.ok(bot.ammo[0] < ammo);
});

for (const [level, noise, gun] of [[3, "gunfire", 0], [10, "gunfire", 0], [3, "footstep", 0], [10, "gunfire", 2]])
test(`CT holding a post hears ${noise} at level ${level} and checks penetration for gun ${gun}`, t => {
  const bot = recovery(t);
  setBotDifficulty(level);
  Object.assign(s, { carrier: p.id });
  Object.assign(bot, { x: -2, z: -16, team: 2, safe: 0, yaw: 0.8, gun,
    ctPost: { x: -2, z: -16, site: 0, arrived: true, look: { x: 4, z: -16 } } });
  Object.assign(p, { x: -2, z: -20, team: 1, yaw: 0, pitch: 0, switchTicks: 0 });
  const ammo = bot.ammo[gun];
  assert.ok(ammo > 0);
  const advance = n => {
    for (let i = 0; i < n; i++) {
      s.tick++;
      updateBot(bot);
      assert.equal(bot.target, -1);
    }
  };
  advance(64);
  assert.equal(bot.ammo[gun], ammo);
  if (noise === "footstep") {
    Object.assign(p, { step: footstepTuning.stepDistance, runSeconds: footstepTuning.quietSeconds,
      runLead: footstepTuning.quietLead, vz: -movementTuning.runSpeed });
    input.keys.add("KeyW");
    try { tick(); } finally { input.keys.delete("KeyW"); }
    assert.ok(botNoiseEvents.some(e => e.actor === p.id && e.id === 4));
  } else shoot(p);
  advance(8);
  assert.equal(bot.heardPositions[p.id]?.gun, noise === "gunfire");
  assert.equal(bot.ammo[gun], ammo);
  advance(96);
  // The rifle can penetrate this wall, the pistol cannot.
  assert.equal(bot.ammo[gun] < ammo, gun === 0);
});

test("a live teammate sighting can prompt fire through penetrable cover", t => {
  const bot = recovery(t);
  setBotDifficulty(10);
  Object.assign(bot, { x: -2, z: -16, yaw: 1.2, preAimUntil: 500 });
  Object.assign(p, { x: -2, z: -20 });
  Object.assign(enemySightings[bot.team][p.id], { x: p.x, z: p.z, visible: true });
  const ammo = bot.ammo[0];
  for (let i = 0; i < 50; i++) {
    s.tick++;
    updateBot(bot);
  }
  assert.ok(bot.ammo[0] < ammo);
});

test("high-level bots climb nearby cover and hold the top", t => {
  const level = botDifficulty;
  t.after(() => setBotDifficulty(level));
  start(false, 1);
  setBotDifficulty(10);
  s.count = 2;
  p.hp = 0;
  t.mock.method(Math, "random", () => 0.5);
  const bot = Object.assign(actors[1], {
    x: -14, y: 0, z: -9, hp: 100, safe: 0, team: 2, gun: 0, switchTicks: 0,
  });
  for (let i = 0; i < 125; i++) {
    s.tick++;
    updateBot(bot);
  }
  assert.equal(bot.y, 1.1);
  assert.equal(bot.vy, 0);
  assert.ok(bot.crateUntil > s.tick);
});

test("higher pre-aim levels shorten the target refresh interval and reduce angular error", t => {
  const bot = recovery(t);
  let previous = Infinity;
  for (let level = 1; level <= 10; level++) {
    setBotDifficulty(level);
    bot.preAimUntil = 0;
    updateBot(bot);
    const interval = bot.preAimUntil - s.tick;
    assert.ok(interval > 0 && interval < previous);
    previous = interval;
    Object.assign(bot, { yaw: 0, pitch: 0, preAim: { x: bot.x, z: bot.z - 3 } });
    updateBot(bot);
    const target = Math.atan2(bot.preAim.x - bot.x, bot.z - bot.preAim.z);
    const error = (10 - level) * 0.005;
    const rate = botProfile().aimRate * dt;
    assert.ok([target - error, target + error].some(yaw =>
      Math.abs(bot.yaw - Math.max(-rate, Math.min(rate, yaw))) < 1e-8));
  }
});

test("players and bots use the same 3D cone and first scope magnification", t => {
  const { bot, enemy } = encounter(t, 1, 0.7, true);
  const radians = degrees => degrees * Math.PI / 180;
  function visible(observer, yaw, pitch, zoom) {
    p.hp = observer === p ? 100 : 0;
    bot.hp = observer === bot ? 100 : 0;
    s.zoom = observer === p ? zoom : 0;
    Object.assign(observer, {
      x: 0, y: 0, z: 19, eye: 1.6, blind: 0, yaw: radians(yaw), pitch: radians(pitch),
      switchTicks: 0, reload: 0, cool: 0, sniperScopeTarget: zoom ? enemy.id : -1,
      sniperScopeUntil: s.tick,
    });
    updateEnemySightings();
    return enemySightings[observer.team][enemy.id].visible;
  }
  for (const level of [1, 10]) {
    setBotDifficulty(level);
    for (const observer of [p, bot]) {
      assert.equal(visible(observer, 42, 0, 0), true);
      assert.equal(visible(observer, 43, 0, 0), false);
      assert.equal(visible(observer, 0, -43, 0), false);
      assert.equal(visible(observer, 35, 35, 0), false);
      assert.equal(visible(observer, 15, 0, 1), true);
      assert.equal(visible(observer, 0, 17, 1), false);
      assert.equal(visible(observer, 17, 0, 1), false);
      assert.equal(visible(observer, 17, 0, 0), true);
    }
  }
  assert.equal(visible(p, 8, 0, 2), false);
  assert.equal(visible(p, 16.5, 0, 3), true);
  assert.equal(visible(p, 17.5, 0, 3), false);
});

test("high tracking hits runners as reliably as stationary targets", t => {
  let seed;
  t.mock.method(Math, "random", () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
  t.after(() => start(false, 1));
  function measure(tracking, moving) {
    seed = 123;
    const levels = Object.fromEntries(botStats.map(key => [key, 10]));
    levels.tracking = tracking;
    start(true, 1, [levels]);
    s.buyTicks = 0;
    s.count = 2;
    Object.assign(p, { x: -16, y: 0, z: -11, eye: 1.6, team: 2, hp: 10000, safe: 0, vz: 0 });
    const bot = Object.assign(actors[1], {
      x: -16, y: 0, z: -3, yaw: 0, pitch: 0, team: 1, gun: 0, primaryGun: 0,
      safe: 0, nade: -1, switchTicks: 0, cool: 0, reload: 0,
    });
    bot.ammo[0] = 30;
    let hits = 0;
    for (; s.tick < 1600 && bot.ammo[0] > 10; s.tick++) {
      const phase = s.tick % 256;
      const speed = moving ? movementTuning.runSpeed : 0;
      p.vx = phase < 128 ? speed : -speed;
      p.x = -16 + (64 - Math.abs(128 - phase)) * speed * dt;
      const hp = p.hp;
      if (bot.cool) bot.cool--;
      bot.bloom = Math.max(0, bot.bloom - 0.0012);
      updateBot(bot);
      if (p.hp < hp) hits++;
    }
    assert.equal(bot.ammo[0], 10);
    return hits;
  }
  const standing = measure(10, false), running = measure(10, true), novice = measure(1, true);
  t.diagnostic("hits per 20 shots: " + JSON.stringify({ standing, running, novice }));
  assert.ok(standing >= 18 && running >= standing - 1);
  assert.ok(running > novice);
});

test("route diversity splits attackers across approaches and covers the plant", t => {
  const level = botDifficulty;
  t.after(() => setBotDifficulty(level));
  t.mock.method(Math, "random", () => 0.5);
  function deploy(difficulty, site) {
    setBotDifficulty(difficulty);
    start(true, 1);
    Object.assign(s, { site, buyTicks: 0, count: 6 });
    Object.assign(actors[5], { blind: 10000, safe: 10000 });
    tick();
    return matchSnapshot().tRound.routes;
  }
  for (const [difficulty, count] of [[1, 0], [2, 1], [5, 2], [7, 3]]) {
    assert.equal(deploy(difficulty, 0)?.size ?? 0, count);
  }
  for (const site of [0, 1]) {
    const routes = deploy(10, site);
    assert.equal(routes.size, 4);
    for (let i = 1; i < 750; i++) tick();
    const squad = actors.slice(1, 5);
    assert.ok(squad.some(b => Math.abs(b.x) > 9));
    assert.ok(squad.some(b => Math.abs(b.x) < 4));
    // Allow the squad to walk past corners and the stationary carrier.
    for (let i = 750; i < 25 * 128; i++) tick();
    const target = mapInfo.sites[site];
    const bearings = [];
    for (const bot of squad) {
      assert.ok(routes.get(bot.id).passed);
      assert.ok(sees(bot, target));
      const yaw = Math.atan2(target.x - bot.x, bot.z - target.z);
      assert.ok(Math.cos(bot.yaw - yaw) > 0.98);
      assert.ok(bearings.every(angle => Math.cos(angle - yaw) < 0.9));
      bearings.push(yaw);
    }
  }
});

test("high-level bots can fire every weapon at a visible target", t => {
  const level = botDifficulty;
  t.after(() => setBotDifficulty(level));
  t.mock.method(Math, "random", () => 0.35);
  for (let difficulty = 6; difficulty <= 10; difficulty++) {
    setBotDifficulty(difficulty);
    for (const [gun, name] of guns.entries()) {
      start(true, 1);
      Object.assign(s, { buyTicks: 0, count: 2 });
      Object.assign(p, { x: 0, y: 0, z: 17, hp: 10000, team: 1, safe: 0 });
      const bot = Object.assign(actors[1], {
        x: 0, y: 0, z: 19, yaw: 0, pitch: 0, team: 2, gun, nade: -1, safe: 0, switchTicks: 0,
      });
      bot.ammo[gun] = cap[gun];
      for (let i = 0; i < 128 && bot.ammo[gun] === cap[gun]; i++) tick();
      assert.ok(bot.ammo[gun] < cap[gun], "level " + difficulty + " failed to fire " + name);
    }
  }
});

test("a flanking attacker interrupts its route to fire the starting pistol", t => {
  const level = botDifficulty;
  t.after(() => setBotDifficulty(level));
  t.mock.method(Math, "random", () => 0.5);
  setBotDifficulty(10);
  start(true, 2);
  s.buyTicks = 0;
  const bot = actors[6];
  updateBot(bot);
  assert.ok(matchSnapshot().tRound.routes.has(bot.id));
  Object.assign(bot, { x: 0, y: 0, z: 19, yaw: 0, pitch: 0, safe: 0 });
  Object.assign(p, { x: 0, y: 0, z: 17, safe: 0 });
  assert.equal(bot.gun, 2);
  const ammo = bot.ammo[2];
  for (let i = 0; i < 128 && bot.ammo[2] === ammo; i++) {
    s.tick++;
    updateBot(bot);
  }
  assert.ok(bot.ammo[2] < ammo);
});

test("peeking continues through reaction and partial cover delays and degrades shots", t => {
  const original = botDifficulty;
  t.after(() => setBotDifficulty(original));
  t.mock.method(Math, "random", () => 0.65);
  // The wall at z=-18 leaves only the outer chest sample visible from x=-2.225.
  function firstShot(level, x, vx = 0) {
    start(true, 2);
    setBotDifficulty(level);
    Object.assign(s, { count: 2, buyTicks: 0, carrier: -1, bx: 9, bz: 19 });
    Object.assign(p, { x: -3.5, z: -20, y: 0, safe: 0, hp: 500 });
    const bot = Object.assign(actors[1], {
      x, z: -16, y: 0, yaw: Math.atan2(p.x - x, 4), pitch: 0, team: 1,
      gun: 0, primaryGun: 0, hp: 100, nade: -1, switchTicks: 0, vx, vz: 0,
    });
    const ammo = bot.ammo[0];
    for (let ticks = 1; ticks <= 160; ticks++) {
      const before = bot.x;
      s.tick++;
      updateBot(bot);
      assert.equal(bot.target, p.id);
      if (bot.ammo[0] < ammo) {
        assert.equal(bot.x, before);
        assert.equal(bot.vx, 0);
        const shot = tracers.reduce((a, b) => a.serial > b.serial ? a : b);
        const yaw = Math.atan2(shot.endX - shot.x, shot.z - shot.endZ);
        return { ticks, travel: x - bot.x, error: Math.abs(yaw - bot.yaw) };
      }
      if (bot.reaction > 0) assert.ok(Math.abs(bot.x - before - vx * dt) < 1e-8);
    }
    assert.fail("bot did not shoot");
  }
  const clear = firstShot(10, -3.5);
  const edge = firstShot(10, -2.225);
  const novice = firstShot(1, -2.225);
  const peek = firstShot(10, -2.225, -movementTuning.runSpeed);
  assert.ok(clear.ticks < peek.ticks && peek.ticks < edge.ticks && edge.ticks < novice.ticks);
  assert.ok(clear.error < edge.error && edge.error < novice.error);
  assert.ok(peek.travel > 0.35 && peek.travel < 1);
  assert.equal(edge.travel, 0);
});
