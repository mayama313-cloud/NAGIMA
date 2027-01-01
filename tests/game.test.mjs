import test from "node:test";
import assert from "node:assert/strict";
import {
  actors,
  p,
  input,
  state as s,
  start,
  equip,
  buyWeapon,
  buyArmor,
  droppedWeapons,
  canPickUpDroppedWeapon,
  tryPickup,
  aimedDroppedWeapon,
  dropPhysicsTuning,
  weaponPrices,
  equipTicks,
  requestJump,
  tick,
  mouse,
  cameraPosition,
  dt,
  movementTuning,
  knifeStats,
  enemySightings,
  updateEnemySightings,
  sightingOpacity,
  botDifficultyProfiles,
  botProfile,
  botNoiseEvents,
  setBotDifficulty,
  updateBot,
  tracers,
  headDamage,
} from "../src/game.ts";
import { actorRadius, blocked, trace } from "../src/world.ts";
const run = (n) => {
  for (let i = 0; i < n; i++) tick();
};
function duel(gun = 0) {
  s.primary = gun;
  start(false, 1);
  s.count = 2;
  const enemy = actors[1];
  p.x = enemy.x = 0;
  p.z = 6;
  enemy.z = 3;
  p.safe = enemy.safe = p.yaw = 0;
  return enemy;
}
function soloGround() {
  duel();
  s.count = 1;
  Object.assign(p, {
    x: 0,
    y: 0,
    z: 18,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    hp: 100,
  });
  input.keys.clear();
  input.taps.clear();
}
function knifeDuel(backstab = false) {
  start(false, 1);
  s.count = 2;
  Object.assign(p, {
    x: 0,
    y: 0,
    z: 6,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    hp: 100,
    safe: 0,
  });
  const enemy = actors[1];
  Object.assign(enemy, {
    x: 0,
    y: 0,
    z: 4.5,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: backstab ? 0 : Math.PI,
    hp: 100,
    armor: 0,
    safe: 0,
    reaction: 99999,
    cool: 99999,
  });
  input.keys.clear();
  input.taps.clear();
  input.shot = false;
  equip(3);
  return enemy;
}
function visionSetup() {
  start(true, 1);
  s.count = 7;
  for (const actor of actors) actor.hp = 0;
  Object.assign(p, {
    hp: 100,
    team: 1,
    x: 0,
    y: 0,
    z: 12,
    eye: 1.6,
    yaw: 0,
    pitch: 0,
    safe: 0,
  });
  Object.assign(actors[1], {
    hp: 100,
    team: 1,
    x: -3,
    y: 0,
    z: 12,
    eye: 1.6,
    yaw: Math.PI / 2,
    safe: 0,
  });
  for (const enemy of actors.slice(5, 7))
    Object.assign(enemy, {
      hp: 100,
      team: 2,
      x: 0,
      y: 0,
      z: 11,
      eye: 1.6,
      yaw: Math.PI,
      safe: 0,
    });
}
test("raw spike rejection, per tick accumulation and counter strafe", () => {
  duel();
  s.count = 1;
  mouse(301, 0);
  mouse(5, 0);
  mouse(-4, 0);
  tick();
  assert.equal(p.yaw, 0.002);
  input.keys.add("KeyD");
  run(10);
  assert.ok(p.vx > 4);
  const beforeReverse = p.vx;
  input.keys.clear();
  input.keys.add("KeyA");
  tick();
  assert.ok(p.vx > 0 && p.vx < beforeReverse);
  for (let i = 0; i < 20 && p.vx >= 0; i++) tick();
  assert.ok(p.vx < 0 && p.vx > -1);
});
test("ground acceleration responds quickly without exceeding the speed cap", () => {
  soloGround();
  input.keys.add("KeyW");
  tick();
  const firstSpeed = -p.vz;
  assert.ok(firstSpeed > 0 && firstSpeed < 1);
  run(25);
  const elapsed = 26 * dt,
    expected = movementTuning.runSpeed *
      (1 - Math.exp(-movementTuning.groundAccelerationRate * elapsed));
  assert.ok(Math.abs(-p.vz - expected) < 1e-8);
  assert.ok(-p.vz >= movementTuning.runSpeed * 0.94);
  assert.ok(Math.hypot(p.vx, p.vz) <= movementTuning.runSpeed);
});
function footstepCourse() {
  soloGround();
  Object.assign(p, { x: -4.5, z: 11, knifeEquipped: false });
  return () => botNoiseEvents.filter(e => e.actor === p.id && (e.id === 4 || e.id === 15));
}

test("running footsteps start after 0.75 seconds and then follow stride distance", () => {
  const steps = footstepCourse();
  input.keys.add("KeyW");
  run(0.75 / dt - 1);
  assert.equal(steps().length, 0);
  tick();
  assert.equal(steps().length, 1);
  run(60);
  assert.equal(steps().length, 1);
  run(10);
  assert.equal(steps().length, 2);
  input.keys.clear();
});

test("short pauses cannot renew a silent sprint faster than walking", () => {
  const walking = footstepCourse();
  input.keys.add("ShiftLeft");
  input.keys.add("KeyW");
  run(240);
  assert.equal(walking().length, 0);
  const walkDistance = 11 - p.z;
  for (const pause of [16, 120]) {
    const steps = footstepCourse();
    for (let i = 0; i < 240; i++) {
      if (i % (80 + pause) < 80) input.keys.add("KeyW");
      else input.keys.delete("KeyW");
      tick();
    }
    if (pause === 16) {
      assert.ok(11 - p.z > walkDistance);
      assert.ok(steps().length > 0);
    } else {
      assert.ok(11 - p.z < walkDistance);
      assert.equal(steps().length, 0);
    }
  }
  input.keys.clear();
});

test("short A/D strafes stay quiet with or without pauses", () => {
  for (const [held, pause] of [[12, 0], [12, 2], [30, 5], [48, 9]]) {
    const steps = footstepCourse();
    Object.assign(p, { yaw: Math.PI / 2, z: 5 });
    let min = p.z, max = p.z;
    for (let i = 0; i < 512; i++) {
      input.keys.clear();
      const cycle = held + pause;
      if (i % cycle < held) input.keys.add(Math.floor(i / cycle) % 2 ? "KeyA" : "KeyD");
      tick();
      min = Math.min(min, p.z);
      max = Math.max(max, p.z);
    }
    assert.ok(max - min > 0.1 && max - min < 1.1);
    assert.equal(steps().length, 0);
    input.keys.clear();
  }
});

