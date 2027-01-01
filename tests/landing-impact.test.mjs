import assert from "node:assert/strict";
import test from "node:test";
import {
  actors, botDifficulty, dt, input, landingImpact, network, p, setBotDifficulty,
  spread, start, state as s, tick, tracers, updateBot,
} from "../src/game.ts";
import { snapshot } from "../src/snapshot.ts";

function jump(height = 0) {
  start(false, 1);
  s.count = 1;
  p.gun = 0;
  const baseline = spread(p);
  p.y += height;
  input.jump = height === 0;
  tick();
  while (p.vy && s.tick < 300) tick();
  assert.equal(p.vy, 0);
  return baseline;
}

test("longer falls produce stronger, longer landing effects and fully recover", () => {
  let lastPeak = 0, lastTicks = 0;
  for (const height of [0, 5, 9]) {
    const baseline = jump(height);
    const peak = spread(p) - baseline;
    assert.ok(peak > lastPeak);
    assert.equal(p.landingTick, s.tick);
    const angle = [p.pitch, p.yaw];
    while (landingImpact(p) && s.tick - p.landingTick < 128) {
      const before = spread(p);
      tick();
      assert.ok(spread(p) < before);
    }
    const ticks = s.tick - p.landingTick;
    if (!height) assert.ok(ticks * dt < 0.2);
    assert.ok(ticks > lastTicks);
    assert.equal(spread(p), baseline);
    assert.deepEqual([p.pitch, p.yaw], angle);
    lastPeak = peak;
    lastTicks = ticks;
  }
});

test("a shot on the landing tick uses additional spread without blocking fire", t => {
  start(false, 1);
  s.count = 1;
  Object.assign(p, { gun: 0, yaw: 0, pitch: 0, vy: -6, airSeconds: 0.68, switchTicks: 0 });
  p.y += 0.01;
  const ammo = p.ammo[0];
  t.mock.method(Math, "random", () => 0.9);
  input.shot = true;
  tick();
  assert.equal(p.ammo[0], ammo - 1);
  assert.equal(p.landingTick, s.tick);
  const ray = tracers.reduce((a,b) => a.serial > b.serial ? a : b);
  assert.ok(Math.atan2(ray.endX - ray.x, ray.z - ray.endZ) > 0.03);
});

test("jumping rifle bot waits past touchdown before firing", t => {
  const previous = botDifficulty;
  t.after(() => setBotDifficulty(previous));
  setBotDifficulty(10);
  t.mock.method(Math, "random", () => 0.65);
  start(true, 2);
  Object.assign(s, { count: 2, buyTicks: 0, carrier: -1, bx: 9, bz: 19 });
  Object.assign(p, { x: -3.5, z: -20, y: 0, safe: 0, hp: 500 });
  const bot = Object.assign(actors[1], {
    x: -3.5, z: -16, y: 0, yaw: 0, pitch: 0, team: 1, gun: 0, primaryGun: 0,
    hp: 100, nade: -1, switchTicks: 0, vx: 0, vz: 0, vy: 6.2,
  });
  const ammo = bot.ammo[0];
  while (s.tick < 180 && bot.ammo[0] === ammo) {
    s.tick++;
    updateBot(bot);
    if (bot.landingTick === s.tick) assert.ok(spread(bot) > 0.04);
  }
  assert.ok(bot.landingTick > 0 && s.tick - bot.landingTick >= 10);
  assert.ok(bot.ammo[0] < ammo);
});

test("online movement and snapshots preserve landing impact, respawn clears it", t => {
  const previous = network.active;
  t.after(() => { network.active = previous; });
  network.active = true;
  jump();
  const peak = landingImpact(p);
  assert.ok(peak > 0.95 && peak < 1.05);
  const data = snapshot(0, []);
  p.landingPower = p.landingTick = 0;
  snapshot(0, [], data);
  assert.equal(landingImpact(p), peak);
  start(false, 1);
  assert.equal(landingImpact(p), 0);
});
