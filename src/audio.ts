import audioFiles, { local } from "virtual:audio-files";
import { state as s, p, viewActor } from "./game.ts";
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
  "武器切替",
  "着地",
  "ジャンプ",
  "被弾",
  "キル",
  "ACE",
  "足音・鋼板",
];
const ctx = new AudioContext({ latencyHint: "interactive" }),
  main = ctx.createGain();
const limiter = ctx.createDynamicsCompressor();
limiter.threshold.value = -12;
limiter.ratio.value = 6;
limiter.attack.value = 0.003;
limiter.release.value = 0.13;
main.connect(limiter).connect(ctx.destination);
main.gain.value = 0.45;
export function volume(value: number) {
  main.gain.value = value;
}
function synth(id: number) {
  const rate = ctx.sampleRate,
    len = id === 8 ? 16 : id === 6 ? 1.25 : 0.8;
  const b = ctx.createBuffer(1, len * rate, rate),
    v = b.getChannelData(0);
  const freq = [
      112, 74, 180, 86, 95, 1450, 680, 990, 0, 810, 75, 230, 105, 1260, 1840,
      310,
    ][id],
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
    else if ([4, 10, 11, 12, 15].includes(id))
      v[i] = (lp + 0.18 * Math.sin(freq * 6.28 * t)) * Math.exp(-t * 25);
    else v[i] = 0.43 * Math.sin(freq * t * 6.283) * Math.exp(-t * 21);
  }
  return b;
}
const fallback = titles.map((_, i) => synth(i)),
  bank = fallback.slice();
const nodes = Array.from({ length: 48 }, () => {
  const pan = ctx.createPanner(),
    filter = ctx.createBiquadFilter(),
    gain = ctx.createGain();
  pan.panningModel = "HRTF";
  pan.distanceModel = "inverse";
  pan.refDistance = 4;
  pan.rolloffFactor = 0.6;
  filter.type = "lowpass";
  filter.Q.value = -3;
  pan.connect(filter).connect(gain).connect(main);
  return {
  pan,
  filter,
  gain,
  until: 0,
  source: null as AudioBufferSourceNode | null,
  started: false,
};
});
let foot = 1;
s.sound = (id, x, y, z, self, ally) => {
  if (ctx.state !== "running") return;
  const now = ctx.currentTime;
  const n =
    nodes.find((v) => v.until <= now) ??
    nodes.reduce((a, b) => (a.until < b.until ? a : b));
  n.source?.stop();
  const src = ctx.createBufferSource();
  n.source = src;
  src.buffer = bank[id];
  const step = id === 4 || id === 15,
    gun = id < 4;
  const ear = viewActor();
  const horizontalDistance = self ? 0 : Math.hypot(ear.x - x, ear.z - z);
  // Gunshots carry across the map. Every other remote sound is inaudible
  // beyond the same 24-unit radius used by bot hearing.
  if (!self && !gun && horizontalDistance > 24) return;
  const distance = self
    ? 0
    : Math.hypot(ear.x - x, ear.y + ear.eye - y, ear.z - z);
  const distanceGain = gun
    ? 1 / (1 + distance * 0.035)
    : Math.max(0, 1 - (horizontalDistance / 24) ** 2);
  const pitch = step
    ? (foot = -foot) * 0.05
    : gun
      ? (Math.random() - 0.5) * 0.065
      : 0;
  src.playbackRate.value = (1 + pitch) * (ally && step && !self ? 1.12 : 1);
  const baseGain = gun
    ? self
      ? 0.44
      : 0.65
    : step
      ? self
        ? 0.48
        : 1.1
      : 0.78;
  s.sound = (id, x, y, z, self, ally) => {
  if (ctx.state !== "running") return;

  const ear = viewActor();
  const gun = id < 4;
  const step = id === 4 || id === 15;

  const horizontalDistance = self
    ? 0
    : Math.hypot(ear.x - x, ear.z - z);

  // 範囲外の音は、ノードを確保・停止する前に除外する。
  if (!self && !gun && horizontalDistance > 24) return;

  const distance = self
    ? 0
    : Math.hypot(ear.x - x, ear.y + ear.eye - y, ear.z - z);

  const now = ctx.currentTime;
  const n =
    nodes.find((v) => v.until <= now) ??
    nodes.reduce((a, b) => (a.until < b.until ? a : b));

  // 再生中の古い音だけを停止する。
  if (n.source && n.started) {
    try {
      n.source.stop();
    } catch {
      // 停止済みの場合は何もしない。
    }
  }

  n.source = null;
  n.started = false;

  const src = ctx.createBufferSource();
  n.source = src;

  src.onended = () => {
    if (n.source === src) {
      n.source = null;
      n.started = false;
    }
  };

  src.buffer = bank[id];

  const distanceGain = gun
    ? 1 / (1 + distance * 0.035)
    : Math.max(0, 1 - (horizontalDistance / 24) ** 2);

  const pitch = step
    ? (foot = -foot) * 0.05
    : gun
      ? (Math.random() - 0.5) * 0.065
      : 0;

  src.playbackRate.value =
    (1 + pitch) * (ally && step && !self ? 1.12 : 1);

  const baseGain = gun
    ? self ? 0.44 : 0.65
    : step
      ? self ? 0.48 : 1.1
      : 0.78;

  n.gain.gain.value = baseGain * distanceGain;
  n.filter.frequency.value = Math.max(
    1150,
    19000 / (1 + distance * 0.13),
  );

  if (self) {
    src.connect(n.filter);
  } else {
    n.pan.positionX.value = x;
    n.pan.positionY.value = y;
    n.pan.positionZ.value = z;
    src.connect(n.pan);
  }

  n.until =
    now + src.buffer.duration / src.playbackRate.value + 0.03;

  src.start();
  n.started = true;
};
};
export function listen() {
  const l = ctx.listener,
    v = viewActor();
  l.positionX.value = v.x;
  l.positionY.value = v.y + v.eye;
  l.positionZ.value = v.z;
  l.forwardX.value = Math.sin(v.yaw) * Math.cos(v.pitch);
  l.forwardY.value = Math.sin(v.pitch);
  l.upX.value = -Math.sin(v.yaw) * Math.sin(v.pitch);
  l.upY.value = Math.cos(v.pitch);
  l.upZ.value = Math.cos(v.yaw) * Math.sin(v.pitch);
  l.forwardZ.value = -Math.cos(v.yaw) * Math.cos(v.pitch);
}
let bg: AudioBufferSourceNode | undefined,
  menu = true;
