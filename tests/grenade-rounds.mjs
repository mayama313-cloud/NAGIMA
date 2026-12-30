// Run with node tests/grenade-rounds.mjs [rounds] [map]. No changes to the live simulation.
import assert from "node:assert/strict";
globalThis.location = { search: "?arena=" + (process.argv[3] ?? "ascent") };
let seed = 21873;
Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
const { actors, p, state: s, setBotDifficulty, start, tick, seesThreat, droppedWeapons } =
  await import("../src/game.ts");
const { FLASH, FRAG, SMOKE, MOLOTOV, nades, zones, predictNade } = await import("../src/grenade.ts");
const { resetWalls, mapId } = await import("../src/world.ts");
const rounds = Number(process.argv[2] ?? 24);
const bots = actors.filter(a => a.id % 5);
const throws = [];
let held = 0, dropped = 0, overlaps = 0;
for (let round = 0; round < rounds; round++) {
  resetWalls();
  setBotDifficulty([2, 5, 8, 10][round % 4]);
  start(true, 2);
  p.hp = actors[5].hp = 0;
  s.carrier = 6;
  bots.forEach((a, i) => { a.nade = (i + Math.floor(round / 4)) % 4; });
  const current = new Map();
  s.sound = (id, x, y, z, self, ally, owner) => {
    const n = nades.at(-1);
    if (id !== 11 || !n || n.owner !== owner || n.age || current.has(owner)) return;
    const a = actors[owner], land = predictNade(n, 1 / 128);
    for (const other of current.values()) {
      if (other.team === a.team && s.tick - other.tick <= 205 &&
          Math.hypot(other.land.x - land.x, other.land.z - land.z) < 5) overlaps++;
    }
    const row = { tick: s.tick, team: a.team, type: n.type, land, visible: seesThreat(a),
      seenBefore: Number.isFinite(a.seenTick), effect: false, late: s.planted || s.tick >= 3840 };
    current.set(owner, row);
    throws.push(row);
  };
  while (!s.winner && s.tick < 150 * 128) {
    // Observe damage/blindness only on actual burst or fire ticks. Exclude simultaneous gunfire.
    const due = [];
    for (const [owner, row] of current) {
      if (row.effect) continue;
      const a = actors[owner], age = s.tick + 1 - row.tick;
      if (row.type === SMOKE && age % 16 === 0) {
        const i = zones.findIndex(z => z.owner === owner && z.type === SMOKE);
        if (i < 0) continue;
        const observers = bots.filter(b => b.hp && b.team !== row.team && !seesThreat(b));
        const [zone] = zones.splice(i, 1);
        try { row.effect = observers.some(seesThreat); }
        finally { zones.splice(i, 0, zone); }
      } else if (row.type === MOLOTOV
        ? zones.some(z => z.owner === owner && z.type === MOLOTOV && (z.age + 1) % 32 === 0)
        : age === row.land.ticks && row.type !== SMOKE) {
        const damage = a.damageDealt, blind = actors.map(b => b.blind);
        due.push(() => {
          row.effect = row.type === FLASH
            ? bots.some(b => b.team !== row.team && b.blind > blind[b.id])
            : a.damageDealt > damage && a.flash !== 6;
        });
      }
    }
    tick();
    due.forEach(check => check());
  }
  assert.ok(s.winner);
  held += bots.filter(a => a.hp && a.nade >= 0).length;
  dropped += droppedWeapons.filter(w => w.nade >= 0).length;
}
const count = key => throws.filter(row => row[key]).length;
console.log({ mapId, rounds, equipped: rounds * bots.length, held, dropped, overlaps,
  throws: throws.length, visible: count("visible"), seenBefore: count("seenBefore"),
  late: count("late"), effects: count("effect"),
  byType: [FLASH, FRAG, SMOKE, MOLOTOV].map(type => {
    const group = throws.filter(row => row.type === type);
    return [group.length, group.filter(row => row.effect).length];
  }) });
assert.equal(overlaps, 0);
assert.equal(count("visible"), 0);
assert.ok(held && count("effect") > 0 && count("effect") < throws.length);
