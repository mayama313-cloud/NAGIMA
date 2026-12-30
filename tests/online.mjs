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

// Aim at the center of the concrete voxel and let knife damage accumulate across swings.
other.g.start(true, 1);
for (const bot of actors) if (bot.id % 5) bot.hp = 0;
const player = actors[0];
Object.assign(player, { x: 10.25, y: 0, z: 25.5, yaw: 0, pitch: Math.atan2(0.15, 1.5), knifeEquipped: true });
for (let hit = 0; hit < 2 && !other.world.brokenList.length; hit++) {
  while (player.knifeCooldown) other.g.tick();
  other.g.input.shot = true;
  other.g.tick();
}

assert.ok(other.world.brokenList.length > 0);
const cutDepth = other.world.trace(10.25, 1.6, 25.5, 0, 0, -1);
assert.ok(cutDepth > 1.5);
assert.equal(other.world.blocked(10.25, 23.5), true);
assert.equal(other.world.blocked(10.25, 21.5), true);
const count = other.world.brokenList.length;
other.g.input.shot = true;
other.g.tick();
assert.equal(other.world.brokenList.length, count);

const client = engineFor("sapporo");
client.snapshot(0, [], other.snapshot(0));
assert.equal(client.world.trace(10.25, 1.6, 25.5, 0, 0, -1), cutDepth);
assert.equal(client.world.blocked(10.25, 23.5), true);
assert.equal(client.world.blocked(10.25, 21.5), true);
console.log("Knife carving, wall sync, bot breach, short detour and planting OK");

// Three surviving defenders must clear bottlenecks and finish a real five-second defuse.
for (const [map, x, z, bx, bz] of [
  ["sapporo", -25.5, 14.5, -21.9, -7.41],
  ["okinawa", -0.5, -17.5, 21.3, -13.12],
  ["okinawa", -16.5, 24.5, 19.73, -18.84],
  ["egypt", 1.5, -25.5, 20.26, -10.51],
]) {
  const { g, world } = engineFor(map);
  g.start(true, 1);
  const { actors, state } = g;
  for (const a of actors) a.hp = 0;
  Object.assign(state, { planted: true, carrier: -1, site: +(bx > 0), bx, bz,
    time: 40 * 128, buyTicks: 0 });
  const defenders = actors.slice(6, 9);
  defenders.forEach((a, i) => {
    const sx = x + i - 1;
    Object.assign(a, { hp: 100, x: sx, z, y: world.floorAt(sx, z), nade: -1 });
  });
  actors[1].hp = 100;
  assert.equal(g.viewActor(), actors[1]);
  actors[1].hp = 0;
  assert.equal(g.viewActor(), defenders[0]);
  g.input.shot = true;
  g.tick();
  assert.equal(g.viewActor(), defenders[1]);
  while (!state.winner && state.time > 0) g.tick();
  assert.equal(state.winner, 2, map + " retake");
  assert.ok(defenders.some(a => a.use === 640));
}
console.log("Three CTs defuse after T elimination and can be spectated OK");

// Send G from the second seat and inspect what the first player receives.
{
  const match = createMatch("sapporo");
  const viewer = engineFor("sapporo");
  const a = match.g.actors[5];
  a.nade = match.grenades.REMOTE;
  match.g.droppedWeapons.length = 0;
  const events = [6, 14, 6].map((kind, i) => ({ id: i + 1, kind, time: 0, yaw: 0, pitch: 0 }));
  const seat = { id: 5, ack: 0, last: 0, rtt: 0,
    command: { seq: 1, yaw: 0, pitch: 0, time: 0, mask: 0, events } };
  match.step([seat], 0);
  match.step([seat], 16);
  viewer.snapshot(0, [], match.snapshot(0));
  const seen = viewer.g.actors[5];
  assert.ok(seen.knifeEquipped && !seen.nadeEquipped);
  assert.equal(seen.sideGun, -1);
  assert.equal(seen.nade, -1);
  assert.deepEqual(viewer.g.droppedWeapons.map(d => [d.gun, d.nade]),
    [[2, -1], [-1, match.grenades.REMOTE]]);
  assert.equal(viewer.grenades.nades.length, 0);
  console.log("Pistol and inert remote drops synchronized between seats OK");
}

// T bots must get past a stationary carrier on either side of spawn.
{
  const { g } = engineFor("sapporo");
  g.setBotDifficulty(4);
  for (const [site, x, z] of [[0, -7, 25], [1, 7, 25], [0, -7, 29], [1, 7, 27.5]]) {
    g.start(true, 1);
    const { actors, state, p } = g;
    for (const a of actors) {
      if (a.team === 2 && a.id !== 5) a.hp = 0;
      a.nade = -1;
    }
    Object.assign(p, { x, z });
    Object.assign(state, { site, carrier: p.id });
    for (let i = 0; i < 1500; i++) g.tick();
    for (const bot of actors.slice(1, 5)) {
      assert.ok(bot.z < 24, "T bot " + bot.id + " stuck at spawn on site " + site);
    }
  }
  console.log("Sapporo: T bots leave spawn around stationary teammates on both routes OK");
}

