import test from "node:test";
import assert from "node:assert/strict";
import { actors, droppedWeapons, dt, input, movementTuning, start, state as s, tick, updateBot } from "../src/game.ts";
import { mapInfo, floorAt } from "../src/world.ts";

function scenario(team = 2, opponents = 1, site = 0) {
  start(true, 3 - team);
  const { x, z } = mapInfo.sites[site];
  Object.assign(s, {
    count: opponents + 1, buyTicks: 0, time: 40 * 128,
    planted: team === 2, site, bx: x, bz: z, carrier: team === 1 ? 1 : -1,
  });
  for (const a of actors) {
    Object.assign(a, { team: 3 - team, safe: 20000, x: -20, z: 20, y: 0 });
  }
  return Object.assign(actors[1], {
    team, hasKit: team === 2, safe: 0, x, z, y: floorAt(x, z), vy: 0, gun: 2,
    primaryGun: -1, sideGun: 2, nade: -1, armor: 0, armorCost: 0,
  });
}

test("a crouched defender slows down and stands back up while approaching the bomb", () => {
  const bot = scenario();
  Object.assign(s, { bx: 0, bz: 15, time: 1600 });
  Object.assign(bot, { x: 0, y: 0, z: 19, eye: 1.07, crouchUntil: s.tick + 12 });
  function stepSpeed() {
    const { x, z } = bot;
    s.tick++;
    updateBot(bot);
    return Math.hypot(bot.x - x, bot.z - z) / dt;
  }
  for (let i = 0; i < 11; i++)
    assert.ok(Math.abs(stepSpeed() - movementTuning.crouchSpeed) < 1e-6);
  for (let i = 0; i < 12; i++) stepSpeed();
  assert.ok(bot.eye > 1.55);
  assert.ok(Math.abs(stepSpeed() - movementTuning.runSpeed) < 1e-6);
});

test("the last attacker dying cancels clearing and teammate pace matching until defuse", () => {
  const bot = scenario(2, 2);
  Object.assign(s, { bx: 0.5, bz: 15.5, bombY: 0 });
  Object.assign(actors[0], { team: 2, x: -1.5, z: 19, vx: 0, vz: 0 });
  Object.assign(bot, { x: 0, y: 0, z: 19, yaw: 0, hitBearing: Math.PI,
    hitBearingUntil: s.tick + 128, walkUntil: s.tick + 256 });
  assert.ok(actors[2].hp > 0);
  updateBot(bot);
  assert.equal(bot.pace.mode, "stop");
  actors[2].hp = 0;
  for (let i = 0; i < 40; i++) {
    const { x, z } = bot;
    s.tick++;
    updateBot(bot);
    assert.equal(bot.pace.mode, "run");
    assert.ok(Math.abs(Math.hypot(bot.x - x, bot.z - z) / dt - movementTuning.runSpeed) < 1e-6);
    assert.ok(bot.z < z && Math.cos(bot.yaw) > 0.9);
  }
  for (let i = 0; i < 8 * 128 && !s.winner; i++) tick();
  assert.equal(s.winner, 2);
  assert.equal(bot.use, 5 * 128);
});

test("a defuse overrides stealth, a stationary teammate and a closer enemy until cancelled", t => {
  const bot = scenario(1, 3);
  Object.assign(s, { planted: true, carrier: -1, bx: 0, bz: 16.75, bombY: 0 });
  Object.assign(actors[0], { x: 0, z: 16.75, hasKit: true, safe: 0 });
  Object.assign(bot, { x: 0, y: 0, z: 19, yaw: Math.PI, walkUntil: s.tick + 256 });
  Object.assign(actors[2], { team: 1, x: -2, z: 19, blind: 256 });
  Object.assign(actors[3], { x: 1, z: 17.75, safe: 0 });
  input.keys.add("KeyE");
  input.held = true;
  t.after(() => { input.keys.delete("KeyE"); input.held = false; });
  tick();
  assert.equal(actors[0].use, 1);
  const { x, z } = bot;
  tick();
  assert.equal(bot.pace.mode, "run");
  assert.ok(bot.z < z);
  assert.ok(Math.abs(Math.hypot(bot.x - x, bot.z - z) / dt - movementTuning.runSpeed) < 1e-6);
  bot.yaw = 0;
  tick();
  assert.equal(bot.target, 0);
  input.keys.delete("KeyE");
  input.held = false;
  tick();
  tick();
  assert.equal(bot.rally, undefined);
});

function checkEquip(bot) {
  const item = bot.team === 1 ? "bombEquipped" : "kitEquipped";
  assert.equal(bot[item], true);
  assert.equal(bot.use, 0);
  assert.ok(bot.switchTicks > 0);
  const ammo = bot.ammo[bot.gun];
  for (let i = 0; i < 16; i++) {
    assert.equal(bot.use, 0);
    tick();
  }
  assert.equal(bot[item], true);
  assert.equal(bot.ammo[bot.gun], ammo);
  assert.equal(bot.use, 1);
}

