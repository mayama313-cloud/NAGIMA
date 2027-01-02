import assert from "node:assert/strict";
import { duelPositions } from "../src/duel.ts";
import { createMatch } from "../server/match.mjs";
import { engineFor } from "../server/engine.mjs";
import { Room } from "../server/room.mjs";
import { banChoices, drawMap, rankedMaps } from "../src/mapBan.ts";
import { encode } from "../src/wire.ts";

for (const a of banChoices) for (const b of banChoices) {
  const pool = rankedMaps.filter(id => id !== a && id !== b);
  assert.deepEqual(pool.map((_, i) => drawMap([a,b], () => (i + 0.5) / pool.length)), pool);
}
assert.equal(banChoices.at(-1), "auto");

let seed = 12345;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (const map of rankedMaps) {
  const match = createMatch(map, undefined, 3, true);
  const { world, g } = match;
  const { actors, state: s } = g;
  const locations = new Set();
  const sight = (a,b) => world.clearSight(a.x, 1.6, a.z, b.x-a.x, 0, b.z-a.z);
  let pair;
  for (let i = 0; i < 32; i++) {
    pair = duelPositions(world, random);
    const [a,b] = pair;
    locations.add(JSON.stringify(pair));
    assert.ok(!sight(a.spawn, b.spawn) && !sight(a.peek, b.spawn) && !sight(b.peek, a.spawn));
    assert.ok(sight(a.peek, b.peek) && sight(b.peek, a.peek));
    for (const {spawn, peek} of pair) {
      for (let step = 0; step <= 20; step++) {
        const x = spawn.x + (peek.x - spawn.x) * step / 20;
        const z = spawn.z + (peek.z - spawn.z) * step / 20;
        assert.ok(world.canMoveTo(x, z, 0));
      }
    }
  }
  assert.ok(locations.size > 1);
  assert.deepEqual(actors.filter(a => a.hp).map(a => a.id), [0, 5]);
  assert.deepEqual([actors[0].armor, actors[5].armor], [50, 50]);
  assert.equal(s.bomb, false);
  assert.equal(s.buyTicks, 0);
  const seats = [0,5].map(id => ({id, ack: 0, rtt: 0, last: 1,
    command: {seq: 1, mask: 513, yaw: 0, pitch: 0, events: []}}));
  const positions = () => seats.map(({id}) => {
    const a = actors[id];
    return [a.x, a.y, a.z, a.ammo[0], a.hp];
  });
  const initial = positions();
  for (let i = 0; i < 180; i++) match.step(seats, 1);
  assert.equal(s.intro, 0);
  assert.equal(s.tick, 0);
  assert.deepEqual(positions(), initial);
  // Place both shooters at the validated peek points, then fire via the room input path.
  for (const [i, seat] of seats.entries()) {
    const here = pair[i].peek, there = pair[1-i].peek;
    Object.assign(actors[seat.id], here, {yaw: Math.atan2(there.x-here.x, here.z-there.z)});
    seat.command = {...seat.command, mask: i === 0 ? 512 : 0};
  }
  match.step(seats, 1);
  assert.equal(s.winner, 1);
  assert.equal(actors[5].hp, 0);
  const end = s.tick;
  for (let i = 0; i < 200; i++) match.step(seats, 1);
  assert.equal(s.tick, end);
  console.log(map, locations.size, "distinct pairs / 32, cover, countdown and lethal shot OK");
}

for (const map of rankedMaps) {
  const { g, world } = engineFor(map);
  const { state: s, p, actors } = g;
  const original = Math.random;
  try {
    for (const level of [1, 3, 10]) {
      seed = 9001;
      Math.random = random;
      const positions = duelPositions(world);
      g.setBotDifficulty(level);
      g.startOneTap(positions);
      assert.equal(g.tracers.filter(t => t.serial).length, 0, map + " stale tracers at duel start");
      const bot = actors[5];
      assert.equal(g.levelOf(bot, "spread"), level);
      assert.deepEqual(actors.filter(a => a.hp).map(a => a.id), [0, 5]);
      assert.deepEqual([p.armor, bot.armor], [50, 50]);
      g.input.shot = true;
      g.input.keys.add("KeyW");
      for (let i = 0; i < 384; i++) g.tick();
      assert.deepEqual([s.intro, s.tick, p.ammo[0], p.x, p.z],
        [0, 0, 30, positions[0].spawn.x, positions[0].spawn.z]);
      // Present a stationary target in the firing lane and let the real AI engage.
      Object.assign(p, positions[0].peek);
      for (let i = 0; i < 128 * 15 && !s.winner; i++) g.tick();
      assert.equal(s.winner, 2, map + " Lv." + level);
      assert.ok(bot.ammo[0] < 30 && p.hp === 0);
      assert.equal(p.ammo[0], 30);
      const shots = g.tracers.filter(t => t.serial);
      assert.ok(shots.length && shots.every(t => t.shooter === bot.id));
    }
  } finally {
    Math.random = original;
  }
  console.log(map, "local bot Lv.1, 3, 10 countdown and combat OK");
}

const room = new Room(createMatch, () => 0, 3, true);
try {
  const clients = [0, 5].map(id => {
    const ws = Object.assign(new EventTarget(), {
      readyState: 1, bufferedAmount: 0,
      send(data) { if (typeof data === "string") this.latest = JSON.parse(data); },
      close(code) { this.closed = code; },
    });
    room.join(ws, String(id));
    ws.input = data => ws.dispatchEvent(new MessageEvent("message", {data}));
    ws.post = (type, map) => ws.input(JSON.stringify({type, map}));
    return ws;
  });
  function step() {
    clearTimeout(room.timer);
    room.run();
  }
  for (let i = 1; i <= 2; i++) {
    clients[0].post("ban", "auto");
    clients[1].post("ban", "ascent");
    for (const client of clients) {
      assert.equal(client.latest.draft.map, "sapporo");
      client.post("confirmMap");
      client.input(encode({seq:i, mask:1024, yaw:0, pitch:0, time:Date.now(), echo:0, events:[]}));
    }
    step();
    const {actors, state} = room.game.g;
    assert.equal(state.intro, 179);
    state.intro = 0;
    actors[i === 1 ? 0 : 5].hp = 0;
    step();
    assert.equal(state.winner, i === 1 ? 2 : 1);
    room.nextBan = Date.now();
    step();
    assert.ok(clients.every(c => c.latest.draft.paired && !c.latest.draft.mine));
  }
  clients[1].post("returnLobby");
  assert.ok(clients.every(c => c.closed === 4005));
  console.log("25 BAN combinations, two duel cycles and shared lobby exit OK");
} finally {
  clearTimeout(room.timer);
}
