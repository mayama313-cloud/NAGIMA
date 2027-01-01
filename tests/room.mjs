import { advanceLobby, prepareLobby } from "./lobby.mjs";
import { WebSocketServer } from "ws";
import { once } from "node:events";
import assert from "node:assert/strict";
import { Room } from "../server/room.mjs";
import { Delta, encode } from "../src/wire.ts";
export async function connect(create, check) {
  const room = new Room(create, () => 0);
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await once(server, "listening");
  server.on("connection", (ws, req) => {
    ws.binaryType = "arraybuffer";
    assert.equal(req.url.split("?")[0], "/rooms/0123456789AB");
    room.join(ws, req.url);
  });
  const clients = [0, 5].map((id) => {
    const ws = new WebSocket(
      "ws://127.0.0.1:" + server.address().port + "/rooms/0123456789AB?" + id,
    );
    ws.binaryType = "arraybuffer";
    const delta = new Delta();
    const c = {
      ws,
      id,
      seq: 0,
      time: 0,
      echo: 0,
      mask: 1024,
      yaw: id + 1,
      pitch: 0,
      chat: [],
      events: [],
    };
    ws.onmessage = ({ data }) => {
      if (typeof data === "string") {
        const info = JSON.parse(data);
        advanceLobby(ws, info);
        if (info.chat) c.chat.push(info.chat);
        else if (!info.waiting) assert.equal(info.id, id);
        return;
      }
      const packet = delta.unpack(data);
      c.echo = packet.now;
      c.ping = Date.now() - packet.time;
      c.events = c.events.filter((e) => e.id > packet.ack);
      c.values = packet.values;
    };
    return c;
  });
  const timer = setInterval(() => {
    for (const c of clients)
      if (c.ws.readyState === 1) {
        c.seq++;
        c.time = Date.now();
        c.ws.send(encode(c));
      }
  }, 1000 / 60);
  try {
    await check(room, clients);
  } finally {
    clearInterval(timer);
    clearTimeout(room.timer);
    for (const c of clients) c.ws.close();
    server.close();
  }
}
if (import.meta.main) {
  // Drive the room clock explicitly so arrival order, gaps and batching
  // can be asserted without depending on OS timer resolution.
  const seen = [];
  const room = new Room(() => ({
    step([seat]) {
      seen.push([seat.command.seq, seat.command.mask]);
    },
    snapshot() {
      return [];
    },
  }));
  const sockets = [0, 1].map((id) => {
    const ws = Object.assign(new EventTarget(), { readyState: 1, send() {} });
    room.join(ws, String(id));
    return ws;
  });
  prepareLobby(sockets);
  const send = (seq, mask = 0, ws = sockets[0]) =>
    ws.dispatchEvent(
      new MessageEvent("message", {
        data: encode({
          seq,
          mask: 1024 | mask,
          time: Date.now(),
          echo: 0,
          yaw: 0,
          pitch: 0,
          events: [],
        }),
      }),
    );
  function tick() {
    clearTimeout(room.timer);
    room.run();
    clearTimeout(room.timer);
  }
  for (const ws of sockets) send(1, 0, ws);
  tick();
  send(4, 4);
  send(2, 2);
  send(3, 3);
  send(3, 9);
  assert.equal(seen.length, 1);
  tick();
  tick();
  tick();
  send(6, 6);
  tick();
  tick();
  tick();
  send(2, 1);
  tick();
  assert.deepEqual(seen, [
    [1, 1024],
    [2, 1026],
    [3, 1027],
    [4, 1028],
    [4, 1028],
    [6, 1030],
    [6, 1030],
    [6, 1030],
  ]);
  console.log(
    "One command per tick, burst ordering, duplicate rejection and missing input hold OK",
  );
}
if (import.meta.main)
  await connect(
    () => ({
      step(seats) {
        this.positions = seats.map((s) => s.command.yaw);
      },
      snapshot() {
        return this.positions;
      },
    }),
    async (room, cs) => {
      await new Promise((r) => setTimeout(r, 500));
      for (const c of cs) {
        assert.deepEqual(c.values, [1, 6]);
        assert.ok(c.ping >= 0 && c.ping < 500);
        console.log(c.id, c.values, c.ping + "ms");
      }
    },
  );
