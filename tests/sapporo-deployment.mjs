import assert from "node:assert/strict";

// Load a fresh simulation because the test runner shares the default map.
globalThis.location = { search: "?arena=sapporo" };
let seed = 1;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const { actors, setBotDifficulty, start, state, tick } = await import("../src/game.ts");
const { mapId, mapInfo } = await import("../src/world.ts");
assert.equal(mapId, "sapporo");

// High route diversity sends a flanker to a waypoint west of center via the
// eastern exit. Lower levels pick their own guard angles instead of ambushes.
for (const [level, team, site] of [[10, 1, 0], [1, 2, 1], [4, 1, 1], [4, 2, 0]]) {
  seed = level + team;
  setBotDifficulty(level);
  start(true, team);
  Object.assign(state, { buyTicks: 0, site });
  const deployed = new Set();
  const guarded = new Set();
  const bots = actors.slice(1, state.count);
  for (let i = 0; i < 14 * 128 && !state.planted && !state.end; i++) {
    tick();
    for (const a of bots) {
      if (a.hp <= 0) continue;
      if (a.team === 1 ? a.z < 21 : a.z > -21) deployed.add(a.id);
      if (a.team !== 2) continue;
      for (const target of mapInfo.sites)
        if (Math.hypot(target.x - a.x, target.z - a.z) < 12) guarded.add(target);
    }
    if (deployed.size === bots.length && guarded.size === 2) break;
  }
  const scenario = `Lv.${level}, team ${team}, site ${site}`;
  for (const a of bots)
    assert.ok(deployed.has(a.id), `${scenario}: bot ${a.id} stuck at ${a.x}, ${a.z}`);
  assert.equal(guarded.size, 2, scenario);
}
