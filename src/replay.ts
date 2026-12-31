import * as g from "./game.ts";
import type { Crosshair } from "./crosshair.ts";
import { nades, zones, blasts, FRAG, REMOTE } from "./grenade.ts";
import { mapId, brokenList, restoreWalls, doorPos, setDoors } from "./world.ts";

export const hz = 128,
  speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const block = 512,
  page = 65536;
export type Mode = "爆破" | "ランク" | "オンライン" | "デスマッチ";
export type ReplayEvent = {
  tick: number;
  kind: "kill" | "buy" | "plant" | "defuse";
  actor: number;
  item?: string;
  victim?: number;
};
export type Tape = {
  crosshair?: Crosshair;
  bloomFrom?: number;
  // Older recordings (and the prefix of resumed V1 matches) have no sound section.
  audioFrom?: number;
  version: number;
  map: typeof mapId;
  mode: Mode;
  names: string[];
  start: number;
  frames: number;
  rounds: { frame: number; round: number }[];
  events: ReplayEvent[];
  keys: number[];
  scores: { kills: number; deaths: number; adr: number; team: number }[];
  load: string;
  t: number;
  ct: number;
  bytes: number;
  error?: string;
};
export type Recording = { tape: Tape; parts: Uint8Array[] };
export type SoundCue = { frame: number; id: number; actor: number; x: number; y: number; z: number };

// V1 layout is independent of the network packet and object property order.
// Integer fields are exact. Positions use mm and angles use 1/10000 radians.
const match =
  "tick time round buyTicks t ct carrier bx bz bombY planted site end winner matchWinner doors".split(
    " ",
  );
const actor =
  "team x y z vx vy vz yaw pitch eye hp armor dead gun switchTicks knifeEquipped nade nadeEquipped chargeTicks blind knifeSwing reload step use flash finisher finisherTarget heldBy bombEquipped kitEquipped hasKit lightOn".split(
    " ",
  );
const ray = "x y z dx dy dz".split(" ");
const lists: [any[], string[]][] = [
  [g.droppedWeapons, "id gun nade x y z ammo reserve".split(" ")],
  [nades, "id type owner team x y z vx vy vz age dud stuck fuse".split(" ")],
  [zones, "type owner x y z age life r clearedUntil".split(" ")],
];
const pools: [any[], string[]][] = [
  [g.tracers, "serial tick team shooter gun x y z endX endY endZ".split(" ")],
  [g.impacts, "serial tick x y z nx ny nz kind chip wallHeight".split(" ")],
  [g.bloodHits, "serial tick target x y z dx dy dz head".split(" ")],
  [blasts, "serial tick type x y z".split(" ")],
];
const flags = new Set(
  "planted knifeEquipped nadeEquipped bombEquipped kitEquipped hasKit lightOn head dud stuck".split(" "),
);
const scale: Record<string, number> = { yaw: 10000, pitch: 10000 };
for (const k of "x y z bx bz bombY vx vy vz eye step dx dy dz nx ny nz endX endY endZ wallHeight r".split(
  " ",
))
  scale[k] = 1000;

