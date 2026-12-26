import { Delta } from "../src/wire.ts";
import { connect } from "./room.mjs";
import { createMatch } from "../server/match.mjs";
import { snapshot, g } from "../src/snapshot.ts";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const other = createMatch("sapporo");
assert.equal(other.world.mapId, "sapporo");
await connect(createMatch, async (room, clients) => {
  async function until(fn) {
    const end = Date.now() + 4000;
    while (!fn()) {
      assert.ok(Date.now() < end, "timeout " + fn);
      await wait(10);
    }
  }
  await until(() => clients.every((c) => c.values?.length));
  const { actors, state } = room.game.g;
  assert.equal(state.round, 1);
  assert.equal(other.g.state.tick, 0);
  assert.equal(actors.filter((a) => a.team === 1 && a.hp).length, 5);
  assert.equal(actors.filter((a) => a.team === 2 && a.hp).length, 5);
  const before = actors[1].z;
  await wait(120);
  assert.ok(
    actors.some((a) => a.id !== 0 && a.id !== 5 && (a.vx || a.vz)) ||
      actors[1].z !== before,
  );
  const [a, b] = clients;
  for (const c of clients) {
    c.events.push({ id: 1, kind: 31, time: Date.now(), yaw: c.yaw, pitch: 0 });
  }
  await until(() => actors[0].nade === 1 && actors[5].nade === 1);
  assert.equal(actors[5].cash, 1200);
  // Stage a repeatable final duel without adding any test hooks to the Worker.
  for (const bot of actors) if (bot.id % 5) bot.hp = 0;
  for (const c of clients)
    Object.assign(actors[c.id], {
      x: -5,
      y: 0,
      z: c.id ? 17.5 : 19.5,
      yaw: c.id ? Math.PI : 0,
      pitch: 0,
      hp: 100,
      armor: 0,
    });
  await wait(280);
  function shoot(c, id) {
    c.events.push({ id, kind: 1, time: Date.now() - 4, yaw: c.yaw, pitch: 0 });
  }
  shoot(b, 2);
  await until(() => actors[0].hp < 100);
  shoot(a, 2);
  await until(() => actors[5].hp < 100);
  await wait(230);
  a.pitch = -0.035;
  shoot(a, 3);
  await until(() => state.end > 0);
  await wait(80);
  for (const c of clients) {
    snapshot(c.id, [], c.values);
    assert.equal(g.state.winner, 1);
    assert.equal(g.actors[5].hp, 0);
    assert.equal(g.actors[0].kills, 1);
    assert.equal(g.actors[5].ammo[2], 8);
  }
  console.log(
    "Two clients: 5v5, bot movement, purchases, mutual damage and round win OK",
  );
});

// Delta reconstruction and stale packet rejection.
const sender = new Delta(),
  receiver = new Delta();
const command = { time: 42, seq: 1, mask: 0, yaw: 0, pitch: 0, events: [] };
const first = sender.pack(1, command, 0, [3, 4, 5]);
const second = sender.pack(2, command, 0, [3, 6, 5]);
assert.ok(second.byteLength < first.byteLength);
receiver.unpack(first);
assert.deepEqual(receiver.unpack(second).values, [3, 6, 5]);
assert.equal(receiver.unpack(first), undefined);

// Move P2 away from the line of fire just before the shot arrives.
// The historical hit must not change P2's current position.
const { actors, state } = other.g;
for (const bot of actors) if (bot.id % 5) bot.hp = 0;
actors[5].z = actors[0].z - 1;
const seats = [0, 5].map((id) => ({
  id,
  ack: 0,
  last: 42,
  rtt: 70,
  command: { ...command },
}));
for (let i = 0; i < 20; i++) other.step(seats, 42);
assert.equal(state.tick, 42);
actors[5].x = -3;
seats[0].command.events = [{ id: 1, kind: 1, time: 38.5, yaw: 0, pitch: 0 }];
other.step(seats, 42);
assert.equal(actors[5].hp, 12);
assert.equal(actors[5].x, -3);
other.step(seats, 42);
assert.equal(actors[0].ammo[2], 8);
seats[0].rtt = 1000;
for (let i = 0; i < 20; i++) other.step(seats, 42);
seats[0].command.events = [{ id: 2, kind: 1, time: 42, yaw: 0, pitch: 0 }];
other.step(seats, 42);
assert.equal(actors[5].hp, 12);
assert.equal(actors[0].ammo[2], 7);
console.log(
  "Delta, stale states, rewind, event deduplication and 250ms cap OK",
);