export function music(on: boolean) {
  menu = on;

  if (bg) {
    const old = bg;
    bg = undefined;

    try {
      old.stop();
    } catch {
      // 既に停止済みの場合は無視。
    }
  }

  if (on && ctx.state === "running") {
    const src = ctx.createBufferSource();
    bg = src;
    src.buffer = bank[8];
    src.loop = true;
    src.connect(main);
    src.start();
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
  for (let i = 0; i < titles.length; i++) {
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

export const localAudio = local && location.hostname === "127.0.0.1";
async function resolveTrack(i: number, mode: string) {
  if (localAudio) {
    const r = await fetch("/api/audio/" + mode + "/" + i, {
      method: "POST",
      headers: { "X-Nagima": "1" },
    });
    if (!r.ok) throw Error();
    return r.json();
  }
  const file = audioFiles[i],
    generated = mode === "auto" && file.generated;
  return {
    url: generated || file.free,
    source: generated ? "generated" : "free",
    credit: generated ? null : file.credit,
    error: "",
  };
}
// Remove leading silence and fade tails to keep repeated transients separate.
function prepare(buf: AudioBuffer, id: number) {
  const rate = buf.sampleRate,
    mono = new Float32Array(buf.length);
  for (let i = 0; i < buf.numberOfChannels; i++) {
    const data = buf.getChannelData(i);
    for (let j = 0; j < data.length; j++)
      mono[j] += data[j] / buf.numberOfChannels;
  }
  let peak = 0;
  for (const v of mono) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.0001) throw Error("silent");
  const start = Math.max(
    0,
    mono.findIndex((v) => Math.abs(v) > peak * (id === 15 ? 0.45 : 0.075)) -
      Math.floor(rate * 0.003),
  );
  const seconds = [
    0.46, 1.35, 0.34, 0.66, 0.27, 0.4, 1.65, 0.18, 0, 0.42, 0.42, 0.35, 0.3,
    0.73, 2.25, 0.31,
  ][id];
  const size = Math.min(mono.length - start, Math.floor(rate * seconds));
  const out = ctx.createBuffer(1, size, rate),
    data = out.getChannelData(0);
  for (let j = 0; j < size; j++)
    data[j] =
      ((mono[start + j] * 0.9) / peak) *
      Math.min(1, (size - j) / (rate * 0.045));
  return out;
}
let revision = 0;
async function load(i: number, mode: string, rev: number) {
  let fail = "";
  for (;;) {
    try {
      if (mode === "synth") break;
      const data = await resolveTrack(i, mode);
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
      bank[i] = i === 8 ? buf : prepare(buf, i);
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