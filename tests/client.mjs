import { registerHooks } from "node:module";
import fs from "node:fs";
import assert from "node:assert/strict";
import config from "../vite.config.mjs";
const manifest = config.plugins
  .find((p) => p.name === "local-audio")
  .load.call({ meta: { watchMode: false } }, "\0virtual:audio-files");
registerHooks({
  resolve(spec, ctx, next) {
    const source =
      spec === "virtual:audio-files"
        ? manifest
        : spec === "./view.ts"
          ? "export function draw(){}export function resize(){}export async function warmView(){}"
          : null;
    return source
      ? {
          url: "data:text/javascript," + encodeURIComponent(source),
          shortCircuit: true,
        }
      : next(spec, ctx);
  },
});
const calls = [],
  elements = {},
  handlers = {},
  sources = [],
  panners = [],
  filters = [],
  params = () => ({ value: 0 });
const ctx = new Proxy(
  {},
  { get: (obj, key) => obj[key] ?? ((...args) => calls.push([key, ...args])) },
);
class E {
  constructor() {
    this.children = [];
    this.style = {};
    this.attributes = {};
    this.classList = { toggle() {} };
    this.nextElementSibling = {};
    this.selectedIndex = 0;
  }
  append(...els) {
    this.children.push(...els);
  }
  add(el) {
    this.append(el);
  }
  get length() {
    return this.children.length;
  }
  replaceChildren() {
    this.children = [];
  }
  getContext() {
    return ctx;
  }
  set innerHTML(html) {
    parse(html);
  }
  get valueAsNumber() {
    return +this.value;
  }
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
}
function parse(html) {
  for (const [tag, id] of html.matchAll(/<[^>]*?\bid="([^"]+)"[^>]*>/g)) {
    const el = (elements[id] = new E());
    for (const [, key, value] of tag.matchAll(
      /(type|min|max|value)="([^"]+)"/g,
    ))
      el[key] = value;
  }
}
parse(fs.readFileSync("index.html", "utf8"));
let saved = "bad json";
const listen = (name, fn) => (handlers[name] ??= []).push(fn);
const ev = (name, data = {}) => {
  let stop = false,
    prevent = false;
  for (const fn of handlers[name] ?? []) {
    fn({
      ...data,
      preventDefault() {
        prevent = true;
      },
      stopImmediatePropagation() {
        stop = true;
      },
    });
    if (stop) break;
  }
  return prevent;
};
const node = () => ({
  connect(n) {
    return n;
  },
  gain: params(),
  positionX: params(),
  positionY: params(),
  positionZ: params(),
  frequency: params(),
  Q: params(),
  threshold: params(),
  ratio: params(),
  attack: params(),
  release: params(),
  playbackRate: params(),
  stop() {},
  start() {
    sources.push(this);
  },
});
let raf, interval;
Object.assign(globalThis, {
  Element: E,
  HTMLElement: E,
  KeyboardEvent: class {},
  innerWidth: 1280,
  innerHeight: 720,
  Option: E,
  window: { addEventListener: listen },
  document: {
    addEventListener: listen,
    body: new E(),
    getElementById: (id) => elements[id],
    querySelector: (q) => elements[q.slice(1)] ?? new E(),
    createElement: () => new E(),
    exitPointerLock() {
      document.pointerLockElement = null;
      ev("pointerlockchange");
    },
  },
  localStorage: { getItem: () => saved, setItem: (k, v) => (saved = v) },
  location: { hostname: "example.org" },
  setInterval(fn) {
    interval = fn;
  },
  requestAnimationFrame(fn) {
    raf = fn;
  },
  fetch: async (url) => ({
    arrayBuffer: async () => fs.readFileSync("public" + url),
  }),
  AudioContext: class {
    sampleRate = 44100;
    state = "running";
    currentTime = 0;
    listener = new Proxy({}, { get: () => params() });
    createGain = node;
    createDynamicsCompressor = node;
    createBufferSource = node;
    createPanner() {
      let n = node();
      panners.push(n);
      return n;
    }
    createBiquadFilter() {
      let n = node();
      filters.push(n);
      return n;
    }
    createBuffer(c, len, r) {
      const a = new Float32Array(len);
      return {
        length: a.length,
        sampleRate: r,
        numberOfChannels: 1,
        duration: len / r,
        getChannelData: () => a,
      };
    }
    // The graph test uses a synthetic impulse. MP3 decoding needs a browser or external decoder.
    async decodeAudioData(bytes) {
      assert.ok(bytes.length > 512);
      const buffer = this.createBuffer(1, 44100, 44100);
      buffer.getChannelData(0)[500] = 0.5;
      return buffer;
    }
  },
});
await import("../src/main.ts");
await new Promise((r) => setImmediate(r));
const game = await import("../src/game.ts"),
  { p, input, state: s, tick } = game;