test("braking briefly never retriggers the first footstep before another stride", () => {
  const steps = footstepCourse();
  input.keys.add("KeyW");
  run(96);
  assert.equal(steps().length, 1);
  const first = p.z;
  input.keys.clear();
  run(10);
  input.keys.add("KeyW");
  for (let i = 0; i < 150 && steps().length < 2; i++) tick();
  assert.equal(steps().length, 2);
  assert.ok(first - p.z >= 2.15);
  input.keys.clear();
});

test("one-tick movement tap travels only a short distance", () => {
  soloGround();
  const start = p.z;
  input.keys.add("KeyW");
  tick();
  input.keys.delete("KeyW");
  run(20);
  assert.ok(start - p.z > 0);
  assert.ok(start - p.z < 0.08);
  assert.ok(-p.vz > 0);
});
test("reverse tap brakes without launching in the opposite direction", () => {
  soloGround();
  input.keys.add("KeyW");
  run(100);
  const before = -p.vz;
  input.keys.delete("KeyW");
  input.keys.add("KeyS");
  tick();
  const braked = -p.vz;
  assert.ok(braked > 0 && braked < before);
  input.keys.delete("KeyS");
  run(4);
  assert.ok(-p.vz > 0);
  assert.ok(-p.vz < braked);
});
test("held reverse input brakes first, then accelerates smoothly through zero", () => {
  soloGround();
  input.keys.add("KeyW");
  run(100);
  const initial = -p.vz;
  input.keys.delete("KeyW");
  input.keys.add("KeyS");
  const samples = [];
  for (let i = 0; i < 17; i++) {
    tick();
    samples.push(-p.vz);
  }
  assert.ok(samples[0] < initial && samples[0] > 0);
  assert.ok(samples[14] > 0);
  assert.ok(samples[15] < 0 && Math.abs(samples[15]) < 0.5);
  assert.ok(samples[16] < samples[15]);
  assert.ok(samples.every((v) => Math.abs(v) <= movementTuning.runSpeed));
});
test("A/D reversal is symmetric and rapid alternating keys stay bounded", () => {
  const reverse = (positive, negative) => {
    soloGround();
    p.z = 17; // 両方向に壁のない通路で切り返す。
    input.keys.add(positive);
    run(100);
    const before = positive === "KeyD" ? p.vx : -p.vx;
    input.keys.delete(positive);
    input.keys.add(negative);
    tick();
    const after = positive === "KeyD" ? p.vx : -p.vx;
    assert.ok(after > 0 && after < before);
    return after;
  };
  assert.ok(Math.abs(reverse("KeyD", "KeyA") - reverse("KeyA", "KeyD")) < 1e-10);

  soloGround();
  let maxSpeed = 0,
    maxDelta = 0,
    previous = 0;
  for (let i = 0; i < 128; i++) {
    input.keys.clear();
    input.keys.add(i % 2 ? "KeyA" : "KeyD");
    tick();
    maxSpeed = Math.max(maxSpeed, Math.abs(p.vx));
    maxDelta = Math.max(maxDelta, Math.abs(p.vx - previous));
    previous = p.vx;
  }
  assert.ok(maxSpeed <= movementTuning.runSpeed);
  assert.ok(maxDelta < 1);
});
test("fixed physics results do not depend on frame grouping", () => {
  soloGround();
  input.keys.add("KeyW");
  run(26);
  const regular = { x: p.x, z: p.z, vx: p.vx, vz: p.vz };
  soloGround();
  input.keys.add("KeyW");
  for (const group of [3, 5, 1, 8, 2, 7]) run(group);
  assert.deepEqual(
    { x: p.x, z: p.z, vx: p.vx, vz: p.vz },
    regular,
  );
});
test("equipping the knife cancels reload and preserves ammunition", () => {
  soloGround();
  const ammo = p.ammo[0];
  p.reload = 80;
  equip(3);
  assert.ok(actors.every((actor) => actor.knifeOwned));
  assert.equal(p.knifeEquipped, true);
  assert.equal(p.gun, 0);
  assert.equal(p.ammo[0], ammo);
  assert.equal(p.reload, 0);
  equip(3);
  equip(1);
  assert.equal(p.knifeEquipped, false);
  assert.equal(p.gun, 0);
  assert.equal(p.ammo[0], ammo);
  assert.equal(p.reload, 0);
  equip(2);
  assert.equal(p.gun, 2);
  assert.equal(p.knifeEquipped, false);
});
test("firearm switches reset cooldown and enforce per-weapon equip time", () => {
  assert.deepEqual(equipTicks, [52, 103, 13, 26]);
  for (let gun = 0; gun < equipTicks.length; gun++) {
    start(false, 1);
    s.count = 1;
    p.primaryGun = gun < 2 ? gun : 0;
    p.sideGun = gun >= 2 ? gun : 2;
    p.gun = gun < 2 ? 1 - gun : gun === 2 ? 3 : 2;
    p.ammo.fill(100);
    p.cool = 90;
    equip(gun < 2 ? 1 : 2);
    assert.equal(p.gun, gun);
    assert.equal(p.cool, 0);
    assert.equal(p.switchTicks, equipTicks[gun]);
    const ammo = p.ammo[gun];
    for (let elapsed = 1; elapsed < equipTicks[gun]; elapsed++) {
      input.shot = true;
      tick();
      assert.equal(p.ammo[gun], ammo, `gun ${gun}, tick ${elapsed}`);
    }
    input.shot = true;
    tick();
    assert.equal(p.switchTicks, 0, `gun ${gun} equip deadline`);
    assert.equal(p.ammo[gun], ammo - 1, `gun ${gun} becomes ready at its deadline`);
    input.shot = false;
  }

  start(false, 1);
  s.count = 1;
  p.primaryGun = 0;
  p.sideGun = 2;
  p.gun = 0;
  p.cool = 90;
  equip(2);
  run(5);
  equip(1);
  assert.equal(p.gun, 0);
  assert.equal(p.cool, 0);
  assert.equal(p.switchTicks, equipTicks[0]);
  const ammo = p.ammo[0];
  for (let elapsed = 1; elapsed < equipTicks[0]; elapsed++) {
    input.shot = true;
    tick();
  }
  assert.equal(p.ammo[0], ammo);
  input.shot = true;
  tick();
  assert.equal(p.ammo[0], ammo - 1);
  input.shot = false;
});
test("knife-only speed bonus switches cleanly without accumulating", () => {
  function measureSpeed(knife) {
    footstepCourse();
    if (knife) equip(3);
    input.keys.add("KeyW");
    run(256);
    return -p.vz;
  }
  const firearmSpeed = measureSpeed(false);
  const knifeSpeed = measureSpeed(true);
  assert.ok(Math.abs(firearmSpeed - movementTuning.runSpeed) < 0.002);
  assert.ok(Math.abs(knifeSpeed - movementTuning.runSpeed * movementTuning.knifeSpeedMultiplier) < 0.002);
  assert.ok(Math.abs(knifeSpeed / firearmSpeed - movementTuning.knifeSpeedMultiplier) < 0.002);
  assert.ok(knifeSpeed <= movementTuning.runSpeed * movementTuning.knifeSpeedMultiplier);
  equip(1);
  assert.ok(!p.knifeEquipped);
  assert.ok(Math.hypot(p.vx, p.vz) <= movementTuning.runSpeed + 1e-8);
  for (let i = 0; i < 5; i++) {
    equip(3);
    equip(1);
    assert.ok(Math.hypot(p.vx, p.vz) <= movementTuning.runSpeed + 1e-8);
  }
});
test("knife slash deals 50 damage and has an independent attack cooldown", () => {
  const enemy = knifeDuel(false),
    ammo = p.ammo[0];
  input.shot = true;
  tick();
  assert.equal(enemy.hp, 50);
  assert.equal(p.ammo[0], ammo);
  assert.equal(p.knifeCooldown, knifeStats.cooldownTicks);
  assert.ok(p.knifeSwing > 0);
  input.shot = true;
  tick();
  assert.equal(enemy.hp, 50);
});
test("knife backstab uses victim facing and awards 150 damage kill", () => {
  const enemy = knifeDuel(true);
  input.shot = true;
  tick();
  assert.equal(enemy.hp, 0);
  assert.equal(enemy.deaths, 1);
  assert.equal(p.kills, 1);
  assert.equal(s.kills, 1);
  assert.match(s.log[0].text, /KNIFE/);
});
test("knife attack respects range and forward arc", () => {
  let enemy = knifeDuel(false);
  enemy.z = 3.2;
  input.shot = true;
  tick();
  assert.equal(enemy.hp, 100);
  enemy = knifeDuel(false);
  enemy.x = 1.8;
  enemy.z = 5.8;
  input.shot = true;
  tick();
  assert.equal(enemy.hp, 100);
});
test("player vision updates current snapshot and wall loss freezes last position", () => {
  visionSetup();
  actors[1].hp = 0;
  actors[6].hp = 0;
  s.tick = 128;
  updateEnemySightings();
  const record = enemySightings[p.team][5];
  assert.equal(record.visible, true);
  assert.equal(record.x, 0);
  assert.equal(record.z, 11);
  actors[5].x = 0.5;
  updateEnemySightings();
  assert.equal(record.x, 0.5);
  p.yaw = Math.PI;
  s.tick++;
  updateEnemySightings();
  assert.equal(record.visible, false);
  assert.equal(record.lostAt, s.tick * dt);
  const lostPosition = { x: record.x, z: record.z };
  actors[5].x = 1.5;
  s.tick++;
  updateEnemySightings();
  assert.deepEqual({ x: record.x, z: record.z }, lostPosition);
});
test("wall occlusion and player view range prevent spotting", () => {
  visionSetup();
  p.yaw = Math.PI / 2;
  actors[1].hp = 0;
  actors[6].hp = 0;
  actors[5].z = 6;
  updateEnemySightings();
  assert.equal(enemySightings[p.team][5].visible, false);
  actors[5].z = -25;
  updateEnemySightings();
  assert.equal(enemySightings[p.team][5].visible, false);
  actors[5].z = 11;
  actors[5].x = 10;
  updateEnemySightings();
  assert.equal(enemySightings[p.team][5].visible, false);
});
test("ally AI spotting is shared and keeps an enemy visible after player loses sight", () => {
  visionSetup();
  actors[5].x = 3;
  actors[5].z = 12;
  s.tick = 256;
  updateEnemySightings();
  const record = enemySightings[p.team][5];
  assert.equal(record.visible, true);
  assert.equal(record.x, 3);
  p.yaw = Math.PI;
  actors[5].x = 3.5;
  s.tick++;
  updateEnemySightings();
  assert.equal(record.visible, true);
  assert.equal(record.x, 3.5);
  actors[1].hp = 0;
  s.tick++;
  updateEnemySightings();
  assert.equal(record.visible, false);
  assert.equal(record.x, 3.5);
  assert.equal(record.lostAt, s.tick * dt);
});
test("both bomb teams update separate shared enemy knowledge", () => {
  visionSetup();
  p.yaw = Math.PI / 2;
  actors[1].hp = 0;
  actors[5].x = 3;
  actors[5].z = 12;
  actors[5].yaw = -Math.PI / 2;
  actors[6].x = 3;
  actors[6].z = 14;
  actors[6].yaw = -Math.PI / 2;
  updateEnemySightings();
  assert.equal(enemySightings[1][5].visible, true);
  assert.equal(enemySightings[2][0].visible, true);
  assert.deepEqual(
    [enemySightings[2][0].x, enemySightings[2][0].z],
    [p.x, p.z],
  );
});
test("multiple enemy sightings are independent and fade on the requested timeline", () => {
  visionSetup();
  actors[1].hp = 0;
  actors[6].x = 10;
  actors[6].z = 11;
  updateEnemySightings();
  assert.equal(enemySightings[p.team][5].visible, true);
  assert.equal(enemySightings[p.team][6].visible, false);
  assert.equal(sightingOpacity(10, 10.5), 1);
  assert.equal(sightingOpacity(10, 11), 1);
  assert.equal(sightingOpacity(10, 11.5), 0.5);
  assert.equal(sightingOpacity(10, 12), 0);
  assert.equal(sightingOpacity(10, 12.1), 0);
});
test("bot profiles improve distinct perception, aim, hearing and control skills", () => {
  assert.equal(botProfile().reactionSeconds, botDifficultyProfiles[2].reactionSeconds);
  for (let i = 1; i < botDifficultyProfiles.length; i++) {
    const previous = botDifficultyProfiles[i - 1],
      current = botDifficultyProfiles[i];
    assert.ok(current.reactionSeconds < previous.reactionSeconds);
    assert.ok(current.aimRate > previous.aimRate);
    assert.ok(current.initialError < previous.initialError);
    assert.ok(current.tracking > previous.tracking);
    assert.ok(current.prediction > previous.prediction);
    assert.ok(current.headChance > previous.headChance);
    assert.ok(current.hearing >= previous.hearing);
    assert.ok(current.step > previous.step);
    assert.ok(current.crouch >= previous.crouch);
    assert.ok(current.walk > previous.walk);
  }
  assert.ok(botDifficultyProfiles[2].crouch < botDifficultyProfiles[3].crouch);
  assert.ok(botDifficultyProfiles[3].crouch > 0);
  setBotDifficulty(5);
  assert.equal(botProfile(), botDifficultyProfiles[4]);
  assert.ok(actors.slice(1).every((actor) => !("difficulty" in actor)));
  start(true, 1);
  assert.equal(botProfile(), botDifficultyProfiles[4]);
  assert.ok(actors.slice(1, 10).every((actor) => !("difficulty" in actor)));
  setBotDifficulty(3);
});
test("higher bot level corrects an identical aim error faster", () => {
  const remainingError = (level) => {
    start(true, 1);
    setBotDifficulty(level);
    s.count = 2;
    Object.assign(p, {
      team: 2,
      hp: 100,
      x: 0,
      y: 0,
      z: 3,
      eye: 1.6,
      yaw: Math.PI,
      pitch: 0,
      safe: 0,
    });
    const bot = actors[1];
    Object.assign(bot, {
      team: 1,
      hp: 100,
      x: 0,
      y: 0,
      z: 5,
      eye: 1.6,
      yaw: 0.5,
      pitch: -0.2,
      safe: 0,
      target: 0,
      aimTarget: 0,
      aimYaw: 0.5,
      aimPitch: -0.2,
      reaction: 1000,
      cool: 1000,
      reload: 0,
    });
    for (let i = 0; i < 5; i++) {
      s.tick++;
      updateBot(bot);
    }
    const error = Math.abs(bot.aimYaw);
    setBotDifficulty(3);
    return error;
  };
  assert.ok(remainingError(5) < remainingError(1));
});
test("step shooting alternates stationary shots with lateral steps", (t) => {
  t.mock.method(Math, "random", () => 0.5);
  try {
    for (const [level, gun] of [[1, 0], [3, 2], [6, 0], [6, 1]]) {
      start(true, 1);
      setBotDifficulty(level);
      s.count = 2;
      s.carrier = -1;
      Object.assign(p, { team: 1, hp: 10000, x: 0, y: 0, z: 2, safe: 0 });
      const bot = actors[1];
      Object.assign(bot, {
        team: 2, gun, x: 0, y: 0, z: 5, yaw: 0, pitch: 0, vx: 1, vz: -2,
        safe: 0, switchTicks: 12, cool: 0, reload: 0, target: -1, nade: -1,
      });
      bot.ammo[gun] = 10;
      s.tick = botProfile(level).scanTicks - 2;
      let shots = 0, side = 0, previousSide = 0;
      for (let i = 0; i < 500 && shots < 3; i++) {
        const { x, z } = bot, ammo = bot.ammo[gun];
        const dx = p.x - x, dz = p.z - z;
        tick();
        assert.equal(bot.target, p.id);
        if (bot.ammo[gun] < ammo) {
          assert.equal(Math.hypot(bot.vx, bot.vz), 0);
          assert.equal(Math.hypot(bot.x - x, bot.z - z), 0);
          if (shots > 0) {
            assert.ok(side);
            if (previousSide) assert.equal(side, -previousSide);
            previousSide = side;
            side = 0;
          }
          shots++;
        } else if (bot.x !== x || bot.z !== z) {
          if (!shots) {
            // Keep the approach direction but run as soon as the enemy is spotted.
            const step = movementTuning.runSpeed * dt / Math.sqrt(5);
            assert.ok(Math.abs(bot.x - x - step) < 1e-8);
            assert.ok(Math.abs(bot.z - z + 2 * step) < 1e-8);
            continue;
          }
          const mx = bot.x - x, mz = bot.z - z;
          assert.ok(Math.abs(Math.hypot(mx, mz) - movementTuning.runSpeed * dt) < 1e-8);
          assert.ok(Math.abs(dx * mx + dz * mz) < 1e-10);
          const currentSide = Math.sign(dx * mz - dz * mx);
          if (side) assert.equal(currentSide, side);
          side = currentSide;
        }
      }
      assert.equal(shots, 3);
    }
  } finally {
    setBotDifficulty(3);
  }
});
test("bots investigate remembered gunshot positions without seeing the shooter", () => {
  start(false, 1);
  setBotDifficulty(5);
  s.count = 2;
  Object.assign(p, {
    team: 2,
    hp: 100,
    x: 0,
    y: 0,
    z: 18,
    yaw: Math.PI,
    pitch: 0,
    safe: 0,
  });
  const bot = actors[1];
  Object.assign(bot, {
    team: 1,
    hp: 100,
    x: 0,
    y: 0,
    z: 12,
    yaw: 0,
    safe: 0,
  });
  const random = Math.random;
  Math.random = () => 0;
  try {
    input.shot = true;
    tick();
  } finally {
    Math.random = random;
    setBotDifficulty(3);
  }
  assert.ok(botNoiseEvents.some((event) => event.actor === 0 && event.id === 0));
  assert.equal(bot.target, -1);
  assert.equal(bot.heardTarget, 0);
  assert.ok(bot.heardUntil > s.tick);
  assert.ok(bot.walkUntil > s.tick);
});
test("all ten bot levels complete a controlled combat encounter", (t) => {
  const originalRandom = Math.random,
    killTicks = [];
  try {
    // Use a sustained burst so level-dependent strafe durations do not dominate kill time.
    Math.random = () => 0.499;
    for (let level = 1; level <= 10; level++) {
      start(true, 1);
      setBotDifficulty(level);
      s.count = 2;
      Object.assign(p, {
        team: 2,
        hp: 100,
        armor: 0,
        x: 0,
        y: 0,
        z: 2,
        eye: 1.6,
        vx: 0,
        vy: 0,
        vz: 0,
        safe: 0,
      });
      const bot = actors[1];
      const tracerStart = Math.max(...tracers.map((tracer) => tracer.serial));
      Object.assign(bot, {
        team: 1,
        hp: 100,
        armor: 0,
        x: 0,
        y: 0,
        z: 5,
        eye: 1.6,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: 0,
        pitch: 0,
        safe: 0,
        gun: 0,
        target: -1,
        aimTarget: -1,
        reaction: 0,
        cool: 0,
        reload: 0,
        approach: false,
      });
      const before = s.tick;
      while (p.hp > 0 && s.tick - before < 512) {
        s.tick++;
        if (bot.cool) bot.cool--;
        updateBot(bot);
      }
      assert.equal(p.hp, 0, `level ${level} did not finish the encounter`);
      assert.ok(
        tracers.some((tracer) => tracer.serial > tracerStart && tracer.team === bot.team),
        `level ${level} bot did not emit a tracer`,
      );
      killTicks.push(s.tick - before);
    }
  } finally {
    Math.random = originalRandom;
    setBotDifficulty(3);
  }
  t.diagnostic("kill ticks by level: " + killTicks.join(", "));
  assert.ok(killTicks.every((ticks) => ticks > 0 && ticks < 512));
  assert.ok(killTicks[0] > killTicks[1]);
  assert.ok(killTicks[1] > killTicks[2]);
  assert.ok(killTicks[2] > killTicks[3]);
  assert.ok(killTicks[3] > killTicks[4]);
});
test("jump starts on the first grounded tick and does not repeat", () => {
  duel();
  s.count = 1;
  requestJump(performance.now());
  tick();
  assert.ok(p.vy < 6.2 && p.vy > 5.8);
  assert.ok(p.y > 0);
  tick();
  assert.ok(p.vy < 6.2 && p.vy > 0);
});
test("late jump press is buffered through landing and consumed once", () => {
  duel();
  s.count = 1;
  Object.assign(p, { y: 0.02, vy: -2 });
  requestJump(performance.now());
  tick();
  assert.equal(input.jump, false);
  assert.ok(p.y > 0 && p.vy < 0);
  tick();
  assert.equal(p.y, 0);
  assert.equal(p.vy, 6.2);
  tick();
  assert.ok(p.y > 0 && p.vy < 6.2);
});
test("jump buffer expires instead of launching on a later landing", () => {
  duel();
  s.count = 1;
  Object.assign(p, { y: 4, vy: 1 });
  requestJump(performance.now());
  for (let i = 0; i < 13; i++) tick();
  Object.assign(p, { y: 0, vy: 0 });
  tick();
  assert.equal(p.vy, 0);
  assert.equal(p.y, 0);
});
test("fractional camera motion, short coast and single tick counter tap", () => {
  duel();
  s.count = 1;
  input.keys.add("KeyD");
  const preview = cameraPosition(dt / 2, p.yaw);
  assert.ok(preview.x > 0);
  assert.equal(p.x, 0);
  tick();
  assert.equal(p.x, preview.x * 2);
  assert.ok(p.vx > 0.5);
  run(12);
  input.keys.clear();
  const released = p.x;
  run(5);
  assert.ok(p.x > released && p.vx > 0 && p.vx < 3);
  const coast = p.x;
  input.keys.add("KeyA");
  tick();
  input.keys.clear();
  run(10);
  assert.ok(p.vx > 0 && p.vx < 1);
  assert.ok(p.x > coast);
  input.keys.add("KeyD");
  run(12);
  input.keys.clear();
  const start = p.x;
  run(24);
  assert.ok(p.vx > 0 && p.vx < 1.5);
  assert.ok(p.x > start && p.x - start < 0.5);
});
test("AK lethal head hit, body survives, wall blocks", () => {
  let b = duel();
  input.shot = true;
  tick();
  assert.equal(b.hp, 0);
  b = duel();
  p.pitch = -0.16;
  input.shot = true;
  tick();
  assert.ok(b.hp > 0 && b.hp < 100);
  b = duel();
  p.x = b.x = 2;
  p.z = 12;
  b.z = 6;
  input.shot = true;
  tick();
  assert.equal(b.hp, 100);
});
test("each firearm applies its configured absolute headshot damage", () => {
  assert.deepEqual(headDamage, [156, 580, 108, 272]);
  const originalRandom = Math.random;
  try {
    Math.random = () => 0.5;
    for (let gun = 0; gun < headDamage.length; gun++) {
      const enemy = duel(gun);
      enemy.hp = 1000;
      enemy.armor = 0;
      p.pitch = 0;
      input.shot = true;
      tick();
      input.shot = false;
      assert.equal(enemy.hp, 1000 - headDamage[gun], `gun ${gun}`);
    }
  } finally {
    Math.random = originalRandom;
    input.shot = false;
  }
});
test("scoped bolt-action body hit and semi-auto trigger", () => {
  const b = duel(1);
  input.zoom = input.shot = true;
  p.pitch = -0.16;
  tick();
  assert.equal(s.zoom, 1);
  assert.equal(b.hp, 0);
  duel();
  input.slot = 2;
  run(34);
  input.held = input.shot = true;
  run(25);
  assert.equal(p.ammo[2], 19);
});
test("camera and feet stay clear of the vertical sides of Heaven", () => {
  duel();
  s.count = 1;
  for (const x of [-19, -15, -9, 9, 15, 19]) {
    for (const side of [-1, 1]) {
      Object.assign(p, { x, z: -17 + side * 2.6, y: 0, vz: 0 });
      input.keys.clear();
      input.keys.add(side > 0 ? "KeyW" : "KeyS");
      run(24);
      assert.ok((p.z + 17) * side >= 2 + actorRadius);
      assert.equal(cameraPosition(dt / 2, 0).z, p.z);
      assert.equal(p.y, 0);
    }
  }
});
test("plant locks the first tick, clears inertia and releases on cancellation", () => {
  s.primary = 0;
  start(true, 1);
  s.buyTicks = 0;
  p.primaryGun = p.gun = 0;
  Object.assign(p, { x: 15, z: -9, vx: 4, vz: 2 });
  input.keys.add("KeyE");
  input.keys.add("KeyW");
  input.shot = input.held = input.jump = true;
  run(12);
  assert.equal(p.use, 12);
  assert.deepEqual([p.x, p.y, p.z, p.vx, p.vz], [15, 0, -9, 0, 0]);
  assert.equal(p.ammo[0], 30);
  input.keys.delete("KeyE");
  tick();
  assert.equal(p.use, 0);
  assert.ok(p.z < -9);
  assert.equal(p.y, 0);
  assert.equal(p.ammo[0], 29);
});
test("kill feed uses the shooter's team and appends the newest kill", () => {
  const enemy = duel();
  input.shot = true;
  tick();
  const first = s.log[0];
  assert.equal(first.ally, true);
  Object.assign(enemy, {
    hp: 100,
    target: 0,
    reaction: 0,
    cool: 0,
    yaw: Math.PI,
    aimYaw: Math.PI,
    aimPitch: -0.1,
    aimTarget: 0,
  });
  p.hp = 1;
  tick();
  assert.equal(s.log[0], first);
  assert.equal(s.log[1].ally, false);
  assert.ok(s.log[1].expiry > first.expiry);
});
test("3s plant, 5s defuse, explosion, timeout", () => {
  start(true, 1);
  s.buyTicks = 0;
  for (let i = 1; i < 10; i++) actors[i].reaction = 99999;
  p.x = -15;
  p.z = -9;
  input.keys.add("KeyE");
  for (let i = 0; i < 384; i++) {
    for (let j = 1; j < 10; j++) actors[j].cool = 100;
    tick();
  }
  assert.ok(s.planted);
  s.time = 1;
  tick();
  assert.equal(s.winner, 1);
  start(true, 2);
  s.buyTicks = 0;
  s.planted = true;
  s.carrier = -1;
  s.bx = p.x;
  s.bz = p.z;
  input.keys.add("KeyE");
  for (let i = 0; i < 640; i++) {
    for (let j = 1; j < 10; j++) actors[j].cool = 100;
    tick();
  }
  assert.equal(s.winner, 2);
  start(true, 2);
  s.buyTicks = 0;
  s.time = 1;
  tick();
  assert.equal(s.winner, 2);
});
test("bomb economy, exact prices, armor, kill reward and weapon pickups", () => {
  start(true, 1);
  assert.equal(s.round, 1);
  assert.equal(p.cash, 1000);
  assert.equal(s.buyTicks, 15 * 128);
  assert.deepEqual(weaponPrices, [3000, 5000, 0, 1000]);
  assert.equal(buyWeapon(0), false);
  assert.equal(p.cash, 1000);
  assert.equal(buyWeapon(3), true);
  assert.equal(p.cash, 0);
  assert.equal(p.sideGun, 3);
  assert.equal(p.gun, 3);
  assert.equal(buyWeapon(3), false);
  assert.equal(p.cash, 0);

  start(true, 1);
  assert.equal(buyArmor(), true);
  assert.equal(p.armor, 100);
  assert.equal(p.cash, 0);
  assert.equal(buyArmor(), false);

  start(true, 1);
  p.cash = 4000;
  assert.equal(buyWeapon(0), true);
  assert.equal(p.cash, 1000);
  assert.equal(buyArmor(), true);
  assert.equal(p.cash, 0);
  assert.equal(p.primaryGun, 0);
  assert.equal(p.armor, 100);

  start(true, 1);
  p.cash = 5000;
  assert.equal(buyWeapon(1), true);
  assert.equal(p.cash, 0);
  assert.equal(p.primaryGun, 1);

  start(true, 1);
  s.buyTicks = 0;
  s.count = 2;
  Object.assign(p, { x: 0, y: 0, z: 6, yaw: 0, team: 1, gun: 0, primaryGun: 0 });
  const enemy = actors[1];
  Object.assign(enemy, {
    x: 0,
    y: 0,
    z: 3,
    team: 2,
    hp: 1,
    armor: 0,
    safe: 0,
    primaryGun: 1,
    sideGun: 3,
    gun: 1,
    reaction: 99999,
    cool: 99999,
  });
  input.shot = true;
  tick();
  input.shot = false;
  assert.equal(enemy.hp, 0);
  assert.equal(enemy.sideGun, 2);
  assert.equal(p.cash, 2000);
  assert.deepEqual(
    droppedWeapons.map((drop) => drop.gun).sort(),
    [1, 3],
  );
  assert.deepEqual(
    [droppedWeapons[0].x, droppedWeapons[0].y, droppedWeapons[0].z],
    [enemy.x, enemy.y, enemy.z],
  );
  tick();
  assert.equal(p.cash, 2000);
  p.x = enemy.x;
  p.z = enemy.z + 1;
  p.yaw = 0;
  p.pitch = 0;
  assert.equal(tryPickup(p), false);
  assert.equal(droppedWeapons.length, 2);
  p.pitch = Math.atan2(-1.38, 1);
  assert.equal(aimedDroppedWeapon(p).gun, 1);
  assert.equal(tryPickup(p), true);
  assert.equal(p.primaryGun, 1);
  assert.equal(p.gun, 1);
  assert.deepEqual(
    droppedWeapons.map((drop) => drop.gun).sort(),
    [0, 3],
  );
});
test("buying a replacement drops the owned same-slot weapon atomically", () => {
  start(true, 1);
  p.cash = 3000;
  assert.equal(buyWeapon(0), true);
  p.cash = 5000;
  assert.equal(buyWeapon(1), true);
  assert.equal(p.primaryGun, 1);
  assert.equal(droppedWeapons.length, 1);
  assert.equal(droppedWeapons[0].gun, 0);
  assert.equal(droppedWeapons[0].vz, -dropPhysicsTuning.throwSpeed);
  assert.equal(canPickUpDroppedWeapon(p, droppedWeapons[0]), true);

  p.cash = 3000;
  assert.equal(buyWeapon(0), true);
  assert.equal(p.primaryGun, 0);
  assert.deepEqual(droppedWeapons.map((drop) => drop.gun).sort(), [0, 1]);
  const droppedAwp = droppedWeapons.find((drop) => drop.gun === 1);
  assert.ok(droppedAwp);
  assert.equal(canPickUpDroppedWeapon(p, droppedAwp), true);

  const dropsBeforeFailure = droppedWeapons.length;
  p.cash = 4999;
  assert.equal(buyWeapon(1), false);
  assert.equal(p.primaryGun, 0);
  assert.equal(p.cash, 4999);
  assert.equal(droppedWeapons.length, dropsBeforeFailure);

  start(true, 1);
  p.cash = 1000;
  assert.equal(buyWeapon(3), true);
  assert.equal(p.sideGun, 3);
  assert.equal(droppedWeapons.length, 1);
  assert.equal(droppedWeapons[0].gun, 2);
  assert.equal(canPickUpDroppedWeapon(p, droppedWeapons[0]), true);
});
test("bots buy the same affordable loadout at every difficulty", () => {
  const loadouts = [];
  for (let level = 1; level <= 5; level++) {
    setBotDifficulty(level);
    start(true, 1);
    assert.ok(
      actors.slice(1, 10).every((a) => a.cash === 0 && a.armor === 100),
    );
    for (const bot of actors.slice(1, 10)) bot.cash = 6000;
    s.winner = 2;
    s.end = 1;
    tick();
    loadouts.push(
      actors.slice(1, 10).map((a) => [a.cash, a.armor, a.primaryGun, a.sideGun]),
    );
  }
  for (const loadout of loadouts.slice(1)) assert.deepEqual(loadout, loadouts[0]);
  assert.ok(
    loadouts[0].every(
      ([cash, armor, primary, side]) =>
        cash === 1000 && armor === 100 && primary === 1 && side === 3,
    ),
  );
});
test("player pickup needs a valid crosshair and cannot trigger by proximity", () => {
  start(true, 1);
  s.buyTicks = 0;
  s.count = 1;
  Object.assign(p, {
    x: 0,
    y: 0,
    z: 6,
    eye: 1.6,
    yaw: 0,
    pitch: 0,
    hp: 100,
    primaryGun: 0,
    gun: 0,
  });
  droppedWeapons.push({ id: 703, gun: 1, x: 0, y: 0, z: 2 });
  assert.equal(tryPickup(p), false);
  p.pitch = Math.atan2(-1.38, 4);
  assert.equal(aimedDroppedWeapon(p), undefined);
  input.pickup = true;
  tick();
  assert.equal(p.primaryGun, 0);
  assert.equal(droppedWeapons.some((drop) => drop.id === 703), true);
  input.pickup = false;
  droppedWeapons[0].z = 4;
  p.pitch = Math.atan2(-1.38, 2);
  tick();
  assert.equal(p.primaryGun, 0);
  assert.equal(droppedWeapons.some((drop) => drop.id === 703), true);
  p.pitch = 0;
  p.yaw = 0.4;
  input.pickup = true;
  tick();
  assert.equal(p.primaryGun, 0);
  assert.equal(droppedWeapons.some((drop) => drop.id === 703), true);
  input.pickup = false;
  p.yaw = 0;
  p.pitch = Math.atan2(-1.38, 2);
  input.pickup = true;
  tick();
  assert.equal(p.primaryGun, 1);
  assert.equal(droppedWeapons.some((drop) => drop.id === 703), false);
  assert.equal(droppedWeapons.some((drop) => drop.gun === 0), true);
});
test("dropped weapons inherit aim velocity and settle under fixed-tick gravity", () => {
  const dropWithPitch = (pitch) => {
    start(true, 1);
    s.buyTicks = 0;
    s.count = 1;
    Object.assign(p, {
      x: 0, y: 0, z: 6, eye: 1.6, yaw: 0, pitch, hp: 100,
      primaryGun: 0, sideGun: 2, gun: 0,
    });
    input.drop = true;
    tick();
    return droppedWeapons[0];
  };
  const upward = dropWithPitch(0.55);
  assert.ok(upward.vy > 0);
  assert.ok(upward.vz < 0);
  assert.equal(p.gun, 2);
  assert.equal(p.primaryGun, -1);
  equip(1);
  assert.equal(p.gun, 2);
  run(12);
  assert.ok(upward.y > 0.9);
  run(192);
  assert.equal(upward.vy, 0);
  assert.equal(upward.y, 0);
  assert.equal(Math.hypot(upward.vx, upward.vz), 0);

  const level = dropWithPitch(0);
  assert.ok(level.vz < 0);
  assert.ok(Math.abs(level.vy) < 0.2);

  const downward = dropWithPitch(-0.55);
  assert.ok(downward.vy < -dropPhysicsTuning.gravity / 128);
  assert.ok(downward.vz < 0);

  start(true, 1);
  s.buyTicks = 0;
  s.count = 1;
  Object.assign(p, {
    x: 0, y: 0, z: 6, eye: 1.6, yaw: 0, pitch: 0, hp: 100,
    primaryGun: 0, sideGun: 2, gun: 2,
  });
  input.drop = true;
  tick();
  assert.equal(p.gun, 0);
  assert.equal(p.sideGun, -1);
  assert.equal(canPickUpDroppedWeapon(p, droppedWeapons[0]), true);
});
test("bots walk to a target, aim before pickup and compare purchase prices", () => {
  start(true, 1);
  s.buyTicks = 0;
  s.count = 2;
  for (const actor of actors) actor.hp = 0;
  p.hp = 0;
  const bot = actors[1];
  Object.assign(bot, {
    x: 0,
    y: 0,
    z: 6,
    eye: 1.6,
    yaw: 0,
    pitch: 0,
    hp: 100,
    primaryGun: 0,
    sideGun: 2,
    gun: 0,
    target: -1,
    aimTarget: -1,
    aimYaw: 0,
    aimPitch: 0,
  });
  droppedWeapons.push({ id: 700, gun: 0, x: 0, y: 0, z: 6 });
  s.tick++;
  updateBot(bot);
  assert.equal(bot.primaryGun, 0);
  assert.equal(droppedWeapons.some((drop) => drop.id === 700), true);
  droppedWeapons.length = 0;
  bot.primaryGun = -1;
  bot.z = 6;
  bot.vx = bot.vz = 0;
  droppedWeapons.push({ id: 701, gun: 0, x: 0, y: 0, z: 4 });
  droppedWeapons.push({ id: 702, gun: 1, x: 1.1, y: 0, z: 4 });
  const startZ = bot.z;
  for (let i = 0; i < 300 && bot.primaryGun !== 1; i++) {
    s.tick++;
    updateBot(bot);
  }
  assert.ok(bot.z < startZ);
  assert.equal(bot.primaryGun, 1);
  assert.equal(droppedWeapons.some((drop) => drop.id === 702), false);
  assert.equal(droppedWeapons.some((drop) => drop.gun === 2), false);
  assert.equal(droppedWeapons.some((drop) => drop.gun === 0), true);
  droppedWeapons.push({ id: 703, gun: 0, x: bot.x, y: bot.y, z: bot.z });
  for (let i = 0; i < 30; i++) {
    s.tick++;
    updateBot(bot);
  }
  assert.equal(bot.primaryGun, 1);
  assert.equal(droppedWeapons.some((drop) => drop.id === 703), true);
});
test("round stipend, tenth-round side swap and ten-win match stop", () => {
  start(true, 1);
  const startingTeams = actors.slice(0, 10).map((a) => a.team);
  s.winner = 2;
  s.end = 1;
  tick();
  assert.equal(s.round, 2);
  assert.equal(p.cash, 2000);
  for (let i = 2; i <= 10; i++) {
    s.winner = 2;
    s.end = 1;
    tick();
  }
  assert.equal(s.round, 11);
  assert.equal(p.cash, 33500);
  assert.deepEqual(
    actors.slice(0, 10).map((a) => a.team),
    startingTeams.map((team) => 3 - team),
  );
  assert.equal(actors.filter((a) => a.team === 1).length, 5);
  assert.equal(actors.filter((a) => a.team === 2).length, 5);
  assert.equal(p.team, actors[0].team);
  assert.equal(actors[s.carrier].team, 1);
  assert.notEqual(s.carrier, 0);

  start(true, 1);
  s.buyTicks = 0;
  s.t = 9;
  for (const actor of actors.slice(5, 10)) actor.hp = 0;
  tick();
  assert.equal(s.t, 10);
  assert.equal(s.matchWinner, 1);
  const finalRound = s.round;
  for (let i = 0; i < 500; i++) tick();
  assert.equal(s.round, finalRound);
  assert.equal(s.matchWinner, 1);
});
test("FFA respawn delay, stable spawns, occlusion", () => {
  start(false, 1);
  assert.equal(s.count, 8);
  assert.equal(new Set(actors.slice(0, 8).map((a) => a.team)).size, 8);
  p.hp = 0;
  p.dead = 320;
  run(319);
  assert.equal(p.hp, 0);
  tick();
  assert.equal(p.hp, 100);
  assert.ok(!blocked(p.x, p.z));
  assert.ok(trace(0, 1, 4, 0, 0, -1) < 4);
});
test("buy time and round time both advance during the purchase phase", () => {
  start(true, 1);
  s.count = 1;
  s.buyTicks = 3;
  s.time = 50;
  run(2);
  assert.equal(s.buyTicks, 1);
  assert.equal(s.time, 48);
  tick();
  assert.equal(s.buyTicks, 0);
  assert.equal(s.time, 47);
  assert.equal(buyWeapon(0), false);
});
test("player shots publish visible tracers along the actual shot direction", () => {
  duel();
  const previous = Math.max(...tracers.map((tracer) => tracer.serial));
  input.shot = true;
  tick();
  input.shot = false;
  const tracer = tracers.find((entry) => entry.serial > previous);
  assert.ok(tracer);
  assert.equal(tracer.team, p.team);
  assert.ok(tracer.endZ < tracer.z);
  assert.ok(Math.hypot(tracer.endX - tracer.x, tracer.endY - tracer.y, tracer.endZ - tracer.z) > 1);
});
test("live characters block player movement without overlap", () => {
  for (const ally of [true, false]) {
    start(false, 1);
    s.count = 2;
    for (const actor of actors.slice(1)) actor.hp = 0;
    const bot = actors[1];
    Object.assign(p, { x: 0, y: 0, z: 6, vx: 0, vz: 0, yaw: 0, safe: 10000 });
    Object.assign(bot, {
      x: 0, y: 0, z: 4, hp: 100, team: ally ? p.team : p.team + 1, safe: 10000,
    });
    input.keys.add("KeyW");
    for (let i = 0; i < 240; i++) {
      tick();
      assert.ok(
        Math.hypot(p.x - bot.x, p.z - bot.z) >= actorRadius * 2 - 0.02,
        `${ally ? "ally" : "enemy"} bot overlap at tick ${i}`,
      );
    }
    input.keys.clear();
  }
});
test("unused grenades drop on death and can be picked up with an empty slot", () => {
  for (const bomb of [true, false]) {
    start(bomb, 1);
    s.buyTicks = 0;
    s.count = 2;
    Object.assign(p, { x: 0, y: 0, z: 19, yaw: 0, pitch: 0, team: 1, gun: 0, primaryGun: 0, nade: 1 });
    const victim = actors[1];
    Object.assign(victim, {
      x: 0, y: 0, z: 16, team: 2, hp: 1, armor: 0, safe: 0,
      primaryGun: 0, sideGun: 2, gun: 0, nade: 0, nadeEquipped: bomb,
    });
    input.shot = true;
    tick();
    input.shot = false;
    assert.equal(victim.hp, 0);
    assert.equal(victim.nade, -1);
    const drop = droppedWeapons.find(d => d.nade === 0);
    assert.ok(drop && Math.hypot(drop.x - victim.x, drop.z - victim.z) < 1);
    Object.assign(p, { x: drop.x, z: drop.z + 1, pitch: Math.atan2(-1.38, 1) });
    assert.equal(tryPickup(p, drop.id), false);
    assert.equal(p.nade, 1);
    p.nade = -1;
    assert.equal(tryPickup(p, drop.id), true);
    assert.equal(p.nade, 0);
    assert.equal(p.gun, 0);
    assert.equal(droppedWeapons.some(d => d.nade === 0), false);
  }
});
test("bomb-round deaths drop weapons and respawn with only the free pistol", () => {
  start(true, 1);
  s.buyTicks = 0;
  s.count = 2;
  Object.assign(p, { x: 0, y: 0, z: 6, yaw: 0, pitch: 0, team: 1, gun: 0 });
  const victim = actors[1];
  Object.assign(victim, {
    x: 0, y: 0, z: 3, team: 2, hp: 1, armor: 0,
    primaryGun: 0, sideGun: 3, gun: 0, safe: 0,
  });
  input.shot = true;
  tick();
  input.shot = false;
  assert.equal(victim.hp, 0);
  assert.deepEqual(droppedWeapons.map((drop) => drop.gun).sort(), [0, 3]);
  s.end = 1;
  s.winner = 1;
  tick();
  assert.equal(victim.hp, 100);
  assert.equal(victim.primaryGun, -1);
  assert.equal(victim.sideGun, 2);
  assert.equal(victim.gun, 2);
});
