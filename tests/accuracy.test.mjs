import test from "node:test";
import assert from "node:assert/strict";
import * as g from "../src/game.ts";

const { actors, p, state: s } = g;
function setup(t) {
  const level = g.botDifficulty, random = Math.random;
  t.after(() => {
    Math.random = random;
    g.setBotDifficulty(level);
    g.clear();
    g.start(false, 1);
  });
  g.start(false, 1);
  s.count = 2;
  s.tick = 100;
}

function resetSeed() {
  let seed = 125;
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
}

// Open east-west sight line on Ascent. Count actual damage, including the body and head hitboxes.
function place(a, b, distance) {
  Object.assign(a, {
    x: -13.5, z: -19.5, y: 0, eye: 1.6, hp: 100, team: 1, safe: 0,
    vx: 0, vy: 0, vz: 0, yaw: Math.PI / 2, pitch: 0, gun: 0, primaryGun: 0,
    knifeEquipped: false, nadeEquipped: false, nade: -1, switchTicks: 0, blind: 0, reload: 0,
    cool: 0, burst: 0, bloom: 0, target: -1, aimTarget: -1, strafeUntil: 0, crouchUntil: 0,
    crouchShots: 0, reaction: 0, flash: 0, errorPitch: 0, errorYaw: 0,
  });
  Object.assign(b, {
    x: a.x + distance, z: a.z, y: 0, eye: 1.6, hp: 1e8, team: 2, safe: 0, armor: 0, vx: 0, vz: 0,
  });
}

test("bots wait for progressively less residual spread at longer ranges", t => {
  setup(t);
  g.setBotDifficulty(6);
  Math.random = () => 0.5;
  const bot = actors[1];
  for (const gun of [0, 2, 4, g.SMG]) {
    for (const [distance, expected] of [[8, 0.006], [18, 0.002], [28, 0.001]]) {
      place(bot, p, distance);
      Object.assign(bot, { gun, target: p.id, aimTarget: p.id, aimHead: false });
      bot.ammo[gun] = 10;
      // Hold each spread long enough to finish aiming, then let it recover.
      let firedAt;
      for (const bloom of [0.006, 0.002, 0.001, 0]) {
        bot.bloom = bloom;
        for (let i = 0; i < 20 && bot.ammo[gun] === 10; i++) {
          s.tick++;
          g.updateBot(bot);
        }
        if (bot.ammo[gun] < 10) {
          firedAt = bloom;
          break;
        }
      }
      assert.equal(firedAt, expected, g.guns[gun] + " at " + distance + "m");
    }
  }
});

test("first shots after bot acquisition retain a chance to hit and miss at every distance", t => {
  setup(t);
  const bot = actors[1], far = [];
  for (const level of [1, 5, 10]) {
    g.setBotDifficulty(level);
    const scan = g.botProfile(level).scanTicks;
    let previous = 1000;
    for (const distance of [8, 18, 28]) {
      resetSeed();
      let hits = 0;
      for (let i = 0; i < 1000; i++) {
        place(bot, p, distance);
        bot.ammo[0] = 30;
        s.tick += 300;
        // Start on a scan so patrol movement cannot change the initial distance.
        s.tick += scan - (s.tick + bot.id + 1) % scan;
        for (let j = 0; j < 160 && bot.ammo[0] === 30; j++) {
          s.tick++;
          g.updateBot(bot);
        }
        assert.equal(bot.ammo[0], 29);
        if (p.hp < 1e8) hits++;
      }
      t.diagnostic(`L${level} ${distance}m: ${hits}/1000`);
      assert.ok(hits > 0 && hits < previous);
      previous = hits;
    }
    far.push(previous);
  }
  assert.ok(far[0] < far[1] && far[1] < far[2]);
});

test("forced shots use identical spread, with bot aim error applied separately", t => {
  setup(t);
  g.setBotDifficulty(5);
  function measure(mode, bot, withAim) {
    const a = actors[+bot], b = actors[1 - Number(bot)];
    place(a, b, 8);
    const gun = ["stop", "run", "jump"].includes(mode) ? 0 : 1;
    const scoped = gun === 1 && mode !== "hip";
    a.gun = gun;
    if (mode === "run") a.vx = g.movementTuning.runSpeed;
    if (mode === "jump") Object.assign(a, { y: 0.7, vy: 2 });
    s.zoom = !bot && scoped ? 1 : 0;
    resetSeed();
    let hits = 0;
    for (let i = 0; i < 10000; i++) {
      a.ammo[gun] = 10;
      a.cool = a.bloom = a.burst = 0;
      a.sniperScopeTarget = bot && scoped ? b.id : -1;
      a.sniperScopeUntil = mode === "blur" ? s.tick : s.tick - 45;
      // Same horizontal aiming uncertainty even for a fully focused rifle.
      a.yaw = Math.PI / 2 + (Math.random() * 2 - 1) * 0.043;
      a.pitch = Math.atan2(1.28 - a.y - a.eye, 8);
      const hp = b.hp;
      if (withAim) g.shootBot(a, 8);
      else g.shoot(a);
      if (b.hp < hp) hits++;
    }
    return hits;
  }
  const results = {};
  for (const mode of ["stop", "run", "jump", "hip", "blur", "clear"]) {
    const player = measure(mode, false, false), bot = measure(mode, true, false);
    const aimed = measure(mode, true, true);
    t.diagnostic(`${mode} player / bot / L5 with aim: ${player} / ${bot} / ${aimed} per 10000`);
    assert.equal(player, bot);
    assert.ok(player > 0 && player < 10000);
    if (["run", "jump", "hip"].includes(mode)) assert.ok(Math.abs(player - aimed) < 500);
    results[mode] = player;
  }
  assert.ok(results.run < results.stop && results.jump < results.stop);
  assert.ok(results.hip < results.blur && results.blur < results.clear);
});

test("AWP focus lasts 45 ticks, survives magnification changes and resets on re-entry", t => {
  setup(t);
  place(p, actors[1], 8);
  s.count = 1;
  p.gun = p.primaryGun = 1;
  const zoom = () => { g.input.zoom = true; g.tick(); };
  zoom();
  assert.equal(g.scopeBlur(p), 1);
  assert.equal(g.spread(p), 0.055);
  zoom();
  assert.equal(s.zoom, 2);
  for (let i = 1; i < 44; i++) g.tick();
  assert.ok(g.scopeBlur(p) > 0 && g.spread(p) > 0);
  g.tick();
  assert.equal(g.scopeBlur(p), 0);
  assert.equal(g.spread(p), 0);
  zoom();
  assert.equal(g.spread(p), 0.115);
  zoom();
  assert.equal(g.scopeBlur(p), 1);
  p.gun = 6;
  s.zoom = 3;
  assert.equal(g.scopeBlur(p), 0);
  assert.equal(g.spread(p), 0.0006);
});
