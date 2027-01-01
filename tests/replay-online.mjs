import { prepareLobby } from "./lobby.mjs";
import assert from "node:assert/strict";
import { createMatch } from "../server/match.mjs";
import { Room } from "../server/room.mjs";
import { Reader } from "../src/replay.ts";
import { state, actors } from "../src/game.ts";
import { encode } from "../src/wire.ts";

const room = new Room(createMatch, () => 0);
const clients = [0, 5].map((id) => {
  const messages = [];
  const ws = Object.assign(new EventTarget(), {
    readyState: 1,
    send(data) {
      messages.push(data);
    },
  });
  room.join(ws, String(id));
  const send = (data) => ws.dispatchEvent(new MessageEvent("message", { data }));
  send("replay-v1");
  return { ws, send, messages };
});
prepareLobby(clients.map(c => c.ws));
const game = room.game;
const run = () => {
  clearTimeout(room.timer);
  room.run();
  clearTimeout(room.timer);
};
let seq = 0;
function step() {
  seq++;
  for (const c of clients)
    c.send(
      encode({ seq, time: Date.now(), echo: 0, mask: 1025, yaw: 0.02 * seq, pitch: 0, events: [] }),
    );
  run();
}
for (let i = 0; i < 60; i++) step();
assert.equal(game.g.state.tick, 128);
assert.equal(game.recording, undefined);
game.g.state.matchWinner = 1;
step();
for (const c of clients) {
  const i = c.messages.findIndex((m) => typeof m === "string" && JSON.parse(m).tape);
  assert.ok(i > 0);
  const { tape, replayBatch } = JSON.parse(c.messages[i]);
  assert.equal(tape.frames, 130);
  const reader = new Reader(tape, Buffer.concat(c.messages.slice(i + 1, i + 1 + replayBatch)));
  for (let n = 0; n < tape.frames; n++) {
    reader.seek(n, 5);
    assert.equal(state.tick, n);
  }
  for (const a of actors) assert.equal(a.x, Math.round(game.g.actors[a.id].x * 1000) / 1000);
}
console.log("60 packets, 128 simulation ticks and both post-match replays OK");
