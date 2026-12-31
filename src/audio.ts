import { matchSounds, type Equipment } from "./equipment.ts";
import audioFiles, { local } from "virtual:audio-files";
import { state as s, p, viewActor, suppressedRange, m4Sound, smgSound, boriiikSound, jumpChargeSound, stepGain } from "./game.ts";
import { trace, mapId } from "./world.ts";
import { lift, surfaceAt, rooms, bandRow, bandOfZ } from "./mapData.ts";
import { schoolSounds } from "./schoolsound.ts";
import { nades, FLASH, FRAG, SMOKE, MOLOTOV, REMOTE, HOLE_CHARGE, smokeBlocks } from "./grenade.ts";

export const titles = [
  "AK",
  "AWP",
  "Pistol",
  "Deagle",
  "足音",
  "命中",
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
  "解除開始",
  "設置開始",
  "フラッシュ爆発",
  "フラグ爆発",
  "スモーク展開",
  "モロトフ着火",
  "M4A1", // 22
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

const school = mapId === "school" ? schoolSounds(ctx) : undefined;
// 音の位置は、学校では階を積み重ねた場所になる
const place = (x: number, y: number, z: number) => (school ? lift(x, y, z) : { x, y, z });

export function volume(value: number) {
  main.gain.value = value;
}

function synth(id: number) {
  const rate = ctx.sampleRate,
    len = id === 8 ? 16 : id === 6 ? 1.25 : 0.8;

  const b = ctx.createBuffer(1, len * rate, rate),
    v = b.getChannelData(0);

  const freq = [
      112, 74, 180, 86, 95, 55, 680, 990, 0, 810, 75, 230, 105, 1260, 1840,
      310, 1900, 420, 2400, 48, 300, 200, 140,
    ][id],
    notes = [110, 130.81, 82.41, 98];

  let lp = 0, wind = 0, phase = 0;

  for (let i = 0; i < v.length; i++) {
    const t = i / rate,
      noise = Math.random() * 2 - 1;

    lp = 0.8 * lp + 0.2 * noise;

    if (id === jumpChargeSound) {
      const sweep = Math.exp(-((t - 0.11) ** 2) / 0.006);
      wind += (noise - wind) * (0.025 + 0.17 * sweep);
      phase += 2 * Math.PI * (180 + 520 * sweep) / rate;
      v[i] = (wind + 0.09 * Math.sin(phase)) * sweep * Math.min(1, t * 60);
    } else if (id === 8) {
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
    } else if (id === 5) {
      // 命中音「ドン」：低い音が下がりながら響き、最初に短い打撃音が入る
      const phase = 6.283 * (freq * t + (110 / 35) * (1 - Math.exp(-t * 35)));
      v[i] = Math.max(-1, Math.min(1,
        (1.1 * Math.sin(phase) + 1.2 * lp * Math.exp(-t * 60)) *
          Math.exp(-t * 14) * Math.min(1, t * 700),
      ));
    } else if (id === 22) {
      // M4A1：消音器の「プシュッ」という短くこもった音
      v[i] = (lp + 0.25 * Math.sin(6.283 * freq * t)) * Math.exp(-t * 34);
    } else if (id === 16) {
      // 解除開始「ピピッ」：短い高音を2回
      v[i] = t % 0.11 < 0.06 && t < 0.17
        ? 0.5 * Math.sin(6.283 * freq * t) * Math.min(1, (t % 0.11) * 400, (0.06 - (t % 0.11)) * 400)
        : 0;
    } else if (id === 17) {
      // 設置開始：カチッという音の後、低い電子音が上がる
      const tone = t < 0.16 ? freq : freq * 1.5;
      v[i] = noise * 0.5 * Math.exp(-t * 120) +
        (t > 0.04 && t < 0.34
          ? 0.3 * Math.sign(Math.sin(6.283 * tone * t)) * Math.min(1, (t - 0.04) * 100, (0.34 - t) * 40)
          : 0);
    } else if (id === 18) {
      // フラッシュ：破裂音と耳鳴り
      v[i] = noise * 0.8 * Math.exp(-t * 40) + 0.25 * Math.sin(6.283 * freq * t) * Math.exp(-t * 4);
    } else if (id === 19) {
      // フラグ：低く重い爆発
      v[i] = Math.max(-1, Math.min(1,
        (1.6 * lp + Math.sin(6.283 * freq * t) + 0.5 * noise * Math.exp(-t * 25)) * Math.exp(-t * 5)));
    } else if (id === 20) {
      // スモーク：吹き出す音
      v[i] = (noise - lp) * 0.35 * Math.min(1, t * 30) * Math.exp(-t * 5);
    } else if (id === 21) {
      // モロトフ：瓶が割れて燃え上がる
      v[i] = noise * 0.5 * Math.exp(-t * 60) + 0.9 * lp * Math.min(1, t * 6) * Math.exp(-t * 4) +
        0.15 * Math.sin(6.283 * 3100 * t) * Math.exp(-t * 30);
    } else if (id === 6) {
      v[i] =
        noise *
        0.45 *
        Math.exp(-(t < 0.4 ? t : t < 0.92 ? t - 0.4 : t - 0.92) * 45);
    } else if ([4, 10, 11, 12, 15].includes(id)) {
      v[i] = (lp + 0.18 * Math.sin(freq * 6.28 * t)) * Math.exp(-t * 25);
    } else {
      v[i] = 0.43 * Math.sin(freq * t * 6.283) * Math.exp(-t * 21);
    }
  }

  return b;
}

const fallback: AudioBuffer[] = [], bank: AudioBuffer[] = [];
const synthesized = (id: number) => fallback[id] ??= synth(id);

// Boriiik：AWPの銃声（読み込んだ音源）を元に、低音と余韻を削って軽くし、
// 弾が空気を裂く「ビュン」というノイズを薄く重ねる
const boriiikShots = new WeakMap<AudioBuffer, AudioBuffer>();
function boriiikShot(base: AudioBuffer) {
  let out = boriiikShots.get(base);
  if (out) return out;
  const rate = base.sampleRate,
    src = base.getChannelData(0),
    size = Math.min(src.length, Math.round(rate * 0.9));
  out = ctx.createBuffer(1, size, rate);
  const data = out.getChannelData(0),
    bass = 1 - Math.exp(-6.283 * 220 / rate);
  let low = 0, a = 0, b = 0, peak = 0;
  for (let i = 0; i < size; i++) {
    const t = i / rate;
    low += (src[i] - low) * bass;
    // ノイズの帯域を高い方から低い方へ動かす（音程のある電子音は使わない）
    const center = 900 + 2800 * Math.exp(-t * 9),
      noise = Math.random() * 2 - 1;
    a += (noise - a) * (1 - Math.exp(-6.283 * center / rate));
    b += (a - b) * (1 - Math.exp(-6.283 * center * 0.5 / rate));
    const whoosh = (a - b) * 0.45 * Math.min(1, Math.max(0, t - 0.02) * 30) * Math.exp(-t * 8);
    data[i] = ((src[i] - 0.6 * low) * Math.exp(-Math.max(0, t - 0.12) * 3) + whoosh) *
      Math.min(1, (size - i) / (rate * 0.05));
    peak = Math.max(peak, Math.abs(data[i]));
  }
  // 音源と同じ最大音量(0.9)にそろえる
  if (peak > 0) for (let i = 0; i < size; i++) data[i] *= 0.9 / peak;
  boriiikShots.set(base, out);
  return out;
}

// 定位用の部品は1つの音につき1回だけ使う。使い回すと、HRTFが前の音の方向から
// 今の方向へ少しずつ移るため、足音の出だしが別の方向から聞こえる
function makeChain() {
  const pan = ctx.createPanner(),
    filter = ctx.createBiquadFilter(),
    gain = ctx.createGain();

  pan.panningModel = "HRTF";
  pan.distanceModel = "inverse";
  pan.refDistance = 3.2;
  pan.rolloffFactor = 0.72;
  pan.coneInnerAngle = 360;
  pan.coneOuterAngle = 360;
  pan.coneOuterGain = 1;

  filter.type = "lowpass";
  filter.Q.value = -2;

  pan.connect(filter).connect(gain).connect(main);
  return { pan, filter, gain };
}
// 同時に鳴らせる数は48まで
const nodes = Array.from({ length: 48 }, () => ({
  ...makeChain(),
  until: 0,
  source: null as AudioBufferSourceNode | null,
  started: false,
}));

const reloadMap = new Map<
  number,
  { source: AudioBufferSourceNode; slot: (typeof nodes)[number] }
>();

let reloadNode: (typeof nodes)[number] | null = null,
  reloadSource: AudioBufferSourceNode | null = null;

function stopReloadEntry(
  actorId: number,
  entry: { source: AudioBufferSourceNode; slot: (typeof nodes)[number] },
) {
  reloadMap.delete(actorId);
  try {
    entry.source.stop();
  } catch {
    // 既に停止済みの場合は無視する。
  }
  try {
    entry.source.disconnect();
  } catch {
    // 切断済みの場合は無視する。
  }
  if (entry.slot.source === entry.source) {
    entry.slot.source = null;
    entry.slot.started = false;
    entry.slot.until = 0;
  }
}

export function stopReloadSound(actorId?: number) {
  if (actorId !== undefined) {
    const entry = reloadMap.get(actorId);
    if (entry) stopReloadEntry(actorId, entry);
    if (actorId === p.id) {
      const src = reloadSource,
        slot = reloadNode;
      reloadSource = null;
      reloadNode = null;
      if (src) {
        try {
          src.stop();
        } catch {}
        try {
          src.disconnect();
        } catch {}
        if (slot && slot.source === src) {
          slot.source = null;
          slot.started = false;
          slot.until = 0;
        }
      }
    }
    return;
  }

  for (const [id, entry] of reloadMap) {
    stopReloadEntry(id, entry);
  }
  const src = reloadSource,
    slot = reloadNode;
  reloadSource = null;
  reloadNode = null;
  if (!src) return;
  try {
    src.stop();
  } catch {
    // 既に停止済みの場合は無視する。
  }
  try {
    src.disconnect();
  } catch {
    // 切断済みの場合は無視する。
  }
  if (slot && slot.source === src) {
    slot.source = null;
    slot.started = false;
    slot.until = 0;
  }
}

let foot = 1, soundRate = 1;

s.sound = (
  id: number,
  x: number,
  y: number,
  z: number,
  self: boolean,
  ally = false,
  actorId?: number,
) => {
  if (ctx.state !== "running") return;

  const resolvedActorId = actorId ?? (self ? p.id : undefined);
  if (id === 6 && resolvedActorId !== undefined) {
    stopReloadSound(resolvedActorId);
  }

  const ear = viewActor();
  const suppressed = suppressedRange(id);
  const gun = id < 4 || id === boriiikSound || suppressed > 0;
  const step = id === 4 || id === 15;
  // 銃声と、設置・解除の開始音はマップ全体に届く
  const door = !!school && id >= 30;
  const far = id < 4 || id === boriiikSound || (id >= 16 && id !== jumpChargeSound && !suppressed && !door);
  const range = suppressed || (door ? 22 : 24);

  const at = place(x, y, z), heard = place(ear.x, ear.y + ear.eye, ear.z);
  const listenerX = heard.x;
  const listenerY = heard.y;
  const listenerZ = heard.z;
  const otherFloor = !!school && !self && bandOfZ(z) !== bandOfZ(ear.z);

  // スモーク越しでは命中効果音を鳴らさない
  if (id === 5 && smokeBlocks(x, y, z, ear.x, ear.y + ear.eye, ear.z)) {
    return;
  }

  const dx = at.x - listenerX;
  const dy = at.y - listenerY;
  const dz = at.z - listenerZ;

  const horizontalDistance = self
    ? 0
    : Math.hypot(dx, dz, otherFloor ? dy : 0);

  // 遠くまで届く音以外は、24m以内でのみ再生する。
  if (!self && !far && horizontalDistance > range) return;

  const distance = self
    ? 0
    : Math.hypot(dx, dy, dz);

  // 足音などの地面付近の音源は、足元と耳の高さの中間からレイを飛ばして壁越えを判定する。
  const occluded =
    !self &&
    trace(
      x,
      step ? y + 0.45 : y,
      z,
      -dx,
      step ? -dy - 0.45 : -dy,
      -dz,
    ) < 0.96;

  const now = ctx.currentTime;

  const n =
    nodes.find((v) => v.until <= now) ??
    nodes.reduce((a, b) => (a.until < b.until ? a : b));

  // 再生中の古い音だけを停止する。
  if (n.source && n.started) {
    try {
      n.source.stop();
    } catch {
      // 既に停止済みの場合は無視する。
    }
  }

  n.source = null;
  n.started = false;

  // 前の音の定位が残らないよう、部品を作り直す
  n.pan.disconnect();
  n.filter.disconnect();
  n.gain.disconnect();
  Object.assign(n, makeChain());

  const src = ctx.createBufferSource();
  n.source = src;

  // 古い音源の終了イベントで新しい音源の状態を壊さない。
  src.onended = () => {
    if (resolvedActorId !== undefined) {
      const cur = reloadMap.get(resolvedActorId);
      if (cur?.source === src) reloadMap.delete(resolvedActorId);
    }
    if (reloadSource === src) {
      reloadSource = null;
      reloadNode = null;
    }
    if (n.source === src) {
      n.source = null;
      n.started = false;
    }
  };

  const track = id === smgSound ? m4Sound : id;
  src.buffer = door ? school!.events[id]
    : school && step ? school.step(surfaceAt(x, z))
    : id === boriiikSound ? boriiikShot(bank[1] ?? synthesized(1))
    : bank[track] ?? synthesized(track);

  // 距離による音量減衰。
  const distanceGain = far
    ? 1 / (1 + distance * 0.035)
    : Math.max(0, 1 - (horizontalDistance / range) ** 2);

  const pitch = step
    ? (foot = -foot) * 0.05
    : gun
      ? (Math.random() - 0.5) * 0.065
      : 0;

  src.playbackRate.value =
    soundRate * (1 + pitch) * (id === smgSound ? 1.28 : id === boriiikSound ? 1.18 : ally && step && !self ? 1.12 : 1);

  // 命中音は銃声に埋もれないように大きめ
  const baseGain = id === 5
    ? 1.3
    : id === smgSound
    ? (self ? 0.15 : 0.2)
    : id === m4Sound
    ? self
      ? 0.26
      : 0.34
    : id === boriiikSound
    ? (self ? 0.36 : 0.55)
    : door
    ? 0.9
    : gun
    ? self
      ? 0.44
      : 0.65
    : step
      ? self
        ? 0.48
        : 1.1
      // 他人のリロード音は聞き取れるように大きくする
      : id === 6 && !self
        ? 1.2
        : 0.78;

  // 水平方向の前後・左右成分を算出し、HRTF の前後混同を軽減する。
  let frontness = 0; // -1（真後ろ）〜 +1（真前）
  if (!self && horizontalDistance > 1e-4) {
    const fwdX = Math.sin(ear.yaw);
    const fwdZ = -Math.cos(ear.yaw);
    frontness = (dx * fwdX + dz * fwdZ) / horizontalDistance;
  }

  // 前方の音は少し明瞭に、後方の音はわずかに抑えて前後判別をしやすくする。
  const directionalGain = self
    ? 1
    : 1 + frontness * (step ? 0.14 : 0.08);

  // 壁越しの場合は音量を22%にする。
  // 上の階や下の階の足音と扉は、床を伝わる低い音としてもう少し残す
  const occlusionGain = occluded ? (otherFloor && (step || door) ? 0.42 : 0.22) : 1;

  n.gain.gain.value =
    baseGain * distanceGain * directionalGain * occlusionGain * (step ? stepGain(resolvedActorId) : 1);

  // 距離による高音の減衰。
  const distanceFilter = Math.max(
    1150,
    19000 / (1 + distance * 0.13),
  );

  // 前方は高域を少し通し、後方はわずかに丸めて前後差をつける。
  const frontFilterScale = self
    ? 1
    : 1 + frontness * 0.18;

  // 壁越しの場合はさらに高音をカットしてこもらせる。
  n.filter.frequency.value = occluded
    ? Math.min(distanceFilter, otherFloor ? 650 : 1100)
    : Math.max(1200, distanceFilter * frontFilterScale);

  if (self) {
    src.connect(n.filter);
  } else {
    // 近距離で真前・真後ろの定位が曖昧にならないよう、最低限の距離感を保つ。
    const panDist = Math.max(distance, 0.35);
    const scale = panDist / Math.max(distance, 1e-4);
    n.pan.positionX.value = listenerX + dx * scale;
    n.pan.positionY.value = listenerY + dy * scale;
    n.pan.positionZ.value = listenerZ + dz * scale;

    src.connect(n.pan);
  }

  n.until =
    now + src.buffer.duration / src.playbackRate.value + 0.03;

  try {
    src.start();
    n.started = true;
    if (id === 6) {
      if (resolvedActorId !== undefined) {
        reloadMap.set(resolvedActorId, { source: src, slot: n });
      }
      if (self) {
        reloadSource = src;
        reloadNode = n;
      }
    }
  } catch {
    if (resolvedActorId !== undefined) {
      const cur = reloadMap.get(resolvedActorId);
      if (cur?.source === src) reloadMap.delete(resolvedActorId);
    }
    if (reloadSource === src) {
      reloadSource = null;
      reloadNode = null;
    }
    if (n.source === src) {
      n.source = null;
      n.started = false;
    }
  }
};

// 風切り音に、容器や中身の小さな音を重ねる。種類ごとに一度だけ合成する。
function flightBuffer(type: number) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.round(rate * 1.2), rate);
  const samples = buffer.getChannelData(0);
  const cutoff = type === FRAG ? 850 : type === FLASH ? 1750 : 1250;
  const windRate = 1 - Math.exp(-2 * Math.PI * cutoff / rate);
  const rumbleRate = 1 - Math.exp(-2 * Math.PI * 220 / rate);
  let wind = 0, rumble = 0, ember = 0;
  const emberDecay = Math.exp(-350 / rate);
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    wind += (noise - wind) * windRate;
    rumble += (noise - rumble) * rumbleRate;
    const flutter = 1 + 0.13 * Math.sin(39 * t) + 0.08 * Math.sin(72 * t);
    let value = (wind - rumble) * flutter;
    if (type === SMOKE) value += (noise - wind) * 0.095; // 缶のシューッという音
    if (type === MOLOTOV) {
      if (Math.random() < 32 / rate) ember = 0.2 + 0.22 * Math.random();
      ember *= emberDecay;
      value += 0.54 * rumble + (noise - wind) * (0.045 + ember);
    }
    samples[i] = value;
  }
  // フラッシュの軽い金具、フラグの低い金属音、瓶の響き、リモコンの樹脂音。
  function rattle(hz: number, decay: number, level: number) {
    for (let at = 0.04; at < 1.15; at += 0.14 + Math.random() * 0.23) {
      const freq = hz * (0.96 + 0.08 * Math.random());
      const start = Math.floor(at * rate);
      for (let i = start; i < samples.length && i < start + rate * 0.16; i++) {
        const t = (i - start) / rate, phase = 2 * Math.PI * freq * t;
        samples[i] += level * Math.exp(-decay * t) * (Math.sin(phase) + 0.45 * Math.sin(2.32 * phase));
      }
    }
  }
  if (type === FLASH) rattle(2450, 75, 0.105);
  if (type === FRAG) rattle(690, 48, 0.13);
  if (type === MOLOTOV) rattle(1580, 26, 0.115);
  if (type === REMOTE) rattle(410, 110, 0.18);
  for (let i = 0; i < samples.length; i++)
    samples[i] *= Math.min(1, i / (rate * 0.01), (samples.length - 1 - i) / (rate * 0.01));
  return buffer;
}

