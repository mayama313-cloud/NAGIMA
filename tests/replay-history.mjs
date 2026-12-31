import assert from "node:assert/strict";
import { offerSave, recording, setupHistory } from "../src/history.ts";
import { Recorder, Reader } from "../src/replay.ts";
import { crosshairDefaults, replayCrosshair } from "../src/crosshair.ts";
import { start, tick, state } from "../src/game.ts";

// Exercise the real result and history callbacks with an asynchronous,
// in-memory substitute for the two IDB stores.
const rows = new Map(),
  videos = new Map();
const request = (result) => {
  const r = { result: structuredClone(result) };
  queueMicrotask(() => r.onsuccess?.());
  return r;
};
globalThis.indexedDB = { open: () => requestDB() };
function requestDB() {
  const r = {
    result: {
      close() {},
      transaction() {
        const tx = {
          objectStore(name) {
            const store = name === "matches" ? rows : videos;
            return {
              get: (key) => request(store.get(key)),
              getAll: () => request([...store.values()]),
              delete: (key) => store.delete(key),
              add: (value, key) => store.set(key ?? value.id, structuredClone(value)),
              put: (value) => store.set(value.id, structuredClone(value)),
            };
          },
        };
        setImmediate(() => tx.oncomplete());
        return tx;
      },
    },
  };
  queueMicrotask(() => r.onsuccess());
  return r;
}
class Element {
  children = [];
  value = "";
  checked = false;
  setAttribute() {}
  replaceChildren(...children) {
    this.children = children;
  }
  append(...children) {
    this.children.push(...children);
  }
  showModal() {}
}
const elements = {};
const el = (id) => (elements[id] ??= new Element());
globalThis.document = { getElementById: el, createElement: () => new Element() };
globalThis.window = { addEventListener() {} };
globalThis.confirm = () => true;
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve));
};
function match(mode) {
  const rec = new Recorder(mode);
  start(mode !== "デスマッチ", 1);
  rec.capture();
  for (let n = 0; n < 8; n++) {
    tick();
    rec.capture();
  }
  return rec.finish();
}
setupHistory();
el("history").onclick();
await flush();
assert.match(el("historyList").textContent, /履歴/);
offerSave(match("デスマッチ"), 0);
await flush();
assert.equal(rows.size, 0);
await el("saveReplay").onclick();
assert.equal(rows.size, 1);
await el("saveReplay").onclick();
assert.equal(rows.size, 0);
offerSave(match("爆破"), 0);
await flush();
assert.equal(rows.size, 1);
await el("saveReplay").onclick();
assert.equal(rows.size + videos.size, 0);
const cfg = { ...crosshairDefaults, color: "#112233", dot: true, shape: "T", vol: 0.3 };
offerSave(match("ランク"), 0, cfg);
cfg.color = "#abcdef";
await flush();
const [entry, blob] = await recording([...rows.keys()][0]);
assert.deepEqual(replayCrosshair(entry.tape.crosshair), { ...crosshairDefaults, color: "#112233", dot: true, shape: "T" });
assert.equal("vol" in entry.tape.crosshair, false);
const reader = new Reader(entry.tape, new Uint8Array(await blob.arrayBuffer()));
reader.seek(7, 3);
assert.equal(state.tick, 7);
el("history").onclick();
await flush();
await el("historyList").children[0].children[0].onclick();
assert.ok(rows.get(entry.id).heart);
el("onlyHeart").checked = true;
el("historyMode").value = "爆破";
await el("historyMode").onchange();
assert.equal(el("historyList").children.length, 0);
el("historyMode").value = "ランク";
await el("historyMode").onchange();
assert.equal(el("historyList").children.length, 1);
await el("historyDetail").children.at(-1).onclick();
assert.equal(rows.size + videos.size, 0);
console.log("Save, opt out, reopen, favourite, filter, delete OK");