for (const team of [1, 2]) {
  test("bots equip before " + (team === 1 ? "planting" : "defusing") + " and stow on completion", () => {
    const bot = scenario(team);
    assert.ok(!bot.bombEquipped && !bot.kitEquipped);
    tick();
    checkEquip(bot);
    const ticks = (team === 1 ? 3 : 5) * 128;
    for (let i = 1; i < ticks - 1; i++) tick();
    assert.equal(bot.use, ticks - 1);
    tick();
    assert.ok(!bot.bombEquipped && !bot.kitEquipped);
    if (team === 1) assert.ok(s.planted);
    else assert.equal(s.winner, 2);
  });

  test("leaving range cancels the held item for team " + team, () => {
    const bot = scenario(team);
    tick();
    checkEquip(bot);
    Object.assign(bot, { x: 0, z: 19, y: 0 });
    tick();
    assert.ok(!bot.bombEquipped && !bot.kitEquipped);
    assert.equal(bot.use, 0);
    assert.ok(bot.switchTicks > 0);
  });
}

test("a bot missing its kit cannot start a defuse", () => {
  const bot = scenario();
  bot.hasKit = false;
  for (let i = 0; i < 32; i++) tick();
  assert.equal(bot.kitEquipped, false);
  assert.equal(bot.use, 0);
});

function drop(gun, dx) {
  const x = s.bx + dx;
  droppedWeapons.push({ id: 900 + gun, gun, ammo: 5, reserve: 1, x, z: s.bz, y: floorAt(x, s.bz) });
}

function finishDefuse() {
  for (let i = 0; i < 40 * 128 && !s.winner; i++) tick();
  assert.equal(s.winner, 2);
}

test("retake chooses the stronger weapon before locking the defuse", () => {
  const bot = scenario();
  drop(5, 0);
  drop(1, 4);
  tick();
  assert.equal(bot.use, 0);
  finishDefuse();
  assert.equal(bot.primaryGun, 1);
});

test("a detour is abandoned when time runs short or another player takes the drop", () => {
  for (const taken of [true, false]) {
    const bot = scenario();
    drop(1, 4);
    tick();
    assert.equal(bot.use, 0);
    if (taken) droppedWeapons.length = 0;
    else s.time = 641 + 16;
    tick();
    checkEquip(bot);
    finishDefuse();
    assert.equal(bot.primaryGun, -1);
  }
});

test("an ongoing defuse continues through new drops and visible enemies", () => {
  const bot = scenario();
  tick();
  checkEquip(bot);
  drop(1, 0);
  Object.assign(actors[0], { safe: 0, x: bot.x, z: bot.z - 1, y: bot.y });
  bot.yaw = 0;
  tick();
  assert.equal(bot.use, 2);
  assert.equal(bot.primaryGun, -1);
});

test("save requires a three-player deficit, 4000 in equipment and income below 4000", () => {
  for (const team of [1, 2]) {
    for (const [opponents, gun, round, save] of [
      [4, 1, 2, true], [3, 1, 2, false], [4, 0, 2, false],
      [4, 1, 3, false], [4, 1, 12, false], [4, 1, 14, true],
    ]) {
      const bot = scenario(team, opponents);
      bot.primaryGun = gun;
      bot.cash = 9000;
      s.round = round;
      tick();
      if (save) assert.ok(!bot.bombEquipped && !bot.kitEquipped && !bot.use);
      else checkEquip(bot);
    }
  }
});

test("save counts the sidearm, remaining armor and grenade and ends if odds improve", () => {
  const bot = scenario(2, 4);
  Object.assign(bot, { primaryGun: 4, sideGun: 3, armor: 10, armorCost: 1000 });
  tick();
  assert.equal(bot.use, 0);
  actors[4].hp = 0;
  tick();
  checkEquip(bot);
  const other = scenario(2, 4);
  Object.assign(other, { primaryGun: 5, sideGun: 3, nade: 0 });
  tick();
  assert.equal(other.use, 0);
});

test("T recovers the dropped bomb and plants on either site despite distractions", () => {
  for (const site of [0, 1]) {
    const bot = scenario(1, 1, site);
    Object.assign(bot, mapInfo.tSpawn, { y: 0, heardUntil: 5000, heardX: 20, heardZ: 20 });
    Object.assign(s, { bx: 5, bz: 19, carrier: -1, time: 20 * 128 });
    drop(1, 5);
    for (let i = 0; i < 20 * 128 && !s.planted && !s.winner; i++) tick();
    assert.ok(s.planted);
  }
});

test("a saving carrier leaves the bomb for a teammate who can still attack", () => {
  const bot = scenario(1, 5);
  s.count = 7;
  bot.primaryGun = 1;
  const mate = actors[6];
  Object.assign(mate, { team: 1, x: bot.x + 1, z: bot.z, y: bot.y, armor: 0, primaryGun: -1 });
  tick();
  assert.equal(s.carrier, mate.id);
  tick();
  checkEquip(mate);
});

test("a last-second retake starts immediately even with a threat and an upgrade nearby", () => {
  const bot = scenario();
  s.time = 640 + 16;
  drop(1, 0);
  Object.assign(actors[0], { safe: 0, x: bot.x, z: bot.z - 1, y: bot.y });
  bot.yaw = 0;
  finishDefuse();
  assert.equal(bot.primaryGun, -1);
});
