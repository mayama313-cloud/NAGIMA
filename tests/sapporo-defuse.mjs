import assert from "node:assert/strict";

globalThis.location = { search: "?arena=sapporo" };
const { actors, start, state, tick } = await import("../src/game.ts");
const { floorAt, inPlantSite } = await import("../src/world.ts");

for (const [bx, bz, x, z, count] of [
  [-26, -10, -23, -13, 1], // A roof, from the north
  [21.3, -8, 23, -5, 1], // B roof, from the south
  [-25.7, -8.4, 0, -28, 3], // A far end, from CT spawn
  [21.3, -9.6, 23, -5, 1], // B far end, across the roof
]) {
  start(true, 1);
  for (const a of actors) a.hp = 0;
  const bombY = floorAt(bx, bz);
  assert.ok(inPlantSite(bx, bz, bombY) && bombY >= 1);
  Object.assign(state, { planted: true, carrier: -1, site: +(bx > 0), bx, bz, bombY,
    time: 40 * 128, buyTicks: 0 });
  const defenders = actors.slice(6, 6 + count);
  defenders.forEach((a, i) => Object.assign(a, {
    hp: 100, x: x + i, z, y: floorAt(x + i, z), nade: -1,
  }));
  for (let i = 0; i < 40 * 128 && !state.winner; i++) tick();
  assert.equal(state.winner, 2, `defuse at ${bx}, ${bz}`);
  assert.ok(defenders.some(a => a.use === 5 * 128 && a.y >= 1));
}