const flightBuffers: AudioBuffer[] = [];
function startFlight(type: number) {
  const chain = makeChain();
  const source = ctx.createBufferSource();
  flightBuffers[type] ??= flightBuffer(type);
  source.buffer = flightBuffers[type];
  source.loop = true;
  chain.gain.gain.value = 0;
  source.connect(chain.pan);
  source.onended = () => {
    source.disconnect();
    chain.pan.disconnect();
    chain.filter.disconnect();
    chain.gain.disconnect();
  };
  source.start(0, Math.random() * source.buffer.duration);
  return { ...chain, source, active: true };
}

// オンラインでは同じ配列要素に別の投げ物が入るため、IDごとに音源を追従させる。
const flights = new Map<number, ReturnType<typeof startFlight>>();
function updateFlights(ear?: ReturnType<typeof viewActor>) {
  const now = ctx.currentTime;
  for (const sound of flights.values()) sound.active = false;
  for (const n of nades) {
    if (!ear || ctx.state !== "running" || document.hidden) break;
    if (n.stuck || n.dud || (n.age > 0 && n.vy === 0)) continue;
    const at = place(n.x, n.y, n.z), heard = place(ear.x, ear.y + ear.eye, ear.z);
    const dx = heard.x - at.x, dy = heard.y - at.y, dz = heard.z - at.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= 16) continue;
    const speed = Math.hypot(n.vx, n.vy, n.vz);
    const sound = flights.get(n.id) ?? startFlight(n.type);
    flights.set(n.id, sound);
    sound.active = true;
    const { pan, filter, gain, source } = sound;
    pan.positionX.value = at.x;
    pan.positionY.value = at.y;
    pan.positionZ.value = at.z;
    const blocked = trace(n.x, n.y, n.z, dx, dy, dz) < 0.96;
    const approach = (dx * n.vx + dy * n.vy + dz * n.vz) / Math.max(1, distance);
    source.playbackRate.setTargetAtTime(soundRate * (0.88 + Math.min(speed, 24) * 0.008 + approach * 0.004), now, 0.025);
    filter.frequency.setTargetAtTime(blocked ? 950 : 8200 - distance * 300, now, 0.025);
    const level = 0.24 * Math.min(1, speed / 15) * (1 - (distance / 16) ** 2);
    gain.gain.setTargetAtTime(blocked ? level * 0.22 : level, now, 0.018);
  }
  for (const [id, sound] of flights) {
    if (sound.active) continue;
    sound.gain.gain.setTargetAtTime(0, now, 0.008);
    sound.source.stop(now + 0.045);
    flights.delete(id);
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) updateFlights();
});

