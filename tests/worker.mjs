import { advanceLobby } from "./lobby.mjs";
import WebSocket from "ws";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { Delta, encode } from "../src/wire.ts";
import { snapshot, g } from "../src/snapshot.ts";
const origin = process.env.TEST_ORIGIN ?? "http://127.0.0.1:8787";
const headers = { Cookie: "nagimaLocal=" + (process.env.TEST_INVITE ?? "1".repeat(32)) };
const code = crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
const url = origin.replace(/^http/, "ws") + "/rooms/" + code;
const peers = [];
function join(token = crypto.randomUUID(), create = false) {
  const ws = new WebSocket(
    url + "?token=" + token + (create ? "&create=1" : ""),
    { origin, headers },
  );
  const delta = new Delta();
  ws.binaryType = "arraybuffer";
  const c = {
    token,
    ws,
    seq: 0,
    yaw: 0,
    pitch: 0,
    mask: 1024,
    events: [],
    echo: 0,
    received: 0,
    ack: 0,
  };
  peers.push(c);
  ws.on("message", (data, binary) => {
    if (!binary) {
      const info = JSON.parse(data);
      advanceLobby(ws, info);
      if (!info.waiting) Object.assign(c, info);
      return;
    }
    const packet = delta.unpack(data);
    if (!packet) return;
    c.received++;
    c.echo = packet.now;
    c.ack = packet.ack;
    c.ping = Date.now() - packet.time;
    c.events = c.events.filter((e) => e.id > packet.ack);
    snapshot(c.id, [], packet.values);
    c.state = { ...g.state };
    c.players = g.actors.map((a) => ({ ...a, ammo: [...a.ammo] }));
  });
  ws.on("error", (e) => console.error(e.message));
  ws.on("close", (code) => console.log("closed", c.id, code));
  return c;
}
async function until(fn, timeout = 6000) {
  const end = Date.now() + timeout;
  while (!fn()) {
    assert.ok(Date.now() < end, "timeout " + fn);
    await wait(20);
  }
}
const timer = setInterval(() => {
  for (const c of peers)
    if (c.ws.readyState === 1) {
      c.time = Date.now();
      c.seq++;
      c.ws.send(encode(c));
    }
}, 17);
function event(c, kind) {
  c.events.push({
    kind,
    id: c.ack + c.events.length + 1,
    time: Date.now(),
    yaw: c.yaw,
    pitch: c.pitch,
  });
}
try {
  const a = join(undefined, true);
  await until(() => a.id === 0);
  const b = join();
  await until(() => b.id === 5 && b.received > 4 && a.received > 4);
  console.log("room", code, a.ping, b.ping, a.state.round);
  for (const c of [a, b]) {
    assert.equal(c.players.filter((p) => p.team === 1).length, 5);
    assert.equal(c.players.filter((p) => p.team === 2).length, 5);
    event(c, 40);
    event(c, 31);
  }
  await until(() => [a, b].every((c) => c.players[c.id].cash === 200));
  const z = a.players[0].z;
  a.mask |= 1;
  b.mask |= 1;
  await wait(450);
  a.mask = b.mask = 1024;
  assert.ok(b.players[0].z < z);
  for (const c of [a, b]) event(c, 1);
  await until(() =>
    [a, b].every((c) => c.players[0].ammo[2] < 9 && c.players[5].ammo[2] < 9),
  );
  event(a, 14);
  await until(() => a.players[0].nadeEquipped && !a.players[0].switchTicks);
  event(a, 1);
  await until(() => b.players[0].nade === -1);
  b.ws.close();
  await wait(350);
  const other = join(b.token);
  await until(() => other.received > 5);
  assert.equal(other.id, 5);
  assert.equal(other.players[5].cash, 200);
  console.log("shop, movement, shots, grenade, reconnect OK", a.state.tick);
  const start = Date.now(),
    frames = a.received;
  await until(() => a.state.winner && other.state.winner, 130000);
  console.log(
    "round end",
    a.state.winner,
    other.state.winner,
    "Hz",
    ((a.received - frames) * 1000) / (Date.now() - start),
  );
  assert.equal(a.state.winner, other.state.winner);
  await until(() => other.state.round === 2);
} finally {
  clearInterval(timer);
  for (const c of peers) c.ws.close();
}
