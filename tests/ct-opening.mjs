// node tests/ct-opening.mjs [map] [rounds]
import assert from "node:assert/strict";
globalThis.location = { search: "?arena=" + (process.argv[2] ?? "ascent") };
const { actors, start, tick, state: s, setBotDifficulty, movementTuning } = await import("../src/game.ts");
const { mapInfo, mapId, resetWalls, inPlantSite } = await import("../src/world.ts");
let seed;
Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
const rounds = Number(process.argv[3] || 4);
const index = a => inPlantSite(a.x, a.z, a.y) ? mapInfo.sites.findIndex(site =>
  Math.max(Math.abs(site.x - a.x), Math.abs(site.z - a.z)) < site.half) : -1;
for (let i = 0; i < rounds; i++) {
  seed = 73 + i;
  resetWalls();
  setBotDifficulty([1, 4, 7, 10][i % 4]);
  start(true, i % 2 + 1);
  const defenders = actors.filter(a => a.id && a.team === 2);
  const entered = new Set();
  const first = mapInfo.sites.map(() => null);
  let run = 0, after = 0, fight = 0, combatRuns = 0;
  for (let n = 0; n <= 1280; n++) {
    if (n) tick();
    for (const a of defenders) {
      if (!a.hp) continue;
      const site = index(a);
      if (site >= 0) {
        first[site] ??= n;
        entered.add(a.id);
      }
      if (entered.has(a.id)) {
        after++;
        if (Math.hypot(a.vx, a.vz) > movementTuning.walkSpeed + 1e-6) run++;
      }
      if (n && a.pace.contact === s.tick && Math.hypot(a.vx, a.vz) > 0.1) {
        fight++;
        if (a.pace.mode === "run") combatRuns++;
      }
    }
  }
  const counts = mapInfo.sites.map((_, j) => defenders.filter(a => a.hp && index(a) === j).length);
  const assigned = mapInfo.sites.map((_, j) => defenders.filter(a => a.ctPost?.site === j).length);
  console.log(JSON.stringify({ mapId, i, first, counts, assigned, run, after, fight, combatRuns }));
  if (process.env.CT_TRACE) console.log(defenders.map(a => [a.id, a.x.toFixed(1), a.z.toFixed(1),
    a.hp, a.ctPost?.x, a.ctPost?.z, a.ctPost?.arrived, a.pace.mode]));
  if (!process.env.CT_BASELINE) {
    assert.equal(defenders.filter(a => a.ctPost?.site === "mid").length, 1);
    const pushes = defenders.filter(a => a.ctPost?.site === "push").length;
    assert.equal(assigned.reduce((sum, n) => sum + n, 0) + 1 + pushes, defenders.length);
    assert.equal(actors[0].ctPost, undefined);
    assert.ok(actors.every(a => a.team !== 1 || !a.ctPost));
    assert.equal(combatRuns, fight);
    assert.ok(Math.max(...assigned) - Math.min(...assigned) <= 1);
    assert.ok(counts.some(Boolean));
    assert.ok(counts.every(n => n < defenders.length));
  }
}