// A carrier should breach the snow south of A instead of looping through CT.
// With little time left, a B order should also switch to the nearby A site.
{
  const { g, world } = engineFor("sapporo");
  const { actors, state, p } = g;
  g.setBotDifficulty(10);
  for (const [site, late] of [[0, false], [1, false], [1, true]]) {
    g.start(true, 2);
    const carrier = actors[7];
    for (const a of actors) {
      if (a !== p && (a.team === 2 || (late && a !== carrier))) a.hp = 0;
      a.nade = -1;
    }
    Object.assign(p, { x: 0, z: -28, safe: 6000 });
    Object.assign(state, { carrier: carrier.id, site, buyTicks: 0 });
    if (late) {
      Object.assign(carrier, { x: -24, z: -1, y: 0 });
      state.time = 15 * 128;
    }
    let equipped = false;
    for (let i = 0; i < 36 * 128 && !state.planted && !state.winner; i++) {
      g.tick();
      if (carrier.bombEquipped && carrier.switchTicks > 0) equipped = true;
    }
    assert.ok(equipped && state.planted, `C4 stuck at ${carrier.x}, ${carrier.z}`);
    const target = world.mapInfo.sites[late ? 0 : site];
    assert.ok(Math.abs(state.bx - target.x) < target.half && Math.abs(state.bz - target.z) < target.half);
  }
  console.log("Sapporo: both plants and late reroute through A snow OK");
}

// Two CTs follow the one-metre lane between spawn snow and the building toward A.
{
  const { g, world } = engineFor("sapporo");
  g.setBotDifficulty(4);
  g.start(true, 1);
  const { actors, state } = g;
  Object.assign(state, { buyTicks: 0, carrier: 0, time: 10000 });
  for (const a of actors) if (![0, 5, 6].includes(a.id)) a.hp = 0;
  const angles = world.getCtAngles();
  const defenders = actors.slice(5, 7);
  const goals = [[-23.5, -16.5], [-25.5, -21.5]];
  defenders.forEach((a, i) => {
    const [x, z] = goals[i];
    const ctAngleIdx = angles.findIndex(q => q.x === x && q.z === z);
    assert.ok(ctAngleIdx >= 0);
    Object.assign(a, { x: -5 + i, nade: -1, ctAngleIdx, ctHoldUntil: 10000 });
  });
  for (let tick = 0; tick < 1300; tick++) {
    g.tick();
    if (tick === 480) assert.ok(defenders.every(a => a.x < -12 && Math.abs(a.z + 25.5) < 0.17));
  }
  defenders.forEach((a, i) => {
    const [x, z] = goals[i];
    assert.ok(Math.hypot(a.x - x, a.z - z) < 0.55);
  });
  assert.equal(world.brokenList.length, 0);
  console.log("Sapporo: both CTs pass the spawn crates and reach A-side positions OK");
}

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
    input.held = true;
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