export class Recorder {
  parts: Uint8Array[] = [];
  tape: Tape;
  private prev: number[] = [];
  private cursor = 0;
  private last = 0;
  private holes = 0;
  private data = new Uint8Array(page);
  private sounds: number[] = [];
  private pos = 0;
  constructor(mode: Mode) {
    this.tape = {
      audioFrom: 0,
      bloomFrom: 0,
      version: 1,
      map: mapId,
      mode,
      names: [],
      start: 0,
      frames: 0,
      events: [],
      keys: [],
      rounds: [],
      scores: [],
      load: "",
      t: 0,
      ct: 0,
      bytes: 0,
    };
    g.replayHooks.sound = (id, x, y, z, _self, _ally, actor = -1) => {
      if (this.tape.error) return;
      // Low four bits encode the actor (0 = world), sound -1 stops a reload.
      this.sounds.push((id + 1) * 16 + actor + 1, Math.round(x * 100), Math.round(y * 100), Math.round(z * 100));
    };
    g.replayHooks.event = (kind, actor, item, victim) => {
      if (!this.tape.error) this.tape.events.push({ tick: g.state.tick, kind, actor, item, victim });
    };
  }
  private write(n: number) {
    do {
      if (this.pos === page) {
        this.parts.push(this.data);
        this.data = new Uint8Array(page);
        this.pos = 0;
      }
      this.data[this.pos++] = (n & 127) | (n >>> 7 ? 128 : 0);
      n >>>= 7;
    } while (n);
  }
  private put(n: number) {
    const i = this.cursor++,
      d = n - (this.prev[i] || 0);
    if (!d) return;
    this.prev[i] = n;
    this.write(i - this.last);
    this.last = i;
    this.write((d << 1) ^ (d >> 31));
  }
  private fields(row: any, keys: string[]) {
    for (const k of keys) this.put(Math.round((row[k] || 0) * (scale[k] || 1)));
  }
  capture() {
    const t = this.tape,
      s = g.state;
    if (t.error) return;
    if (this.parts.length >= 768) {
      t.error = "1試合の記録上限（48 MiB）を超えました";
      this.parts = [];
      return;
    }
    if (!t.frames) {
      t.start = s.tick;
      t.names = g.names.slice(0, s.count);
    }
    const round = t.rounds.at(-1)?.round !== s.round;
    if (round) t.rounds.push({ frame: t.frames, round: s.round });
    if (t.frames++ % block === 0) {
      t.keys.push(this.parts.length * page + this.pos);
      this.prev.length = 0;
      this.holes = 0;
    }
    this.cursor = 0;
    this.last = -1;
    this.fields(s, match);
    if (mapId === "school") for (const v of doorPos) this.put(Math.round(v * 10000));
    for (let i = 0; i < s.count; i++) {
      const a = g.actors[i];
      this.fields(a, actor);
      this.fields(a.chargeRay, ray);
      this.put(g.actorZoom(a));
      this.put(a.ammo[a.gun] || 0);
      this.put(a.reserve[a.gun] || 0);
    }
    // An effect slot is immutable until its serial changes.
    for (const [pool, keys] of pools)
      for (const row of pool) {
        if ((this.prev[this.cursor] || 0) === row.serial) this.cursor += keys.length;
        else this.fields(row, keys);
      }
    // Broken voxels only append within a round.
    this.put(brokenList.length);
    if (round || this.holes > brokenList.length) this.holes = 0;
    this.cursor += this.holes;
    while (this.holes < brokenList.length) this.put(brokenList[this.holes++]);
    for (const [list, keys] of lists) {
      this.put(list.length);
      for (const row of list) this.fields(row, keys);
    }
    // Append firing spread after the V1 fields so existing keyframes remain readable.
    for (let i = 0; i < s.count; i++) this.put(Math.round(g.actors[i].bloom * 100000));
    this.write(0);
    this.write(this.sounds.length / 4);
    for (const n of this.sounds) this.write((n << 1) ^ (n >> 31));
    this.sounds.length = 0;
  }
  // Full pages never change. Persist only new pages plus the unfinished tail
  // alongside the ranked checkpoint, without copying the entire match.
  checkpoint() {
    return {
      tape: structuredClone(this.tape),
      prev: this.prev.slice(),
      holes: this.holes,
      pages: this.parts.length,
      tail: this.data.slice(0, this.pos),
    };
  }
  resume(saved: ReturnType<Recorder["checkpoint"]>, parts: Uint8Array[]) {
    const t = saved.tape;
    if (
      t.version !== 1 ||
      t.map !== mapId ||
      t.mode !== "ランク" ||
      t.error ||
      t.start + t.frames - 1 !== g.state.tick ||
      parts.length !== saved.pages ||
      parts.some((part) => part?.length !== page)
    )
      return false;
    this.tape = t;
    t.audioFrom ??= t.frames;
    t.bloomFrom ??= t.frames;
    this.sounds.length = 0;
    this.parts = parts;
    this.prev = saved.prev;
    this.holes = saved.holes;
    this.data.set(saved.tail);
    this.pos = saved.tail.length;
    return true;
  }
  finish(): Recording {
    g.replayHooks.sound = undefined;
    g.replayHooks.event = undefined;
    const t = this.tape;
    t.scores = g.actors
      .slice(0, g.state.count)
      .map((a) => ({ kills: a.kills, deaths: a.deaths, adr: Math.round(g.adr(a)), team: a.team }));
    t.t = g.state.t;
    t.ct = g.state.ct;
    t.load = t.mode === "ランク" ? g.p.loadId || "" : "";
    t.bytes = this.parts.length * page + this.pos;
    if (!t.error) this.parts.push(this.data.slice(0, this.pos));
    return { tape: t, parts: this.parts };
  }
}

