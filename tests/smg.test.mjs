import test from "node:test";
import assert from "node:assert/strict";
import {
  actors, buyWeapon, input, p, reloadTimeOf, SMG, smgSound, start, state,
  suppressedRange, tick,
} from "../src/game.ts";

function setup(t) {
  const primary = state.primary, sound = state.sound;
  t.after(() => {
    state.primary = primary;
    state.sound = sound;
    input.held = false;
  });
  state.primary = SMG;
  start(false, 1);
  state.count = 1;
  Object.assign(p, { x: 0, y: 0, z: 19, yaw: 0, pitch: 0, safe: 0, switchTicks: 0 });
  assert.equal(p.gun, SMG);
}

test("SMG costs 1700 and fills the primary slot with 20 rounds and five magazines", t => {
  const primary = state.primary;
  t.after(() => { state.primary = primary; });
  start(true, 1);
  p.cash = 1699;
  assert.equal(buyWeapon(SMG), false);
  p.cash++;
  assert.equal(buyWeapon(SMG), true);
  assert.equal(p.cash, 0);
  assert.equal(p.primaryGun, SMG);
  assert.equal(p.ammo[SMG], 20);
  assert.equal(p.reserve[SMG], 5);
});

test("SMG holds full auto for 20 shots with recoil, short sound range and one magazine per reload", t => {
  setup(t);
  const shots = [];
  state.sound = id => {
    if (id === smgSound) shots.push(state.tick);
  };
  input.held = true;
  for (let i = 0; i < 134; i++) tick();
  input.held = false;
  assert.equal(p.ammo[SMG], 0);
  assert.deepEqual(shots, Array.from({ length: 20 }, (_, i) => shots[0] + i * 7));
  assert.equal(suppressedRange(smgSound), 12);
  assert.ok(p.recoilPitch > 0.2);
  assert.ok(Math.abs(p.recoilYaw) > 0.01);
  for (let i = 0; i <= reloadTimeOf(SMG); i++) tick();
  assert.equal(p.ammo[SMG], 20);
  assert.equal(p.reserve[SMG], 4);
});

for (const [height, damage] of [[1, 25], [1.6, 50]]) {
  test("SMG direct hit at " + height + "m deals " + damage, t => {
    setup(t);
    state.count = 2;
    const target = actors[1];
    Object.assign(target, { team: 2, x: 0, y: 0, z: 17, eye: 1.6, hp: 100, safe: 0, armor: 0 });
    p.team = 1;
    p.pitch = Math.atan2(height - p.eye, 2);
    input.shot = true;
    tick();
    assert.equal(target.hp, 100 - damage);
  });
}
