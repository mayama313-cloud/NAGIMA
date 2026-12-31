import test from "node:test";
import assert from "node:assert/strict";
import {
  actors, p, state as s, start, botDifficulty, setBotDifficulty, addMapPing, dt, footstepTuning,
  botNoiseEvents, enemySightings, jumpChargeSound, stepGain, updateBot, movementTuning, input, tick,
} from "../src/game.ts";
import { clueRisk, slowSpeed } from "../src/botPace.ts";
import { clearSight } from "../src/world.ts";

function cornerRoute(t) {
  const previous = botDifficulty;
  t.after(() => setBotDifficulty(previous));
  setBotDifficulty(6);
  start(true, 1);
  Object.assign(s, { count: 3, buyTicks: 0, carrier: 0, time: 80 * 128 });
  Object.assign(p, { team: 1, x: 5, z: 0 });
  Object.assign(actors[2], { team: 2, x: 15, z: -14, safe: 0 });
  const bot = Object.assign(actors[1], {
    team: 1, x: -12, z: 14, y: 0, yaw: 0, pitch: 0, nade: -1, safe: 0,
    walkUntil: 3000, runSeconds: footstepTuning.quietSeconds, runLead: footstepTuning.quietLead,
    step: footstepTuning.stepDistance - 0.03,
  });
  assert.equal(addMapPing("go", -16, -11).bot, bot.id);
  return bot;
}

test("each newly opening angle gets a quiet run followed by walking", t => {
  const bot = cornerRoute(t);
  let runs = 0, ticks = 0, waited = false;
  for (let i = 0; i < 600 && runs < 2; i++) {
    s.tick++;
    const { x, z } = bot;
    updateBot(bot);
    const { mode, peek } = bot.pace;
    if (peek && mode === "stop") waited = true;
    if (mode === "run") {
      assert.ok(peek);
      assert.ok(!clearSight(x, bot.y + bot.eye, z, peek.x - x, peek.y + 1.5 - bot.y - bot.eye, peek.z - z));
      assert.ok(Math.abs(Math.hypot(bot.vx, bot.vz) - movementTuning.runSpeed) < 1e-6);
      ticks++;
    } else if (ticks) {
      assert.equal(mode, "walk");
      assert.ok(ticks > 1 && ticks * dt < footstepTuning.quietSeconds);
      ticks = 0;
      runs++;
    }
  }
  assert.ok(waited);
  assert.equal(runs, 2);
  assert.ok(!botNoiseEvents.some(n => n.actor === bot.id && (n.id === 4 || n.id === 15)));
});

test("revealing an enemy during a peek switches directly to combat", t => {
  const bot = cornerRoute(t);
  Object.assign(actors[2], { x: -16, z: 11.1, y: 0 });
  let ran = false;
  for (let i = 0; i < 100 && bot.target < 0; i++) {
    s.tick++;
    updateBot(bot);
    ran ||= bot.pace.mode === "run" && !!bot.pace.peek;
  }
  assert.ok(ran);
  assert.equal(bot.target, 2);
  assert.equal(bot.pace.contact, s.tick);
  assert.equal(bot.pace.peek, undefined);
});

for (const [source, rolls, outcome] of [
  ["map", [0.32], "jump"],
  ["footsteps", [1 / 3, 0.24], "charge"],
  ["gunfire", [1 / 3, 1 / 4], "run"],
  ["expired", [0], "run"],
]) {
  test("corner peek with " + source + " chooses " + outcome, t => {
    const bot = cornerRoute(t);
    bot.runSeconds = bot.runLead = 0;
    const point = { x: -15, y: 0, z: 11 };
    if (source === "map") Object.assign(enemySightings[1][2], point, { visible: true });
    else bot.heardPositions[2] = { ...point, tick: 0, until: source === "expired" ? 0 : 400,
      gun: source === "gunfire" };
    let i = 0;
    t.mock.method(Math, "random", () => rolls[i++] ?? 0.5);
    const advance = () => { s.tick++; updateBot(bot); };
    advance();
    if (outcome === "charge") {
      for (let j = 1; j < 256; j++) advance();
      assert.deepEqual([bot.x, bot.z, bot.vy], [-12, 14, 0]);
      assert.equal(bot.jumpCharge, 2);
      assert.equal(botNoiseEvents.filter(e => e.id === jumpChargeSound).length, 1);
      advance();
      assert.ok(bot.vy > 12);
    } else {
      assert.equal(bot.chargingPeek, false);
      assert.equal(bot.vy > 0, outcome === "jump");
    }
    assert.ok(bot.vx > 0 && bot.vz < 0);
    if (source !== "expired") {
      const gain = outcome === "jump" ? movementTuning.airControlGain : 1;
      assert.ok(Math.abs(Math.hypot(bot.vx, bot.vz) - movementTuning.runSpeed * gain) < 1e-6);
    }
  });
}

