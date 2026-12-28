import test from "node:test";
import assert from "node:assert/strict";
import { equipmentFor, matchSounds } from "../src/equipment.ts";
import { loads, gunNames } from "../src/loads.ts";
import { nadeNames, HOLE_CHARGE, REMOTE, FRAG } from "../src/grenade.ts";
import { prepareTactics, attackPlan } from "../src/tactics.ts";
import { state } from "../src/game.ts";

const actor = load => ({ loadId: load.name, gun: 2, primaryGun: -1, sideGun: 2, nade: -1 });

test("load union includes opponents and bots, without unrelated gear", () => {
  for (const load of loads) {
    const players = Array.from({ length: 10 }, () => actor(load));
    const only = equipmentFor(true, players);
    assert.deepEqual(new Set(only.guns), new Set([2, ...load.weapons]));
    assert.deepEqual(new Set(only.grenades), new Set(load.nades));
    players[9] = actor(loads[1]);
    const union = equipmentFor(true, players);
    assert.deepEqual(new Set(union.guns), new Set([...only.guns, ...loads[1].weapons]));
    assert.deepEqual(new Set(union.grenades), new Set([...only.grenades, ...loads[1].nades]));
  }
});

test("restored pickups and unrestricted players are included", () => {
  const player = { ...actor(loads[0]), primaryGun: 1, nade: REMOTE };
  const restored = equipmentFor(true, [player]);
  assert.ok(restored.guns.includes(1) && restored.grenades.includes(REMOTE));
  const unrestricted = equipmentFor(true, [player, { ...player, loadId: null }]);
  assert.equal(unrestricted.guns.length, gunNames.length);
  assert.equal(unrestricted.grenades.length, nadeNames.length);
  assert.deepEqual(equipmentFor(true), unrestricted);
  assert.deepEqual(equipmentFor(false).guns, unrestricted.guns);
});

test("reuse shared shot sounds and omit unused audio and menu music", () => {
  const ids = matchSounds({ guns: [4, 6, 7], grenades: [HOLE_CHARGE, REMOTE], bomb: false });
  assert.equal(new Set(ids).size, ids.length);
  for (const id of [3, 22, 4, 15, 7, 16, 18 + FRAG]) assert.ok(ids.includes(id));
  for (const id of [0, 1, 2, 8, 17, 18, 20, 21]) assert.ok(!ids.includes(id));
});

test("preparing and reusing bot plans does not advance the match", () => {
  const tick = state.tick;
  assert.equal(prepareTactics(Infinity, false), 1);
  assert.equal(prepareTactics(Infinity, true), 1);
  const plan = attackPlan(0);
  assert.equal(prepareTactics(0, true), 1);
  assert.equal(attackPlan(0), plan);
  assert.equal(state.tick, tick);
});
