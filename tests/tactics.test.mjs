import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  actors,
  p,
  input,
  state as s,
  start,
  tick,
  spread,
  updateBot,
} from "../src/game.ts";
import { blocked, floorAt, next, trace } from "../src/world.ts";

test("Sapporo attackers clear spawn and defenders cover both approaches before the plant", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("./sapporo-deployment.mjs", import.meta.url))]);
});

test("Sapporo CTs climb cars and finish the defuse at both sites", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("./sapporo-defuse.mjs", import.meta.url))]);
});

const run = (n) => {
  while (n--) tick();
};
function solo() {
  s.primary = 0;
  start(false, 1);
  s.count = 1;
  Object.assign(p, { x: 0, z: 18, yaw: 0, safe: 0 });
}
test("run is audible, walk and crouch silent, tagging recovers", () => {
  const sounds = [];
  s.sound = (id) => sounds.push(id);
  for (const [key, speed] of [
    ["", 5.8],
    ["ShiftLeft", 2.55],
    ["ControlLeft", 1.85],
  ]) {
    solo();
    p.x = 20;
    p.z = 13;
    sounds.length = 0;
    input.keys.add("KeyW");
    if (key) input.keys.add(key);
    run(170);
    assert.ok(Math.abs(-p.vz - speed) < 0.001);
    assert.equal(sounds.includes(4), !key);
    p.tag = 48;
    run(12);
    assert.ok(-p.vz < speed * 0.7);
    run(62);
    assert.ok(Math.abs(-p.vz - speed) < 0.1);
  }
});
test("leaving a diagonal keeps momentum within run speed and brakes per axis", () => {
  solo();
  input.keys.add("KeyD");
  input.keys.add("KeyW");
  run(24);
  input.keys.delete("KeyW");
  tick();
  assert.ok(p.vz < 0 && Math.hypot(p.vx, p.vz) <= 5.8 + 1e-8);
  const forwardSpeed = -p.vz;
  input.keys.add("KeyS");
  tick();
  assert.ok(-p.vz < forwardSpeed && p.vz < 0);
  assert.ok(p.vx > 0 && Math.hypot(p.vx, p.vz) <= 5.8 + 1e-8);
});
test("diagonal and forward braking at arbitrary yaw, no speed overshoot", () => {
  for (const keys of [["KeyW"], ["KeyW", "KeyD"]]) {
    solo();
    p.yaw = 0.61;
    for (const key of keys) input.keys.add(key);
    run(34);
    assert.ok(Math.hypot(p.vx, p.vz) <= 5.8);
    input.keys.clear();
    input.keys.add("KeyS");
    if (keys.length === 2) input.keys.add("KeyA");
    const before = Math.hypot(p.vx, p.vz);
    tick();
    const afterOne = Math.hypot(p.vx, p.vz);
    assert.ok(afterOne < before && afterOne > 0);
    assert.ok(spread(p) > 0.001);
    tick();
    assert.ok(Math.hypot(p.vx, p.vz) < afterOne);
    assert.ok(p.vz < 0);
    run(24);
    assert.ok(Math.hypot(p.vx, p.vz) <= 5.8);
    assert.ok(p.vz > 0);
  }
});
test("both sites, all spawn lines, ramps, stairs and bot navigation", () => {
  for (const side of [-1, 1]) {
    start(true, 1);
    s.buyTicks = 0;
    s.site = side * 15;
    for (const a of actors.slice(0, 5))
      for (const b of actors.slice(5)) {
        assert.ok(trace(a.x, 1.6, a.z, b.x - a.x, 0, b.z - a.z) < 1);
      }
    for (let i = 0; i < 3000; i++) {
      for (const a of actors) a.safe = 100;
      tick();
    }
    for (const a of actors.slice(1, 5))
      assert.ok(
        Math.hypot(a.x - s.site, a.z + 9) < 1.2,
        JSON.stringify([a.id, a.x, a.z]),
      );
    for (const a of actors.slice(5, 7)) assert.equal(a.y, 2.4);
    assert.ok(trace(side * 15, 4, -17, 0, -2.4, 8) >= 1);
    assert.ok(trace(side * 15, 1, -13, 0, 0, -4) < 1);
    solo();
    p.x = side * 5;
    p.z = -17;
    input.keys.add(side === 1 ? "KeyD" : "KeyA");
    run(210);
    assert.equal(p.y, 2.4);
    assert.equal(spread({ ...p, vx: 0, vz: 0 }), 0.001);
    run(140);
    assert.ok(p.y < 1 && p.x * side > 20);
    assert.equal(p.y, floorAt(p.x, p.z));
    solo();
    p.x = side * 21.5;
    p.z = -14;
    input.keys.add("KeyW");
    run(65);
    input.keys.clear();
    input.keys.add(side === 1 ? "KeyA" : "KeyD");
    run(110);
    assert.equal(p.y, 2.4);
  }
});
test("FFA initial and repeat spawns stay out of sight for all eight actors", () => {
  for (let trial = 0; trial < 10; trial++) {
    start(false, 1);
    for (const a of actors.slice(0, 8)) {
      assert.ok(a.hp);
      a.hp = 0;
      a.dead = 1;
      tick();
      if (!a.hp) {
        assert.equal(a.dead, 32);
        continue;
      }
      assert.ok(!blocked(a.x, a.z));
      for (const b of actors.slice(0, 8)) {
        if (a === b || !b.hp) continue;
        assert.ok(Math.hypot(b.x - a.x, b.z - a.z) >= 8.96);
        assert.ok(
          trace(
            b.x,
            b.eye + b.y,
            b.z,
            a.x - b.x,
            1.6 - b.y - b.eye,
            a.z - b.z,
          ) < 1,
        );
      }
    }
  }
});
test("body hit tags a bot, five unique eliminations award one ACE even during win freeze", () => {
  s.primary = 0;
  start(true, 1);
  s.buyTicks = 0;
  p.primaryGun = p.gun = 0;
  p.x = 0;
  p.z = 6;
  const sounds = [];
  s.sound = (id) => sounds.push(id);
  for (let j = 5; j < 10; j++) {
    const target = actors[j];
    Object.assign(target, { x: 0, z: 3 });
    if (j === 5) {
      p.pitch = -0.16;
      input.shot = true;
      tick();
      assert.ok(target.tag > 0 && target.hp < 100);
    }
    p.pitch = p.yaw = p.cool = p.bloom = 0;
    input.shot = true;
    tick();
    assert.equal(target.hp, 0);
    assert.equal(s.kills, j - 4);
    assert.equal(s.ace, j === 9);
  }
  assert.equal(sounds.filter((id) => id === 13).length, 4);
  assert.equal(sounds.filter((id) => id === 14).length, 1);
  assert.equal(s.winner, 1);
  run(300);
  assert.equal(s.killFx, 0);
  run(110);
  assert.equal(s.kills, 0);
  assert.equal(s.ace, false);
});

