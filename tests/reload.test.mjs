import test from "node:test";
import assert from "node:assert/strict";
import { cap, guns, input, isPrimary, p, reloadTimeOf, start, state, tick } from "../src/game.ts";

function setup(gun) {
  start(false, 1);
  state.count = 1;
  Object.assign(p, {
    gun, primaryGun: isPrimary(gun) ? gun : 0, sideGun: isPrimary(gun) ? 2 : gun,
    knifeOwned: true, nade: 0, switchTicks: 0, cool: 0, safe: 0,
  });
  p.ammo.fill(1);
  p.reserve[gun] = 2;
}

function advance(n) {
  for (let i = 0; i < n; i++) tick();
}

for (const [gun, name] of guns.entries()) {
  const own = isPrimary(gun) ? 1 : 2;
  for (const slot of [3, 4, 3 - own]) {
    test(`${name} cancels automatic reload when switching to slot ${slot}`, t => {
      setup(gun);
      const sound = t.mock.method(state, "sound", () => {});
      input.shot = true;
      tick();
      assert.equal(p.ammo[gun], 0);
      tick();
      const duration = reloadTimeOf(gun);
      assert.equal(p.reload, duration);
      input.slot = slot;
      tick();
      assert.equal(p.reload, 0);
      advance(duration + 2);
      assert.equal(p.ammo[gun], 0);
      assert.equal(p.reserve[gun], 2);
      assert.equal(sound.mock.calls.filter(c => c.arguments[0] === 6).length, 1);

      input.slot = own;
      tick();
      assert.equal(p.gun, gun);
      advance(p.switchTicks - 1);
      assert.equal(p.reload, 0);
      tick();
      assert.equal(p.reload, duration);
      advance(duration);
      assert.equal(p.ammo[gun], gun === 4 ? 1 : cap[gun]);
      assert.equal(p.reserve[gun], 1);
    });
  }

  test(`${name} cancels manual reload without losing ammunition`, () => {
    setup(gun);
    input.reload = true;
    tick();
    assert.equal(p.reload, reloadTimeOf(gun));
    input.slot = 3;
    tick();
    advance(reloadTimeOf(gun));
    assert.equal(p.reload, 0);
    assert.equal(p.ammo[gun], 1);
    assert.equal(p.reserve[gun], 2);
  });
}

test("BirdStone keeps completed shells and cancels the next shell", () => {
  setup(4);
  p.ammo[4] = 0;
  tick();
  advance(reloadTimeOf(4));
  assert.equal(p.reload, reloadTimeOf(4));
  input.slot = 4;
  tick();
  advance(reloadTimeOf(4));
  assert.equal(p.ammo[4], 1);
  assert.equal(p.reserve[4], 1);
  assert.equal(p.reload, 0);
});
