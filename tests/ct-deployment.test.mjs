import test from "node:test";
import assert from "node:assert/strict";
import { actors, matchSnapshot, network, start, state, tick, movementTuning } from "../src/game.ts";
import { reachedPost } from "../src/ctDeployment.ts";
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
      assert.equal(defenders.filter(a => a.ctPost.site === "mid").length, 1);
      for (const { ctPost: post } of defenders) {
        if (post.site === "mid") assert.ok(Math.hypot(post.x, post.z) < 3);
        else if (post.site === "push")
          assert.ok(Math.hypot(post.x - mapInfo.tSpawn.x, post.z - mapInfo.tSpawn.z) < 5);
        else assert.ok(reachedPost(post, post));
      }
      assert.equal(new Set(defenders.map(a => [a.ctPost.x, a.ctPost.z].join(","))).size, defenders.length);
    }
  }
});

test("CTs vary their actual positions across rounds while covering both sites", t => {
  let seed = 73;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  start(true, 1);
  let previous = [];
  const used = new Set();
  for (let round = 1; round <= 8; round++) {
    for (const a of actors) {
      a.nade = -1;
      if (a.team === 1) a.blind = a.safe = 10000;
    }
    for (let i = 0; i < 1280; i++) tick();
    const guards = actors.filter(a => a.ctPost);
    assert.equal(state.round, round);
    assert.ok(guards.some(a => a.ctPost.site === "mid"));
    assert.ok(guards.every(a => reachedPost(a, a.ctPost)));
    const positions = guards.map(a => ({ x: a.x, z: a.z }));
    const changed = positions.filter(a => previous.every(b => Math.hypot(a.x - b.x, a.z - b.z) > 1));
    assert.ok(changed.length >= 4, `round ${round}: ${changed.length} new positions`);
    for (const a of positions) used.add([Math.floor(a.x), Math.floor(a.z)].join(","));
    previous = positions;
    state.end = 1;
    tick();
  }
  assert.ok(used.size >= 20);
});

test("CT sprint ignores a stationary player and ends at the assigned post", t => {
  t.mock.method(Math, "random", () => 0.5);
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
    assert.ok(a.ctPost.arrived && reachedPost(a, a.ctPost));
    assert.equal(Math.hypot(a.vx, a.vz), 0);
  }
});

test("each team rolls one push per two holds and reserves the carrier and guards", t => {
  let roll;
  t.mock.method(Math, "random", () => roll);
  for (roll of [0.32, 1 / 3, 0.7]) {
    start(true, 2);
    const push = roll < 1 / 3;
    const posts = actors.filter(a => a.ctPost).map(a => a.ctPost.site);
    assert.equal(posts.filter(site => site === "push").length, Number(push));
    assert.ok(posts.includes("mid") && posts.includes(0) && posts.includes(1));
    const { pusher } = matchSnapshot().tRound;
    assert.equal(pusher !== undefined, push);
    if (push) {
      assert.equal(actors[pusher].team, 1);
      assert.notEqual(pusher, state.carrier);
    }
  }
});

test("the assigned attacker reaches CT spawn and then rejoins the site attack", t => {
  let seed = 1;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 30; i++) {
    start(true, 1);
    if (matchSnapshot().tRound.pusher !== undefined) break;
  }
  const { tRound } = matchSnapshot(), bot = actors[tRound.pusher];
  assert.ok(bot && bot.id !== 0);
  for (const a of actors) {
    a.nade = -1;
    if (a.team === 2) a.blind = a.safe = 10000;
  }
  for (let i = 0; i < 30 * 128 && tRound.pusher !== undefined; i++) tick();
  assert.equal(tRound.pusher, undefined);
  assert.ok(Math.hypot(bot.x - mapInfo.ctSpawn.x, bot.z - mapInfo.ctSpawn.z) < 3.1);
});
