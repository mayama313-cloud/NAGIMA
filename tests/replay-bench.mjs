import assert from "node:assert/strict";
import { Recorder, Reader } from "../src/replay.ts";
import { state, start, tick, escapingC4 } from "../src/game.ts";
let seed = 123;
Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const rec = process.argv.includes("--off") ? null : new Recorder("爆破");
start(true, 1);
rec?.capture();
let capture = 0;
const begin = performance.now();
while (!state.matchWinner || escapingC4()) {
  tick();
  const at = performance.now();
  rec?.capture();
  capture += performance.now() - at;
}
const ms = performance.now() - begin;
const result = rec?.finish();
console.log({
  ticks: state.tick,
  rounds: state.round,
  ms,
  capture,
  cost: capture / state.tick,
  bytes: result && result.tape.bytes + Buffer.byteLength(JSON.stringify(result.tape)),
  error: result?.tape.error,
});

if (result) {
  const reader = new Reader(result.tape, Buffer.concat(result.parts));
  for (const marker of result.tape.rounds) {
    reader.seek(marker.frame, 0);
    assert.equal(state.round, marker.round);
  }
  const kills = result.tape.events.filter((e) => e.kind === "kill");
  for (const e of kills) {
    reader.seek(e.tick, e.actor);
    assert.equal(state.tick, e.tick);
  }
  console.log("Verified round starts and kill ticks", result.tape.rounds.length, kills.length);
}
