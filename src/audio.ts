import { state as s, p } from "./game.ts";
export const titles = [
  "AK",
  "AWP",
  "Pistol",
  "Deagle",
  "足音",
  "ヘッドショット",
  "リロード",
  "C4",
  "メニュー BGM",
];
const ctx = new AudioContext({ latencyHint: "interactive" }),
  main = ctx.createGain();
main.connect(ctx.destination);
main.gain.value = 0.45;
export function volume(value: number) {
  main.gain.value = value;
}
function synth(id: number) {
  const rate = ctx.sampleRate,
    len = id === 8 ? 16 : id === 6 ? 1.25 : 0.8;
  const b = ctx.createBuffer(1, len * rate, rate),
    v = b.getChannelData(0);
  const freq = [112, 74, 180, 86, 95, 1450, 680, 990, 0][id],
    notes = [110, 130.81, 82.41, 98];
  let lp = 0;
  for (let i = 0; i < v.length; i++) {
    const t = i / rate,
      noise = Math.random() * 2 - 1;
    lp = 0.8 * lp + 0.2 * noise;
    if (id === 8) {
      const n = notes[Math.floor(t / 4)],
        q = t % 0.5;
      v[i] =
        (0.12 * Math.sin(Math.PI * n * t) +
          0.048 * Math.sin(Math.PI * n * t * 3) +
          0.11 *
            Math.cos(6.283 * n * q * (2 + (Math.floor(t * 2) % 3))) *
            Math.exp(-q * 9)) *
        Math.min(1, t * 2, (16 - t) * 2);
    } else if (id < 4) {
      v[i] =
        (0.64 * noise * Math.exp(-t * 38) +
          lp +
          0.52 * Math.sin(6.283 * freq * t + 10 * (1 - Math.exp(-t * 75)))) *
        Math.exp(-t * (id === 1 ? 7 : 15));
    } else if (id === 6)
      v[i] =
        noise *
        0.45 *
        Math.exp(-(t < 0.4 ? t : t < 0.92 ? t - 0.4 : t - 0.92) * 45);
    else if (id === 4)
      v[i] = (lp + 0.18 * Math.sin(500 * t)) * Math.exp(-t * 25);
    else v[i] = 0.43 * Math.sin(freq * t * 6.283) * Math.exp(-t * 21);
  }
  return b;
}
const fallback = titles.map((_, i) => synth(i)),
  bank = fallback.slice();
const nodes = Array.from({ length: 36 }, () => {
  const pan = ctx.createPanner(),
    gain = ctx.createGain();
  pan.distanceModel = "inverse";
  pan.refDistance = 3;
  pan.connect(gain);
  gain.connect(main);
  return { pan, gain };
});
const pool = Array.from({ length: 144 }, () => ctx.createBufferSource());
let cursor = 0,
  voice = 0,
  used = 0;
// Buffer sources are single-use. Replenish outside simulation and drawing.
setInterval(() => {
  while (used) {
    pool[(cursor - used + pool.length) % pool.length] =
      ctx.createBufferSource();
    used--;
  }
}, 75);
s.sound = (id, x, y, z, self) => {
  if (ctx.state !== "running" || used >= pool.length) return;
  const src = pool[cursor],
    n = nodes[voice];
  cursor = (cursor + 1) % pool.length;
  voice = (voice + 1) % nodes.length;
  used++;
  src.buffer = bank[id];
  if (self) src.connect(main);
  else {
    n.pan.positionX.value = x;
    n.pan.positionY.value = y;
    n.pan.positionZ.value = z;
    src.connect(n.pan);
  }
  src.start();
};
export function listen() {
  const l = ctx.listener;
  l.positionX.value = p.x;
  l.positionY.value = p.y + p.eye;
  l.positionZ.value = p.z;
  l.forwardX.value = Math.sin(p.yaw);
  l.forwardZ.value = -Math.cos(p.yaw);
}
let bg: AudioBufferSourceNode | undefined,
  menu = true;
export function music(on: boolean) {
  menu = on;
  if (bg) {
    bg.stop();
    bg = undefined;
  }
  if (on && ctx.state === "running") {
    bg = ctx.createBufferSource();
    bg.buffer = bank[8];
    bg.loop = true;
    bg.connect(main);
    bg.start();
  }
}
export function unlock() {
  if (ctx.state !== "running") ctx.resume().then(() => music(menu));
}
const status = document.querySelector("#status")!,
  credits = document.querySelector("#credits")!;
const info = titles.map(() => ({
  name: "Web Audio",
  error: "",
  credit: null as null | {
    title: string;
    author: string;
    url: string;
    license: string;
  },
}));
function report() {
  credits.replaceChildren();
  status.replaceChildren();
  for (let i = 0; i < 9; i++) {
    const item = info[i],
      c = item.credit;
    const row = document.createElement("div");
    row.textContent = titles[i] + "　" + item.name + " " + item.error;
    status.append(row);
    if (c) {
      const a = document.createElement("a");
      a.href = c.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = [titles[i], c.title, c.author, c.license, c.url].join(
        " / ",
      );
      credits.append(a);
    }
  }
  if (!credits.childElementCount)
    credits.textContent = "使用中の外部フリー音源はありません";
}
let revision = 0;
async function load(i: number, mode: string, rev: number) {
  let fail = "";
  for (;;) {
    try {
      if (mode === "synth") break;
      const r = await fetch("/api/audio/" + mode + "/" + i, {
        method: "POST",
        headers: { "X-Nagima": "1" },
      });
      const data = await r.json();
      if (!data.url) {
        fail += data.error;
        break;
      }
      const res = await fetch(data.url, { cache: "no-store" });
      let buf = await ctx.decodeAudioData(await res.arrayBuffer());
      // Layer the CC0 metal impacts with the corresponding weapon report.
      if (data.source === "free" && i < 4) {
        const dry = fallback[i].getChannelData(0),
          layer = buf.getChannelData(0);
        buf = ctx.createBuffer(1, dry.length, ctx.sampleRate);
        const mix = buf.getChannelData(0);
        for (let k = 0; k < mix.length; k++)
          mix[k] = dry[k] * 0.75 + (layer[k] || 0) * 0.38;
      }
      if (rev !== revision) return;
      bank[i] = buf;
      info[i] = {
        name: data.source === "free" ? "フリー" : "Stable Audio",
        credit: data.credit,
        error: fail + data.error,
      };
      if (i === 8 && menu) music(true);
      report();
      return;
    } catch {
      fail += " 読込失敗";
      if (mode === "free") break;
      mode = "free";
    }
  }
  if (rev !== revision) return;
  bank[i] = fallback[i];
  info[i] = { name: "Web Audio 合成", error: fail, credit: null };
  if (i === 8 && menu) music(true);
  report();
}
export async function selectAudio(mode: string, id = -1) {
  const rev = ++revision;
  if (id >= 0) await load(id, mode, rev);
  else await Promise.all(titles.map((_, i) => load(i, mode, rev)));
}
report();
selectAudio("auto");
