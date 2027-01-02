import test from "node:test";
import assert from "node:assert/strict";
import { MapBanUI } from "../src/mapBanUI.ts";
import { disposeDuels, parkDuel, startDuel } from "../src/duelPreload.ts";
import { rankedMaps } from "../src/mapBan.ts";

test("one tap waits for all maps, preserves the ban and reuses scenes", t => {
  const frames = [], nodes = new Map();
  const element = () => Object.assign(new EventTarget(), {
    showModal() {}, focus() {}, setAttribute() {}, removeAttribute() {}, replaceChildren() {},
    append(...children) { this.lastElementChild = children.at(-1); },
    remove() { this.removed = true; },
  });
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  const globals = {
    window: Object.assign(new EventTarget(), { setTimeout }),
    location: { pathname: "/", origin: "https://example.test" },
    document: {
      querySelector: get, getElementById: get, createElement: element,
      body: { append(frame) { frame.contentWindow = { focus() {} }; frames.push(frame); } },
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    globalThis[key] = value;
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  let starts = 0, parks = 0;
  for (const choice of ["egypt", "auto"]) {
    let sent;
    const ui = new MapBanUI(map => { sent = map; }, () => {}, true, true);
    ui.cards.get(choice).onclick();
    assert.equal(frames.length, rankedMaps.length);
    if (!starts) for (const frame of frames) {
      assert.equal(ui.lock.disabled, true);
      frame.contentWindow.duelScene = { start() { starts++; }, park() { parks++; } };
      window.dispatchEvent(new MessageEvent("message", { data: "duelLoaded", origin: location.origin }));
    }
    assert.equal(ui.lock.disabled, false);
    ui.lock.onclick();
    assert.equal(sent, choice);
    assert.equal(ui.lock.disabled, true);
    ui.reveal({ mine: choice, theirs: "auto", map: "ascent" }, () => startDuel("ascent", 7));
    ui.lock.onclick();
    assert.equal(frames[0].id, "rankArena");
    parkDuel();
  }
  assert.deepEqual([starts, parks], [2, 2]);
  disposeDuels();
  assert.ok(frames.every(frame => frame.removed));
});