for (const [action, vx, vz, jumpPace] of [
  ["release", 4, 0, 0],
  ["turn", 4, 0, 0],
  ["reverse", 0, 4, 0],
  ["walk jump", 4, 0, movementTuning.walkSpeed],
  ["crouch jump", 4, 0, movementTuning.crouchSpeed],
  ["charged turn", 4, 0, movementTuning.runSpeed],
  ["tagged", 0, 0, 0],
  ["knife", 0, 0, 0],
]) {
  test("air control matches the player on " + action, t => {
    start(true, 1);
    Object.assign(s, { count: 2, buyTicks: 0, carrier: -1, bx: 0.5, bz: 11.5 });
    input.keys.clear();
    input.taps.clear();
    t.after(() => input.keys.clear());
    if (action !== "release") input.keys.add("KeyW");
    const bot = actors[1];
    // The bot follows the straight lane north to the bomb. Blindness removes its movement input.
    for (const a of [p, bot]) Object.assign(a, {
      team: 1, hp: 100, safe: 0, gun: 2, nade: -1, yaw: 0, eye: 1.6,
      x: 0.5, z: a === p ? 16.5 : 19.5, y: 0.65, vy: 1, vx, vz, airSeconds: 0.1, jumpPace,
      blind: action === "release" ? 50 : 0, tag: action === "tagged" ? 28 : 0,
      knifeEquipped: action === "knife", knifeSwing: action === "knife" ? 10 : 0,
    });
    tick();
    for (const key of ["vx", "vz", "y", "vy", "airSeconds"])
      assert.ok(Math.abs(bot[key] - p[key]) < 1e-9, key + " " + bot[key] + " vs " + p[key]);
    if (vx) assert.ok(bot.vx > 0);
    if (vz) assert.ok(bot.vz > 0);
    if (jumpPace) assert.ok(Math.hypot(bot.vx, bot.vz) <= jumpPace + 1e-9);
  });
}

function course(t, speed) {
  const previous = botDifficulty;
  t.after(() => setBotDifficulty(previous));
  setBotDifficulty(1);
  start(true, 1);
  Object.assign(s, { count: 2, carrier: -1, bx: 0, bz: 11, buyTicks: 0 });
  Object.assign(p, { x: -1, z: 19, y: 0, vx: speed, vz: 0, safe: 0 });
  return Object.assign(actors[1], { x: 0, z: 19, y: 0, yaw: 0,
    team: 1, safe: 0, nade: -1, switchTicks: 0 });
}

for (const [speed, expected, audible] of [[4.3, 4.3, true], [2.55, 2.55, false], [0, slowSpeed, false]]) {
  test(`bot follows nearby player's pace at ${speed} m/s without freezing`, t => {
    const a = course(t, speed);
    for (let i = 0; i < 110; i++) {
      s.tick++;
      s.time--;
      updateBot(a);
      assert.ok(Math.abs(Math.hypot(a.vx, a.vz) - expected) < 1e-6);
    }
    assert.ok(a.z < 18);
    const steps = botNoiseEvents.filter(n => n.actor === a.id && (n.id === 4 || n.id === 15));
    assert.equal(steps.length > 0, audible);
    if (audible) assert.equal(stepGain(a.id), 1);
    assert.equal(stepGain(p.id), 1);
  });
}

test("brief gaps in teammate walking after a quiet sprint do not trigger a loud step", t => {
  const bot = course(t, movementTuning.walkSpeed);
  Object.assign(bot, { runSeconds: footstepTuning.quietSeconds, runLead: footstepTuning.quietLead,
    step: footstepTuning.stepDistance });
  let runningTicks = 0;
  for (let i = 0; i < 180; i++) {
    p.vx = i === 0 || i === 25 ? movementTuning.walkSpeed : movementTuning.runSpeed;
    s.tick++;
    updateBot(bot);
    if (i === 25) assert.equal(bot.pace.mode, "walk");
    runningTicks = bot.pace.mode === "run" ? runningTicks + 1 : 0;
    if (runningTicks * dt * movementTuning.runSpeed <= footstepTuning.stepDistance) {
      assert.ok(!botNoiseEvents.some(n => n.actor === bot.id && (n.id === 4 || n.id === 15)));
    }
  }
  assert.equal(bot.pace.mode, "run");
  assert.ok(botNoiseEvents.some(n => n.actor === bot.id && (n.id === 4 || n.id === 15)));
});

test("a tagged bot moving below walking speed makes no running step", t => {
  const bot = course(t, movementTuning.runSpeed);
  Object.assign(bot, { tag: 28, runSeconds: footstepTuning.quietSeconds,
    runLead: footstepTuning.quietLead, step: footstepTuning.stepDistance });
  s.tick++;
  updateBot(bot);
  assert.equal(bot.pace.mode, "run");
  assert.ok(Math.hypot(bot.vx, bot.vz) < movementTuning.walkSpeed);
  assert.ok(!botNoiseEvents.some(n => n.actor === bot.id && (n.id === 4 || n.id === 15)));
});

test("a close sound in front matters more than a distant, old or rear clue", () => {
  const risk = (z, age) => clueRisk({ x: 0, z: 0 }, 0, -1, { x: 0, z }, age, 4);
  assert.ok(risk(-24, 0) > 0);
  assert.ok(risk(-6, 0) > risk(-24, 0));
  assert.ok(risk(-6, 0) > risk(6, 0));
  assert.ok(risk(-6, 0) > risk(-6, 2));
  assert.equal(risk(-6, 4), 0);
});

test("combat overrides a walking teammate until contact breaks", t => {
  const a = course(t, movementTuning.walkSpeed);
  const enemy = actors[2];
  s.count = 3;
  Object.assign(enemy, { team: 2, hp: 100, safe: 0, x: 0, y: 0, z: 17 });
  Object.assign(a, { target: 2, strafeUntil: 30, reaction: 0, crouchUntil: 10 });
  s.tick = 1;
  updateBot(a);
  assert.equal(a.pace.mode, "run");
  assert.ok(Math.abs(Math.hypot(a.vx, a.vz) - movementTuning.runSpeed) < 1e-6);
  enemy.hp = 0;
  s.tick++;
  updateBot(a);
  assert.ok(Math.hypot(a.vx, a.vz) <= movementTuning.walkSpeed);
});
