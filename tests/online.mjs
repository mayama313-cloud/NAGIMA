import { createRoomChat } from "../server/chat.mjs";
import { Delta } from "../src/wire.ts";
import { connect } from "./room.mjs";
import { engineFor } from "../server/engine.mjs";
import { createMatch } from "../server/match.mjs";
import { snapshot, g } from "../src/snapshot.ts";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const other = createMatch("sapporo");
assert.equal(other.world.mapId, "sapporo");
// Force bot reactions for both teams without depending on random rolls.
{
  const seats = [0, 5].map((id) => {
    const log = [];
    return { id, log, ws: { readyState: 1, send: (data) => log.push(JSON.parse(data).chat) } };
  });
  const chat = createRoomChat(other, seats, () => 0);
  const [a, b] = seats;
  chat.update(0);
  chat.receive(b, JSON.stringify({ type: "chat", channel: "team", text: "nice" }), 0);
  chat.update(2500);
  assert.equal(a.log.length, 0);
  assert.deepEqual(b.log.map((m) => m.id), [5, 6, 7]);
  b.log.length = 0;
  other.g.screens[1].kills = 3;
  chat.update(9000);
  chat.update(12000);
  other.g.screens[1].kills = 0;
  assert.equal(a.log.length, 2);
  assert.ok(a.log.every((m) => m.channel === "all" && m.id % 5));
  assert.deepEqual(a.log, b.log.map((m) => ({ ...m, ally: !m.ally })));
}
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
  const post = (client, channel, text) => client.ws.send(JSON.stringify({
    type: "chat", id: 1, name: "fake", channel, text,
  }));
  const [p1, p2] = clients;
  post(p2, "invalid", "ignore");
  post(p2, "all", "  こんにちは  ");
  await until(() => clients.every((c) => c.chat.length));
  for (const c of clients)
    assert.deepEqual(c.chat, [{
      id: 5, name: "P2", text: "こんにちは", channel: "all", ally: c === p2,
    }]);
  post(p1, "team", "secret");
  post(p1, "all", "too soon");
  await until(() => p1.chat.length === 2);
  assert.equal(p1.chat[1].text, "secret");
  const before = actors[1].z;
  await wait(120);
  assert.equal(p1.chat.length, 2);
  assert.equal(p2.chat.length, 1);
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
actors[5].y = other.world.floorAt(actors[5].x, actors[5].z, 0);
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

// Online sets bomb mode during the handshake, before applying snapshots.
g.state.bomb = true;
other.g.start(true, 1);
for (const bot of actors) if (bot.id % 5) bot.hp = 0;
Object.assign(state, {
  planted: true, carrier: -1, time: 1, buyTicks: 0,
  bx: actors[5].x, bz: actors[5].z + 4,
});
for (const seat of seats) seat.command.events = [];
other.step(seats, 42);
assert.equal(state.winner, 1);
assert.ok(actors[5].hp);
for (let i = 0; i < 100; i++) other.step(seats, 42);
for (const { id } of seats) {
  snapshot(id, [], other.snapshot(id));
  assert.equal(g.c4Age(), other.g.c4Age());
  assert.equal(g.actors[5].hp, 0);
  assert.equal(g.actors[5].deaths, 1);
  assert.ok(g.actors[0].hp);
}
console.log("C4 wave and deaths synchronized on both seats OK");

// The south wall on Sapporo is three metres thick. Its eastern end has a gap.
function recover(x, shouldCut, site) {
  other.g.start(true, 1);
  for (const a of actors) a.hp = 0;
  actors[5].hp = 100;
  actors[5].safe = 10000;
  const bot = actors[1];
  Object.assign(bot, { x, y: 0, z: 25.5, hp: 100, vy: 0, vx: 0, vz: 0 });
  Object.assign(state, { carrier: -1, bx: x, bz: 19.5, buyTicks: 0, site });
  let swings = 0;
  const budget = shouldCut ? 20 * 128 : 384;
  for (let i = 0; i < budget && state.carrier < 0; i++) {
    other.g.tick();
    if (bot.knifeSwing === other.g.knifeStats.swingTicks) {
      assert.ok(bot.knifeEquipped);
      swings++;
    }
  }
  assert.equal(state.carrier, bot.id);
  assert.ok(shouldCut ? swings >= 2 : swings === 0);
  assert.equal(other.world.brokenList.length > 0, shouldCut);
  for (let i = 0; i < 4000 && !state.planted; i++) other.g.tick();
  assert.ok(state.planted);
}
recover(5.5, true, 0);
recover(19.5, false, 1);

// A side-by-side pair must take the gap instead of jamming in a breach.
// The second pair also has to give the carrier space on the return trip.
for (const [x, dx, dz] of [[10.5, 0.345, 0], [-12.5, 0, 0.345]]) {
  other.g.start(true, 1);
  for (const a of actors) a.hp = 0;
  Object.assign(actors[5], { hp: 100, safe: 10000 });
  for (const [id, sign] of [[1, -1], [2, 1]]) {
    Object.assign(actors[id], { x: x + sign * dx, z: 25.5 + sign * dz, y: 0, hp: 100, nade: -1 });
  }
  Object.assign(state, { carrier: -1, bx: x, bz: 19.5, buyTicks: 0, site: 0, time: 60 * 128 });
  for (let i = 0; i < 8 * 128 && state.carrier < 0; i++) other.g.tick();
  assert.ok([1, 2].includes(state.carrier));
  assert.equal(other.world.brokenList.length, 0);
  for (let i = 0; i < 35 * 128 && !state.planted && !state.winner; i++) other.g.tick();
  assert.ok(state.planted);
}

