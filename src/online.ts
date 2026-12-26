import {
  actors,
  p,
  input,
  state as s,
  selectSeat,
  names,
  network,
  look,
  predictMovement,
  updateEnemySightings,
  clear,
} from "./game.ts";
import { mapId, mapNames } from "./world.ts";
import { Delta, keys, encode, type Action } from "./wire.ts";
import { snapshot } from "./snapshot.ts";

const el = (id: string) => document.getElementById(id)!;
const axes = ["x", "y", "z"] as const;
const pose = ({ x, y, z, yaw, pitch }: typeof p) => ({ x, y, z, yaw, pitch });
const buttons = ["shot", "zoom", "jump", "reload", "pickup", "drop"] as const;
const time = () => performance.timeOrigin + performance.now();
export class Online {
  ready = false;
  live = false;
  closed = false;
  seq = 0;
  echo = 0;
  eventId = 0;
  yaw = 0;
  pitch = 0;
  ping = 0;
  jitter = 0;
  lastPacket = 0;
  deadline = 0;
  events: Action[] = [];
  history: {
    seq: number;
    yaw: number;
    pitch: number;
    mask: number;
    jump: boolean;
  }[] = [];
  frames: { at: number; poses: ReturnType<typeof pose>[] }[] = [];
  socket?: WebSocket;
  mask = 0;
  jump = false;
  code: string;
  token: string;
  creating: boolean;
  constructor(code: string, token: string, creating: boolean) {
    this.code = code;
    this.token = token;
    this.creating = creating;
    el("roomForm").hidden = true;
    el("roomInfo").hidden = false;
    el("copyRoom").textContent = code;
    el("copyRoom").onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        el("roomMessage").textContent = "コピーしました";
      } catch {
        el("roomMessage").textContent = code;
      }
    };
    this.connect();
  }
  status(message: string) {
    el("roomMessage").textContent = message;
    el("netStatus").hidden = !this.ready;
    el("netStatus").textContent = message;
  }
  connect() {
    this.status(this.deadline ? "再接続中…" : "接続中…");
    const url = new URL("/rooms/" + this.code, location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("token", this.token);
    if (this.creating) url.searchParams.set("create", "1");
    url.searchParams.set("map", mapId);
    const ws = (this.socket = new WebSocket(url));
    ws.binaryType = "arraybuffer";
    const delta = new Delta();
    let timer = 0,
      next = performance.now();
    this.lastPacket = performance.now();
    const send = () => {
      if (ws !== this.socket || this.closed) return;
      const now = performance.now();
      if (now - this.lastPacket > 4500) {
        ws.close();
        return;
      }
      if (ws.readyState === 1 && !ws.bufferedAmount && now >= next) {
        const period = this.ready ? 1000 / 60 : 500;
        next += period;
        if (next <= now) next = now + period;
        const mask = this.live ? this.mask : 0;
        ws.send(
          encode({
            seq: ++this.seq,
            time: time(),
            echo: this.echo,
            mask: mask | (this.ready ? 1024 : 0),
            yaw: this.yaw,
            pitch: this.pitch,
            events: this.events.slice(0, 32),
          }),
        );
      }
      timer = window.setTimeout(send, Math.max(1, next - performance.now()));
    };
    ws.onopen = send;
    ws.onmessage = ({ data }) => {
      if (ws !== this.socket) return;
      this.lastPacket = performance.now();
      if (typeof data === "string") {
        const info = JSON.parse(data);
        if (info.waiting) {
          this.live = false;
          this.mask = 0;
          this.status(
            info.waiting === "peer"
              ? "対戦相手の入室・再接続待ち"
              : "双方の出撃準備待ち",
          );
          return;
        }
        this.creating = false;
        if (info.map !== mapId) {
          const page = new URL(location.href);
          page.searchParams.set("arena", info.map);
          page.searchParams.set("room", this.code);
          location.replace(page);
          return;
        }
        this.deadline = 0;
        this.eventId = Math.max(this.eventId, info.ack);
        this.events = this.events.filter((e) => e.id > info.ack);
        network.active = true;
        const { sens, mult } = input;
        selectSeat(info.id);
        Object.assign(input, { sens, mult });
        this.mask = 0;
        names[0] = "P1";
        names[5] = "P2";
        s.count = 10;
        s.bomb = true;
        p.team = info.id ? 2 : 1;
        el("seat").textContent =
          mapNames[mapId] +
          "　 /　" +
          (info.id ? "P2・CT 防衛" : "P1・T 攻撃") +
          "　 /　コードをクリックでコピー";
        (el("ready") as HTMLButtonElement).disabled = false;
        this.status("対戦相手にコードを伝え、出撃準備を完了してください");
        return;
      }
      const packet = delta.unpack(data);
      if (!packet) return;
      this.echo = packet.now;
      const sample = time() - packet.time;
      if (sample >= 0 && sample < 2000) {
        if (!this.ping) this.ping = sample;
        this.jitter = 0.9 * this.jitter + 0.1 * Math.abs(sample - this.ping);
        this.ping = 0.85 * this.ping + 0.15 * sample;
      }
      this.status(Math.round(this.ping) + " ms");
      this.events = this.events.filter((e) => e.id > packet.ack);
      const old = pose(p),
        round = s.round,
        cash = p.cash;
      snapshot(p.id, [], packet.values);
      if (!this.live || s.round !== round) {
        this.frames = [];
        this.history = [];
      }
      this.frames.push({ at: packet.now, poses: actors.map(pose) });
      if (this.frames.length > 16) this.frames.shift();
      this.history = this.history.filter((h) => h.seq > packet.input);
      const saved = input.keys;
      const taps = input.taps;
      const jump = input.jump;
      input.taps = new Set();
      for (const h of this.history) {
        input.keys = new Set(keys.filter((_, i) => h.mask & (1 << i)));
        input.jump = h.jump;
        p.yaw += h.yaw;
        p.pitch = Math.max(-1.53, Math.min(1.53, p.pitch + h.pitch));
        if (h.mask !== -1) predictMovement();
      }
      input.keys = saved;
      input.taps = taps;
      input.jump = jump;
      if (
        this.live &&
        s.round === round &&
        p.hp &&
        Math.hypot(old.x - p.x, old.y - p.y, old.z - p.z) < 1
      )
        for (const key of axes) p[key] = old[key] + 0.28 * (p[key] - old[key]);
      this.live = true;
      if (cash !== p.cash) this.onPurchase();
    };
    ws.onclose = (e) => {
      clearTimeout(timer);
      this.live = false;
      if (e.code === 4004) {
        this.closed = true;
        this.status("試合終了");
        return;
      }
      if (!this.deadline) this.deadline = Date.now() + 30000;
      if ([4001, 4002, 4003].includes(e.code) || Date.now() >= this.deadline) {
        this.closed = true;
        this.status(
          "接続終了・満室または無効なコードです。タイトルに戻ってください",
        );
        (el("ready") as HTMLButtonElement).disabled = true;
        if (this.ready) document.exitPointerLock();
        return;
      }
      this.status("再接続中…");
      window.setTimeout(() => this.connect(), 700);
    };
  }
  onPurchase = () => {};
  queue(kind: number, at = time()) {
    if (!this.live || this.events.length >= 32) return;
    this.events.push({
      id: ++this.eventId,
      kind,
      time: at,
      yaw: this.yaw,
      pitch: this.pitch,
    });
  }
  sample(stamp?: number) {
    if (!this.live) {
      clear();
      this.mask = 0;
      return;
    }
    const before = pose(p);
    look();
    const yaw = p.yaw - before.yaw,
      pitch = p.pitch - before.pitch;
    this.yaw += yaw;
    this.pitch += pitch;
    const at = stamp === undefined ? time() : performance.timeOrigin + stamp;
    if (input.slot) this.queue(10 + input.slot, at);
    input.slot = 0;
    buttons.forEach((key, i) => {
      if (key === "jump" && input[key]) this.jump = true;
      if (input[key]) this.queue(i + 1, at);
      input[key] = false;
    });
    this.mask =
      keys.reduce(
        (m, key, i) =>
          input.keys.has(key) || input.taps.has(key) ? m | (1 << i) : m,
        0,
      ) | (input.held ? 512 : 0);
    const last = this.history.at(-1);
    if (last && last.seq === this.seq + 1 && last.mask === -1) {
      last.yaw += yaw;
      last.pitch += pitch;
    } else if (yaw || pitch)
      this.history.push({
        seq: this.seq + 1,
        yaw,
        pitch,
        mask: -1,
        jump: false,
      });
  }
  predict() {
    if (!this.live) return;
    const jump = this.jump;
    this.jump = false;
    input.jump = jump;
    predictMovement();
    input.jump = false;
    this.history.push({
      seq: this.seq + 1,
      yaw: 0,
      pitch: 0,
      mask: this.mask,
      jump,
    });
    if (this.history.length > 128) this.history.shift();
  }
  display() {
    if (!this.live) return;
    const at =
      this.echo +
      performance.now() -
      this.lastPacket -
      Math.min(80, 50 + this.ping * 0.15 + this.jitter * 1.5);
    const frames = this.frames;
    while (frames.length > 2 && frames[1].at <= at) frames.shift();
    const [a, b] = frames;
    if (a && b) {
      const t = Math.min(
        1,
        Math.max(0, (at - a.at) / Math.max(1, b.at - a.at)),
      );
      for (const actor of actors)
        if (actor !== p) {
          const u = a.poses[actor.id],
            v = b.poses[actor.id];
          for (const key of [...axes, "pitch"] as const)
            actor[key] = u[key] + (v[key] - u[key]) * t;
          const angle = v.yaw - u.yaw;
          actor.yaw = u.yaw + Math.atan2(Math.sin(angle), Math.cos(angle)) * t;
        }
    }
    updateEnemySightings();
  }
}