test("landing on low cover from Heaven cannot trap the player inside the crate", () => {
  solo();
  Object.assign(p, { x: 12, z: -11, y: 2.7, vy: -3 });
  run(60);
  assert.equal(p.y, 1.15);
  assert.ok(!blocked(p.x, p.z, p.y));
  input.keys.add("KeyS");
  run(120);
  assert.equal(p.y, 0);
});
test("unreachable routes are distinct from arrival and do not drive bots into walls", () => {
  assert.equal(next(0, 0, 100, 0), -2);
  start(true, 1);
  s.buyTicks = 0;
  s.planted = true;
  s.bx = 100;
  s.bz = 0;
  s.count = 2;
  Object.assign(p, { team: 1, hp: 100, x: -20, y: 0, z: 20, safe: 1000 });
  const bot = actors[1];
  Object.assign(bot, {
    team: 2, hp: 100, x: 0, y: 0, z: 0, vx: 0, vz: 0,
    safe: 0, target: -1, aimTarget: -1,
  });
  const before = [bot.x, bot.z];
  updateBot(bot);
  assert.deepEqual([bot.x, bot.z], before);
  assert.equal(bot.vx, 0);
  assert.equal(bot.vz, 0);
});
test("CT bot follows a planted spike route and completes the existing defuse", () => {
  start(true, 1);
  s.buyTicks = 0;
  s.planted = true;
  s.bx = 15;
  s.bz = -9;
  s.time = 40 * 128;
  s.count = 2;
  Object.assign(p, { team: 1, hp: 100, x: -20, y: 0, z: 20, safe: 10000 });
  const bot = actors[1];
  Object.assign(bot, {
    team: 2, hp: 100, x: 0, y: 0, z: 0, safe: 0,
    target: -1, aimTarget: -1, use: 0,
  });
  for (let i = 0; i < 2600 && !s.winner; i++) tick();
  assert.equal(s.winner, 2);
  assert.ok(Math.hypot(bot.x - s.bx, bot.z - s.bz) < 2);
});