export class Reader {
  tape: Tape;
  private data: Uint8Array;
  private pos = 0;
  private values: number[] = [];
  private cursor = 0;
  private offsets: number[] = [];
  private zoom: number[] = [];
  frame = -1;
  readonly sounds: SoundCue[] = [];
  constructor(t: Tape, data: Uint8Array) {
    if (t.version !== 1) throw Error("未対応のリプレイ形式 v" + t.version);
    if (t.map !== mapId) throw Error("記録されたマップを読み込めません");
    if (!t.frames || data.length !== t.bytes || ![8, 10].includes(t.names.length))
      throw Error("記録が不完全です");
    this.tape = t;
    this.data = data;
    g.state.count = t.names.length;
    g.state.bomb = t.mode !== "デスマッチ";
  }
  private read() {
    let n = 0;
    for (let shift = 0; shift <= 28 && this.pos < this.data.length; shift += 7) {
      const b = this.data[this.pos++];
      n |= (b & 127) << shift;
      if (b < 128) return n;
    }
    throw Error("記録が破損しています");
  }
  private signed() {
    const n = this.read();
    return (n >>> 1) ^ -(n & 1);
  }
  private delta(sign: number, collect = false) {
    let i = -1;
    for (let gap = this.read(); gap; gap = this.read()) {
      i += gap;
      if (i < 0 || i > 2000000) throw Error("不正な記録です");
      this.values[i] = (this.values[i] || 0) + sign * this.signed();
    }
    if (sign < 0 || this.frame < (this.tape.audioFrom ?? Infinity)) return;
    const count = this.read();
    if (count < 0 || count > 4096) throw Error("音の記録が不正です");
    for (let j = 0; j < count; j++) {
      const code = this.signed(), x = this.signed() / 100, y = this.signed() / 100, z = this.signed() / 100;
      if (collect) this.sounds.push({ frame: this.frame, id: (code >> 4) - 1, actor: (code & 15) - 1, x, y, z });
    }
  }
  private get() {
    return this.values[this.cursor++] || 0;
  }
  private fields(row: any, keys: string[]) {
    for (const k of keys) row[k] = flags.has(k) ? !!this.get() : this.get() / (scale[k] || 1);
  }
  seek(frame: number, seat: number, forwardAudio = false) {
    this.sounds.length = 0;
    frame = Math.min(this.tape.frames - 1, Math.max(0, Math.trunc(frame)));
    const key = Math.floor(frame / block);
    // A continuous step can straddle two keys. Never collect events during a seek or a stall.
    const collect = forwardAudio && frame > this.frame && frame - this.frame <= hz / 4;
    const previous = this.frame;
    const legacy = collect && previous >= 0 && previous + 1 < (this.tape.audioFrom ?? Infinity);
    const before = legacy ? g.actors.slice(0, g.state.count).map(({ step, use, reload }) => ({ step, use, reload })) : [];
    if (collect && this.frame >= 0 && this.frame < key * block) {
      while (this.frame < key * block - 1) {
        this.frame++;
        this.delta(1, true);
      }
    }
    if (key !== Math.floor(this.frame / block)) {
      this.frame = key * block - 1;
      this.pos = this.tape.keys[key];
      this.values.length = 0;
    }
    while (this.frame < frame) {
      this.offsets[++this.frame % block] = this.pos;
      this.delta(1, collect);
    }
    while (this.frame > frame) {
      const at = this.offsets[this.frame-- % block];
      this.pos = at;
      this.delta(-1);
      this.pos = at;
    }
    this.cursor = 0;
    const s = g.state,
      round = s.round;
    this.fields(s, match);
    if (s.tick !== this.tape.start + frame) throw Error("tick が記録と一致しません");
    if (mapId === "school")
      setDoors(
        s.doors,
        doorPos.map(() => this.get() / 10000),
      );
    for (let i = 0; i < s.count; i++) {
      const a = g.actors[i];
      this.fields(a, actor);
      this.fields(a.chargeRay, ray);
      this.zoom[i] = this.get();
      a.ammo[a.gun] = this.get();
      a.reserve[a.gun] = this.get();
    }
    for (const [pool, keys] of pools)
      for (const row of pool) {
        if (row.serial === (this.values[this.cursor] || 0)) this.cursor += keys.length;
        else this.fields(row, keys);
      }
    const count = this.get();
    if (count < 0 || count > 2000000) throw Error("壁の記録が不正です");
    if (round !== s.round || count !== brokenList.length)
      restoreWalls({ holes: Array.from({ length: count }, () => this.get()), damage: [] });
    else this.cursor += count;
    for (const [list, keys] of lists) {
      const n = this.get();
      if (n < 0 || n > 10000) throw Error("オブジェクトの記録が不正です");
      list.length = n;
      for (let i = 0; i < n; i++) this.fields((list[i] ??= {}), keys);
    }
    for (let i = 0; i < s.count; i++)
      g.actors[i].bloom = frame >= (this.tape.bloomFrom ?? Infinity) ? this.get() / 100000 : 0;
    g.replayHooks.viewer = g.actors[seat];
    s.zoom = this.zoom[seat];
    if (legacy) {
      // Old tapes only have visual effects and actor state. One shotgun volley has many tracers.
      const shots = new Set<number>();
      const inRange = (tick: number) => tick > this.tape.start + previous &&
        tick <= s.tick && tick - this.tape.start < (this.tape.audioFrom ?? Infinity);
      for (const { serial, tick, shooter, gun, x, y, z } of g.tracers) {
        if (!serial || !inRange(tick) || shots.has(shooter)) continue;
        shots.add(shooter);
        this.sounds.push({ frame: tick - this.tape.start, actor: shooter, id: gun < 0 ? 18 + FRAG : g.gunSound(gun), x, y, z });
      }
      for (const { serial, tick, type, x, y, z } of blasts) {
        if (serial && inRange(tick))
          this.sounds.push({ frame: tick - this.tape.start, actor: -1, id: 18 + (type === REMOTE ? FRAG : type), x, y, z });
      }
      if (frame < (this.tape.audioFrom ?? Infinity)) before.forEach((old, actor) => {
        const a = g.actors[actor];
        if (!a.hp || s.buyTicks) return;
        const cue = (id: number) => this.sounds.push({ frame, actor, id, x: a.x, y: a.y + (id === 4 ? 0.08 : a.eye), z: a.z });
        if (!old.use && a.use) cue(s.planted ? 16 : 17);
        if (!old.reload && a.reload) cue(6);
        if (old.step > a.step && a.step < 0.5 && Math.hypot(a.vx, a.vz) > 0.5) cue(4);
      });
    }
  }
}

export class Playhead {
  position = 0;
  rate = 1;
  direction = 1;
  playing = true;
  end: number;
  constructor(frames: number) {
    this.end = frames - 1;
  }
  get frame() {
    return Math.floor(this.position + 1e-7);
  }
  move(to: number) {
    this.position = Math.max(0, Math.min(this.end, to));
  }
  step(delta: number) {
    this.playing = false;
    this.move(this.frame + delta);
  }
  skip(direction: number) {
    this.move(this.frame + direction * 5 * hz);
  }
  advance(ms: number) {
    if (!this.playing) return;
    this.move(this.position + ((ms * hz) / 1000) * this.rate * this.direction);
    if (this.frame === (this.direction > 0 ? this.end : 0)) this.playing = false;
  }
}