// チャイム、教室の時計、屋上の風
let lastRound = -1, lastTick = 0, ticks = 0, wind: GainNode | undefined;
const environment = new Set<AudioBufferSourceNode>();
function startEnvironment(source: AudioBufferSourceNode) {
  environment.add(source);
  source.addEventListener("ended", () => environment.delete(source));
  source.playbackRate.value = soundRate;
  source.start();
}

// The replay runs in its own document and owns this entire mixer.
export function stopReplayAudio() {
  stopReloadSound();
  for (const n of nodes) {
    if (n.started) n.source?.stop();
    n.source = null;
    n.started = false;
    n.until = 0;
  }
  for (const f of flights.values()) f.source.stop();
  flights.clear();
  for (const source of environment) source.stop();
  environment.clear();
  wind = undefined;
  lastRound = s.round;
  lastTick = ctx.currentTime;
}

function play(buffer: AudioBuffer, level: number) {
  const source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = level;
  source.connect(gain).connect(main);
  startEnvironment(source);
  return source;
}
function ambience(v: ReturnType<typeof viewActor>, rate: number) {
  if (!school || ctx.state !== "running") return;
  if (s.round !== lastRound) {
    lastRound = s.round;
    play(school.chime, 0.22);
  }
  if (!wind) {
    const source = ctx.createBufferSource();
    source.buffer = school.wind;
    source.loop = true;
    wind = ctx.createGain();
    wind.gain.value = 0;
    source.connect(wind).connect(main);
    startEnvironment(source);
  }
  wind.gain.setTargetAtTime(bandOfZ(v.z) === 3 ? 0.3 : 0.015, ctx.currentTime, 0.4);
  if (ctx.currentTime - lastTick < 1 / rate) return;
  lastTick = ctx.currentTime;
  ticks++;
  const ear = lift(v.x, v.y + v.eye, v.z);
  for (const room of rooms) {
    const clock = lift(room.c2 - 31.2, 2.55, bandRow(room.k) - 28);
    const distance = Math.hypot(clock.x - ear.x, clock.y - ear.y, clock.z - ear.z);
    if (distance > 9) continue;
    const chain = makeChain(), source = ctx.createBufferSource();
    source.buffer = ticks % 2 ? school.tick : school.tock;
    chain.pan.positionX.value = clock.x;
    chain.pan.positionY.value = clock.y;
    chain.pan.positionZ.value = clock.z;
    chain.gain.gain.value = 0.16 * (1 - distance / 9) * (trace(room.c2 - 31.2, 2.55, bandRow(room.k) - 28,
      ear.x - clock.x, ear.y - clock.y, ear.z - clock.z) < 0.96 ? 0.2 : 1);
    chain.filter.frequency.value = 9000;
    source.connect(chain.pan);
    source.onended = () => chain.gain.disconnect();
    startEnvironment(source);
  }
}

