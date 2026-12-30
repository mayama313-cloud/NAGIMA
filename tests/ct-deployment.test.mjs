import test from "node:test";
import assert from "node:assert/strict";
import { actors, network, start, state, tick, movementTuning } from "../src/game.ts";
import { insideSite } from "../src/ctDeployment.ts";
import { mapInfo } from "../src/world.ts";

test("CT posts cover both sites, respect spawn distance and exclude human seats", t => {
  const active = network.active;
  t.after(() => { network.active = active; });
  for (const online of [false, true]) {
    network.active = online;
    for (const team of [1, 2]) {
      start(true, team);
      const defenders = actors.filter(a => a.ctPost);
      assert.equal(defenders.length, team === 2 || online ? 4 : 5);
      assert.ok(defenders.every(a => a.team === 2 && a.id && (!online || a.id !== 5)));
      const sizes = mapInfo.sites.map((_, i) => defenders.filter(a => a.ctPost.site === i).length);
      assert.ok(Math.min(...sizes) >= 1 && Math.max(...sizes) - Math.min(...sizes) <= 1);
      assert.equal(defenders[0].ctPost.site, 0);
      assert.equal(defenders.at(-1).ctPost.site, 1);
      for (const { ctPost } of defenders) assert.ok(insideSite(ctPost, ctPost.site));
      assert.equal(new Set(defenders.map(a => [a.ctPost.x, a.ctPost.z].join(","))).size, defenders.length);
    }
  }
});

test("CT sprint ignores a stationary player and ends at the assigned site", () => {
  start(true, 2);
  for (const a of actors) {
    a.nade = -1;
    if (a.team === 1) a.blind = a.safe = 10000;
  }
  const guards = actors.filter(a => a.ctPost);
  const origin = [actors[0].x, actors[0].z];
  tick();
  assert.ok(guards.every(a => Math.abs(Math.hypot(a.vx, a.vz) - movementTuning.runSpeed) < 1e-6));
  while (state.tick < 10 * 128) tick();
  assert.deepEqual([actors[0].x, actors[0].z], origin);
  for (const a of guards) {
    assert.ok(a.ctPost.arrived && insideSite(a, a.ctPost.site));
    assert.equal(Math.hypot(a.vx, a.vz), 0);
  }
});