// Recovery must go around the sides of both beach house staircases.
{
  const { g, world } = engineFor("okinawa");
  const { actors, state } = g;
  for (const x of [-15.5, 15.5]) {
    for (const [z, bz] of [[-21.5, -18.5], [-18.5, -21.5]]) {
      g.start(true, 2);
      for (const other of actors.slice(2)) other.hp = 0;
      Object.assign(g.p, { x: 0, y: 0, z: 25, safe: 5000 });
      Object.assign(state, { count: 2, buyTicks: 0, carrier: -1, bx: x, bz });
      const bot = actors[1];
      Object.assign(bot, { team: 1, x, y: 0, z, gun: 2, nade: -1 });
      for (let i = 0; i < 600 && state.carrier < 0; i++) {
        g.tick();
        assert.equal(bot.knifeSwing, 0);
      }
      assert.equal(state.carrier, bot.id);
      assert.equal(world.brokenList.length, 0);
    }
  }
  console.log("Okinawa: recovery walks around both staircases without slashing OK");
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

{
  const { g, world } = engineFor("egypt");
  g.setBotDifficulty(4);
  for (const [x, z, bx, bz] of [
    [0.5, 8.5, 0.5, -0.5], // Central pyramid
    [18.5, -19.5, 15.5, -17.5], // Approach the tall face and circle to the narrow steps
  ]) {
    g.start(true, 2);
    const { actors, state } = g;
    for (const other of actors.slice(2)) other.hp = 0;
    Object.assign(g.p, { x: 0, y: 0, z: -28, safe: 2000 });
    Object.assign(state, { count: 2, buyTicks: 0, carrier: -1, bx, bz, time: 12000 });
    const bot = actors[1];
    Object.assign(bot, { team: 1, x, y: 0, z, gun: 2, nade: -1 });
    const landings = new Set();
    let crouchJump = false;
    for (let i = 0; i < 800 && state.carrier < 0; i++) {
      g.tick();
      assert.equal(bot.knifeSwing, 0);
      crouchJump ||= bot.apexCrouchUsed && bot.eye < 1.2;
      if (bot.vy === 0 && bot.y > 0) landings.add(bot.y);
    }
    assert.ok(crouchJump);
    assert.deepEqual([...landings], [1.1, 2.2, 3.3]);
    assert.equal(state.carrier, bot.id);
    assert.equal(world.brokenList.length, 0);
  }
  console.log("Egypt: bots climb consecutive steps without cutting them during recovery OK");

  // A rally uses normal navigation, including the takeoff search that recovery skips.
  g.start(true, 1);
  const { actors, state } = g;
  for (const other of actors.slice(2)) other.hp = 0;
  Object.assign(state, { count: 2, buyTicks: 0, carrier: 0 });
  Object.assign(g.p, { x: 0, y: 0, z: -28, safe: 2000 });
  const target = { x: 16.5, z: -17.5 };
  const bot = actors[1];
  Object.assign(bot, { team: 2, x: 15.5, y: 0, z: -13, gun: 2, nade: -1,
    crateCooldown: state.tick + 1000,
    rally: { plan: { go: true, target, until: state.tick + 1000 }, peek: target } });
  const landings = [];
  for (let i = 0; i < 320; i++) {
    const airborne = bot.vy !== 0;
    g.tick();
    if (airborne && bot.vy === 0) landings.push(bot.y);
  }
  assert.deepEqual(landings, [1.1, 2.2, 3.3]);
  assert.ok(Math.hypot(bot.x - target.x, bot.z - target.z) < 0.5);
  console.log("Egypt: rally bot lands on each narrow step on the first attempt OK");
}

{
  const { g } = engineFor("egypt");
  // The normal route heads north here, while the recovery route goes west.
  // Switching on airborne height sent the bot back to the same takeoff forever.
  g.start(true, 2);
  const { actors, state } = g;
  for (const other of actors.slice(2)) other.hp = 0;
  Object.assign(g.p, { x: 0, y: 0, z: -28, safe: 5000 });
  Object.assign(state, { count: 2, buyTicks: 0, carrier: -1, site: 0, bx: 7.5, bz: -15.5 });
  const bot = actors[1];
  Object.assign(bot, { team: 1, x: 20.5, y: 0, z: -15.5, gun: 2, nade: -1 });
  for (let i = 0; i < 900 && state.carrier < 0; i++) g.tick();
  assert.equal(state.carrier, bot.id);
  for (let i = 0; i < 2600 && !state.planted; i++) g.tick();
  assert.ok(state.planted);
  console.log("Egypt: recovery keeps its route across jumps and reaches the plant OK");

  g.start(true, 2);
  for (const other of actors.slice(2)) other.hp = 0;
  Object.assign(g.p, { x: 0, y: 0, z: -28, safe: 5000 });
  Object.assign(state, { count: 2, buyTicks: 0, carrier: -1, site: 0, bx: -22.5, bz: 13.5 });
  Object.assign(bot, { team: 1, x: 23.5, y: 0, z: 27.5, gun: 2, nade: -1 });
  for (let i = 0; i < 2600 && state.carrier < 0; i++) {
    g.tick();
    assert.equal(bot.knifeSwing, 0);
  }
  assert.equal(state.carrier, bot.id);
  console.log("Egypt: bot crosses the spawn steps beside a tall wall without cutting OK");
}

{
  const { g, world } = engineFor("egypt");
  const { actors, state, input, p } = g;
  for (const underground of [true, false]) {
    g.start(true, 1);
    for (const other of actors.slice(2)) other.hp = 0;
    Object.assign(actors[1], { team: 2, x: -20, z: 28 });
    Object.assign(state, { carrier: 0, count: 2, buyTicks: 0 });
    Object.assign(p, { x: 23, z: -10, y: 0, safe: 1000 });
    assert.equal(world.plantSites().length, 2);
    assert.ok(world.inPlantSite(22, -2));
    input.keys.add("KeyE");
    try {
      for (let i = 0; i < 10; i++) g.tick();
      assert.equal(p.use, 0);
      for (const seal of world.walls.filter(w => w.kind === "Q"))
        world.carve(seal.x, 0.8, seal.z, 0);
      assert.equal(world.plantSites().length, 3);
      if (!underground) Object.assign(p, { x: 22, z: -2 });
      for (let i = 0; i < 500 && !state.planted; i++) g.tick();
      assert.ok(state.planted);
      assert.deepEqual([state.bx, state.bz, p.y], underground ? [23, -10, -2.4] : [22, -2, 0]);
    } finally {
      input.keys.clear();
    }
  }
  console.log("Egypt: both B locations accept plants after opening and reset between rounds OK");
}
