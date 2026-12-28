import test from "node:test";
import assert from "node:assert/strict";
import { actors, droppedWeapons, input, p, start, state as s, tick, equip } from "../src/game.ts";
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

function holdObjectiveItem() {
  input.keys.add("KeyE");
  tick();
  input.keys.delete("KeyE");
  tick();
}

test("G drops the equipped C4 without dropping the gun or immediately picking C4 back up", () => {
  setup();
  holdObjectiveItem();
  assert.ok(p.bombEquipped);
  const gun = p.gun;
  input.drop = true;
  tick();
  assert.equal(s.carrier, -1);
  assert.equal(p.bombEquipped, false);
  assert.equal(p.gun, gun);
  assert.equal(droppedWeapons.length, 0);
  assert.equal(s.bx, p.x);
  assert.equal(s.bz, p.z - 1);
  for (let i = 0; i < 191; i++) tick();
  assert.equal(s.carrier, -1);
  tick();
  assert.equal(s.carrier, p.id);
});

test("a teammate can immediately take dropped C4 even when a wall blocks the drop", () => {
  setup();
  Object.assign(p, { x: 0, z: 16.5, yaw: 0 });
  holdObjectiveItem();
  Object.assign(actors[1], { x: 1, z: 16.5, hp: 100, team: 1, blind: 100 });
  input.drop = true;
  tick();
  assert.equal(s.bz, p.z);
  assert.equal(s.carrier, 1);
});

test("G keeps the defuse kit in hand and does not drop the underlying gun", () => {
  start(true, 2);
  holdObjectiveItem();
  assert.ok(p.kitEquipped);
  const gun = p.gun;
  input.drop = true;
  tick();
  assert.ok(p.kitEquipped && p.hasKit);
  assert.equal(p.gun, gun);
  assert.equal(droppedWeapons.length, 0);
});