export function listen(rate = 1) {
  // Event spacing follows the playhead. Limit stretching, but shorten tails at high speed.
  soundRate = Math.max(0.75, rate);
  const l = ctx.listener,
    v = viewActor(),
    ear = place(v.x, v.y + v.eye, v.z);

  l.positionX.value = ear.x;
  l.positionY.value = ear.y;
  l.positionZ.value = ear.z;
  ambience(v, rate);

  l.forwardX.value = Math.sin(v.yaw) * Math.cos(v.pitch);
  l.forwardY.value = Math.sin(v.pitch);
  l.forwardZ.value = -Math.cos(v.yaw) * Math.cos(v.pitch);

  // pitch で up をねじらずワールド上方向に固定し、水平面の前後・左右定位を安定させる。
  l.upX.value = 0;
  l.upY.value = 1;
  l.upZ.value = 0;
  updateFlights(v);
}

let bg: AudioBufferSourceNode | undefined,
  menu = true;

export function music(on: boolean) {
  menu = on;
  if (on) updateFlights();
  if (on) wind?.gain.setTargetAtTime(0, ctx.currentTime, 0.1);

  if (bg) {
    const old = bg;
    bg = undefined;

    try {
      old.stop();
    } catch {
      // 既に停止済みの場合は無視する。
    }
  }

  if (on && ctx.state === "running") {
    const src = ctx.createBufferSource();

    bg = src;
    src.buffer = bank[8] ?? synthesized(8);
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
    row.textContent = titles[i] + " " + item.name + " " + item.error;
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

  if (!credits.childElementCount) {
    credits.textContent = "使用中の外部フリー音源はありません";
  }
}

export const localAudio = local && location.hostname === "127.0.0.1";

async function resolveTrack(i: number, mode: string, signal?: AbortSignal) {
  if (localAudio) {
    const r = await fetch("/api/audio/" + mode + "/" + i, {
      method: "POST",
      signal,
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

    for (let j = 0; j < data.length; j++) {
      mono[j] += data[j] / buf.numberOfChannels;
    }
  }

  let peak = 0;

  for (const v of mono) {
    peak = Math.max(peak, Math.abs(v));
  }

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

  const size = Math.min(mono.length - start, Math.floor(rate * seconds)),
    out = ctx.createBuffer(1, size, rate),
    data = out.getChannelData(0);

  for (let j = 0; j < size; j++) {
    data[j] =
      ((mono[start + j] * 0.9) / peak) *
      Math.min(1, (size - j) / (rate * 0.045));
  }

  return out;
}

let revision = 0;

type CachedSound = { buffer: AudioBuffer; details?: typeof info[number] };
// Ranked arenas get a fresh document, but decoded PCM can be reused across contexts.
function sharedBank() {
  type Host = Window & { nagimaSounds?: Map<string, CachedSound> };
  try {
    return (window.parent as Host).nagimaSounds ??= new Map<string, CachedSound>();
  } catch {
    return new Map<string, CachedSound>();
  }
}
const decoded = sharedBank();
let selectedMode = "auto";
export function replayMixer() {
  music(false);
  let level = 0.45;
  try {
    const cfg = JSON.parse(localStorage.getItem("nagima.settings.v2") || "null")?.cfg;
    if (["auto", "free", "synth"].includes(cfg?.mode)) selectedMode = cfg.mode;
    if (Number.isFinite(cfg?.vol)) level = Math.min(1, Math.max(0, cfg.vol));
  } catch {}
  return { level, context: ctx };
}
const keyFor = (id: number, mode: string) => [ctx.sampleRate, mode, id].join("/");
async function load(i: number, mode: string, rev: number, signal?: AbortSignal) {
  const paid = mode === "generate" || mode === "redo";
  const key = keyFor(i, paid ? "auto" : mode);
  const cached = !paid && decoded.get(key);
  if (cached) {
    bank[i] = cached.buffer;
    if (cached.details) info[i] = cached.details;
    if (i === 8 && menu) music(true);
    return;
  }
  let fail = "";

  for (;;) {
    try {
      // 命中・解除・設置の音は外部の音源に置き換えず、常に合成音を使う
      if (mode === "synth" || i === 5 || i >= 16) break;

      const data = await resolveTrack(i, mode, signal);

      if (!data.url) {
        fail += data.error;
        break;
      }

      const res = await fetch(data.url, { cache: paid ? "reload" : "default", signal });
      if (!res.ok) throw Error("Audio unavailable");

      let buf = await ctx.decodeAudioData(await res.arrayBuffer());

      // Layer the CC0 metal impacts with the corresponding weapon report.
      if (data.source === "free" && i < 4) {
        const dry = synthesized(i).getChannelData(0),
          layer = buf.getChannelData(0);

        buf = ctx.createBuffer(1, dry.length, ctx.sampleRate);

        const mix = buf.getChannelData(0);

        for (let k = 0; k < mix.length; k++) {
          mix[k] = dry[k] * 0.75 + (layer[k] || 0) * 0.38;
        }
      }

      if (rev !== revision) return;

      bank[i] = i === 8 ? buf : prepare(buf, i);

      info[i] = {
        name: data.source === "free" ? "フリー" : "Stable Audio",
        credit: data.credit,
        error: fail + data.error,
      };

      decoded.set(key, { buffer: bank[i], details: info[i] });
      if (i === 8 && menu) music(true);
      return;
    } catch {
      fail += " 読込失敗";

      if (mode === "free" || signal?.aborted) break;

      mode = "free";
    }
  }

  if (rev !== revision) return;

  bank[i] = synthesized(i);

  info[i] = {
    name: "Web Audio 合成",
    error: fail,
    credit: null,
  };

  if (!fail) decoded.set(key, { buffer: bank[i], details: info[i] });
  if (i === 8 && menu) music(true);
}

export async function selectAudio(mode: string, id = -1) {
  const rev = ++revision;
  selectedMode = id >= 0 ? "auto" : mode;
  // At the title only the menu track is needed. Keep explicit sound generation intact.
  if (id < 0) bank.length = 0;
  await load(id >= 0 ? id : 8, mode, rev);
  if (rev === revision) report();
}

export async function prepareAudio(equipment: Equipment, progress: (part: number) => void) {
  const rev = revision;
  // BoriiikはAWPの音源を加工するので、AWPの音は必ず読み込む
  const ids = [...new Set([...matchSounds(equipment), 1])].filter(id => id !== boriiikSound);
  const thrown = equipment.grenades.filter(type => type !== HOLE_CHARGE);
  const total = ids.length + thrown.length;
  const signal = AbortSignal.timeout(5000);
  let done = 0;
  const jobs = ids.map(async id => {
    if (!bank[id]) await load(id, selectedMode, rev, signal);
    progress(++done / total);
  });
  const wind = async () => {
    for (const type of thrown) {
      const key = keyFor(type, "flight");
      if (!flightBuffers[type]) {
        if (!decoded.has(key)) {
          await new Promise(resolve => setTimeout(resolve, 0));
          decoded.set(key, { buffer: flightBuffer(type) });
        }
        flightBuffers[type] = decoded.get(key)!.buffer;
      }
      progress(++done / total);
    }
  };
  await Promise.allSettled([...jobs, wind()]);
  if (revision === rev) report();
}

report();
