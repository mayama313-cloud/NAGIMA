import test from "node:test";
import assert from "node:assert/strict";
import { actors, droppedWeapons, input, p, start, tick, equip } from "../src/game.ts";
import { HOLE_CHARGE, nadeNames, nades } from "../src/grenade.ts";

function setup() {
  start(true, 1);
  for (const a of actors) if (a.id !== 0 && a.id !== 5) a.hp = 0;
  Object.assign(p, { yaw: 0, pitch: 0 });
  droppedWeapons.length = 0;
}

function pickup(drop) {
  for (let i = 0; i < 128; i++) tick();
  p.pitch = Math.atan2(drop.y + 0.22 - p.y - p.eye, p.z - drop.z);
  input.pickup = true;
  tick();
  assert.equal(droppedWeapons.length, 0);
}

for (const gun of [2, 3]) {
  test("drop and recover the only sidearm with its ammo " + gun, () => {
    setup();
    p.gun = p.sideGun = gun;
    p.ammo[gun] = 4;
    p.reserve[gun] = 1;
    input.drop = true;
    tick();
    assert.equal(p.sideGun, -1);
    assert.ok(p.knifeEquipped);
    equip(2);
    input.drop = true;
    tick();
    assert.ok(p.knifeEquipped);
    assert.equal(droppedWeapons.length, 1);
    const [drop] = droppedWeapons;
    assert.deepEqual([drop.gun, drop.ammo, drop.reserve], [gun, 4, 1]);
    pickup(drop);
    assert.equal(p.gun, gun);
    assert.ok(!p.knifeEquipped);
    assert.deepEqual([p.ammo[gun], p.reserve[gun]], [4, 1]);
  });
}

for (const type of nadeNames.keys()) {
  test("drop and recover an inert throwable " + type, () => {
    setup();
    p.nade = type;
    p.nadeBought = true;
    input.slot = 4;
    input.drop = true;
    tick();
    assert.equal(p.nade, -1);
    assert.ok(!p.nadeEquipped && p.nadeBought);
    assert.equal(p.gun, 2);
    const [drop] = droppedWeapons;
    assert.deepEqual([drop.gun, drop.nade], [-1, type]);
    assert.ok(drop.vz < 0);
    pickup(drop);
    assert.equal(p.nade, type);
    assert.equal(nades.length, 0);
  });
}

test("a charging hole charge cannot be dropped and returns to knife without a gun", () => {
  setup();
  input.drop = true;
  tick();
  p.nade = HOLE_CHARGE;
  equip(4);
  p.switchTicks = 0;
  input.shot = true;
  tick();
  assert.ok(p.chargeTicks > 0);
  input.drop = true;
  for (let i = 0; i < 256 && p.chargeTicks; i++) tick();
  assert.ok(p.knifeEquipped);
  assert.equal(p.nade, -1);
  assert.equal(droppedWeapons.length, 1);
});
