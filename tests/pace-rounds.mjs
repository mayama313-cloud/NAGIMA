// node tests/pace-rounds.mjs [rounds per level] [map]
import assert from "node:assert/strict";
globalThis.location = { search: "?arena=" + (process.argv[3] ?? "ascent") };
let seed = 37;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const { actors, p, start, tick, state: s, setBotDifficulty, movementTuning } = await import("../src/game.ts");
const { mapId, resetWalls, mapInfo, blocked } = await import("../src/world.ts");
const rounds = Number(process.argv[2] ?? 8);
const bots = actors.filter(a => a.id % 5);
const speed = a => Math.hypot(a.vx, a.vz);
const walking = a => speed(a) > 0.1 && speed(a) <= movementTuning.walkSpeed + 1e-6;

// Measure using the actual direction after movement, independent of the AI's cached scores.
function approach(a) {
  const ux = a.vx / speed(a), uz = a.vz / speed(a);
  for (const site of mapInfo.sites) {
    const edge = d => Math.max(Math.abs(site.x - a.x - d * ux), Math.abs(site.z - a.z - d * uz)) - site.half;
    if (edge(0) >= 0 && edge(0) < 4 && edge(2) < edge(0)) return "entry";
  }
  for (const side of [-1.45, 1.45]) {
    const wall = d => blocked(a.x + d * ux - side * uz, a.z + d * uz + side * ux, a.y + 0.35, 0.24, 1.1);
    if (wall(0) !== wall(2.5)) return "corner";
  }
}

for (const level of [1, 10]) {
  setBotDifficulty(level);
  const metrics = {};
  function record(key, yes) {
    const row = metrics[key] ??= [0, 0];
    row[0] += Number(yes);
    row[1]++;
  }
  let stalls = 0, timeouts = 0;
  for (let i = 0; i < rounds; i++) {
    seed = 173 + i * 61;
    resetWalls();
    start(true, 2);
    p.hp = actors[5].hp = 0;
    s.carrier = 6;
    let idle = 0;
    while (!s.winner && s.tick < 150 * 128) {
      tick();
      let moving = false;
      for (const a of bots) {
        if (!a.hp) continue;
        const v = speed(a), stopped = v <= 0.1, run = v > movementTuning.walkSpeed + 1e-6;
        record("run", run);
        record("walk", !stopped && !run);
        record("stop", stopped);
        record("slow", !stopped && v < 1.9);
        if (s.tick <= 640) record("early", run);
        if (stopped) continue;
        moving = true;
        const ally = bots.some(b => b !== a && b.team === a.team && b.hp && Math.abs(b.y - a.y) <= 1.5 &&
          Math.hypot(b.x - a.x, b.z - a.z) <= 5 && walking(b));
        // Damage inflicted by a later actor in this tick is only known on the next decision.
        const fight = a.pace.contact === s.tick || a.strafeUntil > s.tick ||
          (a.tag > 0 && a.tag < 48) || (a.flash > 0 && a.flash < 6);
        if (fight) {
          record("fightRun", a.pace.mode === "run");
          record("fightSpeed", run);
          if (ally) record("fightWithWalker", a.pace.mode === "run");
        } else {
          if (ally) record("sync", !run);
          if (s.tick % 8 === 0) {
            const location = approach(a);
            if (location) {
              record(location, !run);
              record("approach", !run);
            }
          }
        }
      }
      idle = moving || bots.some(a => a.hp && a.use) ? 0 : idle + 1;
      if (idle === 5 * 128) stalls++;
    }
    assert.ok(s.winner);
    if (!s.planted && s.time <= 0) timeouts++;
  }
  console.log({ mapId, level, rounds, stalls, timeouts, metrics });
  assert.equal(stalls, 0);
  assert.equal(metrics.fightRun[0], metrics.fightRun[1]);
}
