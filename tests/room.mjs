import { WebSocketServer } from "ws";
import { once } from "node:events";
import assert from "node:assert/strict";
import { Room } from "../server/room.mjs";
import { Delta, encode } from "../src/wire.ts";
export async function connect(create, check) {
  const room = new Room(create);
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await once(server, "listening");
  server.on("connection", (ws, req) => {
    ws.binaryType = "arraybuffer";
    assert.equal(req.url.split("?")[0], "/rooms/0123456789AB");
    room.join(ws, req.url, "ascent");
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
      events: [],
    };
    ws.onmessage = ({ data }) => {
      if (typeof data === "string") {
        if (!JSON.parse(data).waiting) assert.equal(JSON.parse(data).id, id);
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