// A single slash cuts at eye level but leaves a sill and the far wall intact.
other.g.start(true, 1);
for (const bot of actors) if (bot.id % 5) bot.hp = 0;
const player = actors[0];
Object.assign(player, { x: 10.5, y: 0, z: 25.5, yaw: 0, pitch: 0, knifeEquipped: true });
other.g.input.shot = true;
other.g.tick();
assert.ok(other.world.brokenList.length > 0);
const cutDepth = other.world.trace(10.5, 1.6, 25.5, 0, 0, -1);
assert.ok(cutDepth > 1.5);
assert.equal(other.world.blocked(10.5, 23.5), true);
assert.equal(other.world.blocked(10.5, 21.5), true);
const count = other.world.brokenList.length;
other.g.input.shot = true;
other.g.tick();
assert.equal(other.world.brokenList.length, count);

const client = engineFor("sapporo");
client.snapshot(0, [], other.snapshot(0));
assert.equal(client.world.trace(10.5, 1.6, 25.5, 0, 0, -1), cutDepth);
assert.equal(client.world.blocked(10.5, 23.5), true);
assert.equal(client.world.blocked(10.5, 21.5), true);
console.log("Knife carving, wall sync, bot breach, short detour and planting OK");

// Four attackers south of A must breach the snow before the five-second defuse.
{
  const { g, world } = engineFor("sapporo");
  const random = Math.random;
  let seed = 42;
  Math.random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32;
  try {
    g.setBotDifficulty(6);
    g.start(true, 2);
    const { actors, state, input } = g;
    for (const a of actors) a.hp = 0;
    Object.assign(state, { count: 6, planted: true, carrier: -1, bx: -23.5, bz: -8.5,
      time: 4000, buyTicks: 0, site: 0 });
    const positions = [[-23.5, -8.5], [24, -9], [-23.5, -1.5], [-22.5, -1.5],
      [-24.5, -1.5], [-23.5, -0.5]];
    for (const [id, [x, z]] of positions.entries()) {
      const a = actors[id];
      Object.assign(a, { team: id < 2 ? 2 : 1, x, z, y: 0, safe: 0, hp: 100, armor: 0,
        nade: -1, gun: 0, primaryGun: 0, yaw: 0 });
      a.ammo[0] = 30;
    }
    input.keys.add("KeyE");
    const attackers = actors.slice(2, 6);
    let cut = false;
    for (let i = 0; i < 640 && g.p.hp && !state.winner; i++) {
      g.tick();
      if (i === 2) assert.ok(g.p.use && attackers.every(a => a.rally?.plan.go));
      cut ||= attackers.some(a => a.knifeSwing && a.knifeEquipped);
    }
    assert.ok(cut && world.brokenList.length > 0);
    assert.ok(attackers.filter(a => a.z < -2).length >= 2);
    assert.equal(g.p.hp, 0);
  } finally {
    Math.random = random;
  }
  console.log("Sapporo: 4v2 snow breach and defuse interruption OK");
}

// Exercise the actual Okinawa geometry and bot decisions with a single defender.
{
  const { g, world } = engineFor("okinawa");
  g.setBotDifficulty(4);
  for (const x of [-22.5, 22.5]) {
    for (const planted of [true, false]) {
      g.start(true, 1);
      const { actors, state, input } = g;
      for (const other of actors.slice(2)) other.hp = 0;
      Object.assign(state, { planted, carrier: planted ? -1 : 0, count: 2, buyTicks: 0,
        bx: x, bz: -18, time: 5000 });
      const bot = actors[1];
      Object.assign(bot, { x, y: 0, z: planted ? -13.5 : -15.5, team: 2, safe: 0,
        gun: 2, nade: -1, armor: 0 });
      Object.assign(g.p, { x: planted ? 0 : x, y: 0, z: planted ? 24 : -17, safe: 2000 });
      if (!planted) input.keys.add("KeyE");
      let crouchJump = false, landed = false, heard = false;
      for (let i = 0; i < (planted ? 1100 : 250) && !state.winner; i++) {
        g.tick();
        if (!planted && i === 1) {
          input.keys.clear();
          Object.assign(g.p, { x: 0, z: 24 });
        }
        heard ||= !!bot.rally;
        crouchJump ||= bot.apexCrouchUsed && bot.eye < 1.2;
        landed ||= bot.y === 1.1 && bot.vy === 0;
        assert.ok(!world.blocked(bot.x, bot.z, bot.y, world.actorRadius, bot.eye + 0.15));
      }
      assert.ok(crouchJump && landed);
      if (planted) assert.equal(state.winner, 2);
      else assert.ok(heard && bot.z > -14.1);
      assert.equal(world.brokenList.length, 0);
    }
  }
  console.log("Okinawa: crouch-jump over crates for defuse and plant sound on both sites OK");
}
