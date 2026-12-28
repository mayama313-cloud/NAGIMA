import assert from "node:assert/strict";

globalThis.location = { search: "?arena=egypt" };
const { actors, mapPings, start, state, tick, updateBot } = await import("../src/game.ts");
const { actorRadius, floorAt, canMoveTo, getCtAngles, mapId } = await import("../src/world.ts");
assert.equal(mapId, "egypt");

// Exercise actual squad assignments and physics, without ping overrides.
for (const seed of [1, 4]) {
  let random = seed;
  Math.random = () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  start(true, seed % 2 + 1);
  state.buyTicks = 0;
  const previous = actors.map(() => ({ vx: 0, vz: 0, reversals: 0 }));
  const angles = getCtAngles();
  for (let i = 0; i < 2900; i++) {
    tick();
    const assigned = [];
    for (const a of actors.slice(1)) {
      const prev = previous[a.id];
      prev.reversals = a.vx * prev.vx + a.vz * prev.vz < -1 ? prev.reversals + 1 : 0;
      assert.ok(prev.reversals < 6, `bot ${a.id} oscillating at tick ${i}`);
      prev.vx = a.vx;
      prev.vz = a.vz;
      if (!a.hp || a.team !== 2 || a.ctHoldUntil <= state.tick) continue;
      const spot = angles[a.ctAngleIdx];
      assert.ok(assigned.every(p => Math.hypot(p.x - spot.x, p.z - spot.z) >= 1.5),
        `duplicate guard position at tick ${i}`);
      assigned.push(spot);
    }
  }
}

function pass(name, routes, floor = -2.4) {
  start(true, 1);
  Object.assign(state, { tick: 300, count: routes.length + 1, buyTicks: 0, carrier: 0 });
  const bots = actors.slice(1, state.count);
  const orders = routes.map(([x, z, gx, gz], i) => {
    const a = bots[i];
    Object.assign(a, { team: 1, hp: 100, x, z, y: floorAt(x, z, floor), vy: 0, nade: -1 });
    if (gx === undefined) return;
    const goal = { x: gx, z: gz, y: floorAt(gx, gz, floor) };
    const pin = { kind: "go", team: 1, bot: a.id, goal, until: 2000, ...goal };
    mapPings.push(pin);
    return pin;
  });
  for (let tick = 0; tick < 400; tick++) {
    state.tick++;
    for (const [i, a] of bots.entries()) {
      if (orders[i]?.bot !== undefined) updateBot(a);
      assert.ok(canMoveTo(a.x, a.z, a.y), name);
      for (const b of bots.slice(0, i))
        assert.ok(Math.hypot(b.x - a.x, b.z - a.z) >= 2 * actorRadius - 1e-6, name);
    }
    if (orders.every(pin => pin?.bot === undefined)) return;
  }
  assert.fail(name + " blocked at " + bots.map(a => [a.x, a.z]));
}

pass("stairs", [[-4.5, 13, -4.5, 5], [-4.5, 5, -4.5, 13]]);
pass("wall", [[5, -1.6, 10, -1.6], [10, -1.6, 5, -1.6]]);
pass("stationary", [[1, 0, 8, 0], [4, 0]]);
pass("crossing", [[-4.5, 4, -4.5, -2], [-1, 0, -5.5, 0]]);
pass("surface", [[-4, 19, 4, 19], [4, 19, -4, 19]], 0);
pass("near contact", [[4, 0, 9, 0], [4.69, 0, 0, 0]]);
pass("group", [[1, 0, 9, 0], [0, 0, 8, 0], [8, 0, 0, 0]]);
pass("door", [[15, -5.75, 20, -5.75], [20, -5.75, 15, -5.75]]);
pass("door near wall, reversed", [[17.8, -6.1, 15, -6.1], [17.1, -6.1, 20, -6.1]]);

// Dropped C4 uses a separate route planner. Run the round until pickup, including
// collision resolution, stair transitions and the queue of trailing teammates.
function recover(starts, bx, bz, seconds = 8) {
  start(true, 1);
  Object.assign(state, { buyTicks: 0, carrier: -1, bx, bz, bombY: floorAt(bx, bz), time: seconds * 128 });
  for (const a of actors) a.hp = 0;
  Object.assign(actors[5], { hp: 100, safe: 9999, x: 23, z: -25 });
  for (const [i, [x, z]] of starts.entries())
    Object.assign(actors[i + 1], { x, z, y: floorAt(x, z), vy: 0, hp: 100, nade: -1, safe: 0 });
  for (let i = 0; i < seconds * 128 && state.carrier < 0 && !state.end; i++) tick();
  assert.ok(state.carrier > 0 && actors[state.carrier].recoveredBomb,
    `C4 at ${bx},${bz} not recovered from ${JSON.stringify(starts)}`);
}

recover([[-4.5, 14.4]], -21, 14);
recover([[-4.48, 14.42], [-3.3, 14.39], [-5.64, 14.02]], -21, 14);
recover([[-4.5, 10], [-4.5, 11], [-4.5, 12]], -21, 14);
recover([[-9.5, 10.5], [-10.5, 10.5], [-11.5, 10.5]], 3.5, 9.5);
recover([[-1, 15], [0, 15], [1, 15]], -21, 17, 15);