const { cross, initSettings, action } = await import("../src/settings.ts");
const e = elements;
assert.equal(
  e.status.children.filter((el) => el.textContent.includes("Stable Audio"))
    .length,
  15,
);
e.sens.value = "1.5";
e.sens.oninput();
e.color.value = "#ff00bb";
e.color.oninput();
calls.length = 0;
cross(ctx, 0, 0, 10);
assert.equal(ctx.fillStyle, "#ff00bb");
assert.equal(calls.filter((c) => c[0] === "fillRect").at(-1)[1], 14);
e.dynamic.checked = false;
e.dynamic.oninput();
calls.length = 0;
cross(ctx, 0, 0, 10);
assert.equal(calls.filter((c) => c[0] === "fillRect").at(-1)[1], 4);
e.keys.children[0].children[0].onclick();
ev("keydown", { code: "KeyD" });
assert.equal(action("KeyD"), "KeyW");
assert.equal(action("KeyW"), "KeyD");
e.keys.children[4].children[0].onclick();
ev("mousedown", { button: 2 });
assert.equal(action("Mouse2"), "Space");
e.keys.children[7].children[0].onclick();
ev("wheel", { deltaY: -1 });
assert.equal(action("WheelUp"), "KeyR");
const copy = saved;
e.reset.onclick();
saved = copy;
initSettings();
assert.equal(input.sens, 1.5);
assert.equal(action("WheelUp"), "KeyR");
assert.equal(e.color.value, "#ff00bb");
e.reset.onclick();
await new Promise((r) => setImmediate(r));
assert.equal(ev("keydown", { code: "KeyW" }), false);
document.pointerLockElement = document.body;
ev("pointerlockchange");
assert.ok(ev("keydown", { code: "KeyW", ctrlKey: true }));
assert.ok(input.keys.has("KeyW"));
ev("keyup", { code: "KeyW" });
p.yaw = 0;
tick();
assert.ok(p.vz < 0);
ev("keydown", { code: "KeyS" });
ev("keyup", { code: "KeyS" });
tick();
assert.ok(p.vz < 0 && p.vz > -0.3);
assert.equal(action("Digit3"), "Digit3");
const knifeAmmo = p.ammo[p.gun];
ev("keydown", { code: "Digit3" });
tick();
assert.equal(p.knifeEquipped, true);
ev("keyup", { code: "Digit3" });
ev("mousedown", { button: 0 });
tick();
assert.ok(p.knifeSwing > 0);
assert.equal(p.ammo[p.gun], knifeAmmo);
ev("mouseup", { button: 0 });
ev("keydown", { code: "Digit1" });
tick();
assert.equal(p.knifeEquipped, false);
assert.equal(p.gun, s.primary);
ev("keyup", { code: "Digit1" });
ev("wheel", { deltaY: 1, timeStamp: 1 });
tick();
assert.equal(p.gun, 2);
ev("wheel", { deltaY: 1, timeStamp: 10 });
tick();
assert.equal(p.gun, 2);
ev("wheel", { deltaY: -1, timeStamp: 150 });
tick();
assert.equal(p.gun, 0);
while (p.switchTicks) tick();
p.cool = 0;
ev("mousedown", { button: 0 });
tick();
assert.equal(p.ammo[0], 29);
ev("mouseup", { button: 0 });
const n = sources.length,
  m = sources.filter((s) => !s.loop).length;
for (let i = 0; i < 16; i++) if (i !== 8) s.sound(i, p.x + i, p.y, p.z, false);
assert.equal(sources.length, n + 15);
assert.ok(
  sources
    .slice(n)
    .every((s) => s.buffer.getChannelData().some((v) => Math.abs(v) > 0.1)),
);
assert.equal(panners[m + 4].panningModel, "HRTF");
assert.equal(panners[m + 4].positionX.value, p.x + 4);
assert.ok(filters[m + 4].frequency.value < filters[m].frequency.value);
const feed = [];
ctx.fillText = (text, x, y) => {
  if (text === "ally" || text === "enemy") feed.push([text, y, ctx.fillStyle]);
};
s.log.push(
  { text: "ally", ally: true, expiry: s.tick + 500 },
  { text: "enemy", ally: false, expiry: s.tick + 500 },
);
raf(100);
assert.deepEqual(feed, [["ally", 39, "#65b8ff"], ["enemy", 68, "#ff7777"]]);
const { enemySightings } = await import("../src/game.ts");
calls.length = 0;
s.tick = 128;
enemySightings[p.team][1].visible = true;
enemySightings[p.team][1].x = 2;
enemySightings[p.team][1].z = 3;
enemySightings[p.team][2].visible = false;
enemySightings[p.team][2].x = -1;
enemySightings[p.team][2].z = 4;
enemySightings[p.team][2].lostAt = 0;
raf(200);
assert.ok(
  calls.some(
    (call) => call[0] === "fillRect" && call[1] === 95 && call[2] === 125 &&
      call[3] === 4 && call[4] === 4,
  ),
);
assert.ok(
  calls.some(
    (call) => call[0] === "arc" && call[1] === 88 && call[2] === 130 &&
      call[3] === 2.5,
  ),
);
assert.equal(e["bot-level-3"].getAttribute("aria-pressed"), "true");
for (let level = 1; level <= 10; level++) {
  e["bot-level-" + level].onclick();
  assert.equal(game.botDifficulty, level);
  assert.equal(
    e["bot-level-label"].textContent,
    "LEVEL " + level + "　" + ["初心者", "初級者", "中級者", "上級者", "最上級者", "超人", "達人", "名人", "伝説", "神速"][level - 1],
  );
  assert.equal(saved, String(level));
}
e["bot-level-3"].onclick();
e.bomb.onclick();
document.pointerLockElement = document.body;
ev("pointerlockchange");
ev("keydown", { code: "KeyB" });
assert.equal(e.shopPanel.hidden, false);
s.buyTicks = 100;
s.time = 200;
await new Promise((resolve) => setTimeout(resolve, 40));
interval();
assert.ok(s.buyTicks < 100 && s.buyTicks > 0);
assert.ok(s.time < 200);
s.buyTicks = 2;
await new Promise((resolve) => setTimeout(resolve, 30));
interval();
assert.equal(s.buyTicks, 0);
assert.equal(e.shopPanel.hidden, true);
assert.equal(e.home.hidden, false);
assert.equal(e.shopStatus.textContent, "購入時間終了");
const expiredTick = s.tick;
await new Promise((resolve) => setTimeout(resolve, 25));
interval();
assert.ok(s.tick > expiredTick);
console.log(
  "PASS simulated DOM, controls, shop timer, persistence, canvas and spatial audio graph",
);
