import type { Recording } from "./replay.ts";
import type { Channel, ChatMessage } from "./chat.ts";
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
  mapPings, type MapPing,
  clear,
} from "./game.ts";
import { mapId, mapNames } from "./world.ts";
import { nades } from "./grenade.ts";
import { Delta, keys, encode, tickMs, type Action } from "./wire.ts";
import { snapshot } from "./snapshot.ts";
import { showLoadChoices } from "./rankUI.ts";
import { MapBanUI } from "./mapBanUI.ts";
import type { BanResult, BanChoice } from "./mapBan.ts";
import { ensureDuels, parkDuel, startDuel } from "./duelPreload.ts";

const el = (id: string) => document.getElementById(id)!;
const axes = ["x", "y", "z"] as const;
const pose = ({ x, y, z, yaw, pitch }: typeof p) => ({ x, y, z, yaw, pitch });
const buttons = ["shot", "zoom", "jump", "reload", "pickup", "drop", "toggleLight"] as const;
const time = () => performance.timeOrigin + performance.now();
export class Online {
  recording?: Recording;
  onReplay = () => {};
  ready = false;
  live = false;
  closed = false;
  seq = 0;
  echo = 0;
  eventId = 0;
  yaw = 0;
  pitch = 0;
  ping = 0;
  private pingStamp = 0;
  jitter = 0;
  lastPacket = 0;
  deadline = 0;
  events: Action[] = [];
  pendingYaw = 0;
  pendingPitch = 0;
  history: {
    seq: number;
    yaw: number;
    pitch: number;
    mask: number;
    jump: boolean;
  }[] = [];
  receiveMs = 0;
  tickInterval = 0;
  correction = 0;
  private clockOffset = 0;
  private renderTime = 0;
  private predictionTime = 0;
  private corrections: { at: number; x: number; y: number; z: number }[] = [];
  frames: {
    at: number;
    poses: ReturnType<typeof pose>[];
    nades: Map<number, { x: number; y: number; z: number }>;
  }[] = [];
  socket?: WebSocket;
  private delta = new Delta();
  private stopSending = () => {};
  mask = 0;
  jump = false;
  code: string;
  token: string;
  creating: boolean;
  private botAverage: number;
  oneTap: boolean;
  onDuel = (_active: boolean) => {};
  onNextBan = () => {};
  onLobby = () => {};
  toxic: boolean;
  private lobbyClient?: Online;
  private draft?: MapBanUI;
  load = "";
  deploy() {
    if (!this.load || this.ready) return;
    this.ready = true;
    el("rankLoads").hidden = true;
    if (!this.oneTap && this.socket?.readyState === 1) this.sendLoad(this.socket);
  }
  private sendLoad(ws: WebSocket) {
    ws.send(JSON.stringify({ type: "selectLoad", load: this.load }));
  }
  constructor(code: string, token: string, creating: boolean, toxic = false, botAverage = 3, oneTap = false, lobbyClient?: Online) {
    this.lobbyClient = lobbyClient;
    this.oneTap = oneTap;
    this.botAverage = botAverage;
    this.toxic = toxic;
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
    if (lobbyClient) this.load = "oneTap";
    this.connect(lobbyClient);
  }
  private showDraft(draft: { paired: boolean; mine?: BanChoice } & (BanResult | { map?: undefined }), ack: number, from?: Online) {
    if (from) {
      this.connect(from);
      parkDuel();
      this.onDuel(false);
    }
    const ws = this.socket!;
    if (this.oneTap && this.ready) {
      this.ready = this.live = false;
      this.load = "";
      this.jump = false;
      this.events = [];
      this.eventId = ack;
      this.mask = 0;
      this.onNextBan();
    }
    this.deadline = 0;
    el("seat").textContent = "両チームが入室するとマップBANを開始します";
    if (!draft.paired) {
      if (this.oneTap) ensureDuels(true);
      return;
    }
    const ui = this.draft ??= new MapBanUI(
      map => ws.send(JSON.stringify({ type: "ban", map })),
      () => this.oneTap ? ws.send(JSON.stringify({ type: "returnLobby" })) : el("leaveRoom").click(),
      true, this.oneTap);
    if (draft.map) {
      ui.reveal(draft, () => {
        ws.send(JSON.stringify({ type: "confirmMap" }));
        if (this.oneTap) {
          ui.dialog.close();
          this.draft = undefined;
          this.onDuel(true);
          startDuel(draft.map, this);
        }
      });
    } else if (draft.mine) ui.wait(draft.mine);
  }
  status(message: string) {
    el("roomMessage").textContent = message;
    el("netStatus").hidden = !this.ready;
    el("netStatus").textContent = message;
  }
  connect(from?: Online) {
    this.status(this.deadline ? "再接続中…" : "接続中…");
    const url = new URL("/rooms/" + this.code, location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("token", this.token);
    if (this.creating) {
      url.searchParams.set("create", "1");
      if (this.oneTap) url.searchParams.set("mode", "oneTap");
      else url.searchParams.set("botAverage", String(this.botAverage));
    }
    if (this.toxic) url.searchParams.set("toxic", "1");
    // Keep one socket and its packet history across the lobby and map windows.
    if (from) {
      from.stopSending();
      this.socket = from.socket;
      from.socket = undefined;
      this.seq = from.seq;
      this.echo = from.echo;
      this.eventId = from.eventId;
      this.delta = from.delta;
    } else {
      this.socket = new WebSocket(url);
      this.delta = new Delta();
    }
    const ws = this.socket!;
    ws.binaryType = "arraybuffer";
    const delta = this.delta;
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
        const period = this.ready ? tickMs : 500;
        next += period;
        if (next <= now) next = now + period;
        const mask = this.live ? this.mask : 0;
        this.seq++;
        if (this.live) this.predict(next - period);
        ws.send(
          encode({
            seq: this.seq,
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
    this.stopSending = () => clearTimeout(timer);
    if (from) send();
    ws.onopen = () => {
      ws.send("replay-v1");
      send();
    };
    let transfer: Recording | undefined, remaining = 0;
    ws.onmessage = ({ data }) => {
      if (ws !== this.socket) return;
      const received = performance.now();
      this.receiveMs = received - this.lastPacket;
      this.lastPacket = received;
      if (typeof data !== "string" && remaining && transfer) {
        transfer.parts.push(new Uint8Array(data));
        if (!--remaining) {
          const bytes = transfer.parts.reduce((n, part) => n + part.length, 0);
          if (bytes < transfer.tape.bytes) ws.send("replay-next");
          else {
            this.recording = transfer;
            this.onReplay();
          }
        }
        return;
      }
      if (typeof data === "string") {
        const info = JSON.parse(data);
        if ("replayBatch" in info) {
          if (info.tape) transfer = { tape: info.tape, parts: [] };
          remaining = info.replayBatch;
          if (!remaining) {
            this.recording = transfer;
            this.onReplay();
          }
          return;
        }
        if (info.chat) {
          this.onChat(info.chat);
          return;
        }
        if (info.waiting) {
          if (!this.ready && info.waiting !== "peer") return;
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
        this.oneTap = !!info.oneTap;
        el("onlineTitle").textContent = this.oneTap ? "ワンタップ　/　1 VS 1" : "爆破　/　5 VS 5";
        el("roomBotSummary").textContent = this.oneTap ? "AK ＋ ピストル　/　先に倒した方が勝利" :
          "両チームのボット平均　Lv." + info.botAverage;
        if (info.draft) {
          if (this.lobbyClient) {
            this.lobbyClient.showDraft(info.draft, info.ack, this);
            return;
          }
          this.showDraft(info.draft, info.ack);
          return;
        }
        this.draft?.dialog.close();
        this.draft = undefined;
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
        s.oneTap = this.oneTap;
        s.count = this.oneTap ? 8 : 10;
        s.bomb = !this.oneTap;
        p.team = info.id ? 2 : 1;
        el("seat").textContent =
          mapNames[mapId] +
          "　 /　" +
          (this.oneTap ? names[info.id] : info.id ? "P2・CT 防衛" : "P1・T 攻撃") +
          "　 /　コードをクリックでコピー";
        if (info.load || this.ready) {
          if (info.load) this.load = info.load;
          else this.sendLoad(ws);
          (el("ready") as HTMLButtonElement).disabled = false;
          this.status(this.oneTap ? "両者の出撃準備が完了すると開始します" : "選択済みロード　" + this.load);
        } else {
          this.status("ロードを選択して出撃準備を完了してください");
          if (!this.load) showLoadChoices(id => { this.load = id; }, info.bots);
        }
        return;
      }
      const packet = delta.unpack(data);
      if (!packet) return;
      this.echo = packet.now;
      const sample = time() - packet.time;
      if (packet.time > this.pingStamp && sample >= 0 && sample < 2000) {
        this.pingStamp = packet.time;
        if (!this.ping) this.ping = sample;
        this.jitter = 0.9 * this.jitter + 0.1 * Math.abs(sample - this.ping);
        this.ping = 0.85 * this.ping + 0.15 * sample;
      }
      this.tickInterval = packet.interval;
      // Estimate server time continuously. Packet jitter must not reset
      // the playhead, even when several snapshots arrive together.
      const offset = packet.now + this.ping / 2 - received;
      this.clockOffset = this.live
        ? this.clockOffset +
          Math.max(-0.5, Math.min(0.5, (offset - this.clockOffset) * 0.04))
        : offset;
      this.events = this.events.filter((e) => e.id > packet.ack);
      const old = pose(p),
        round = s.round,
        cash = p.cash,
        gear = [p.primaryGun, p.sideGun, p.armor, p.nade].join();
      snapshot(p.id, [], packet.values);
      const reset = !this.live || s.round !== round;
      if (reset || s.end || s.matchWinner) mapPings.length = 0;
      if (reset) {
        this.frames = [];
        this.history = [];
        this.corrections = [];
        this.renderTime = 0;
        this.predictionTime = received;
        this.pendingYaw = this.pendingPitch = 0;
      }
      this.frames.push({
        at: packet.now,
        poses: actors.map(pose),
        nades: new Map(nades.map(({ id, x, y, z }) => [id, { x, y, z }])),
      });
      if (this.frames.length > 24) this.frames.shift();
      this.history = this.history.filter((h) => h.seq > packet.input);
      for (const h of this.history) {
        this.rotate(h.yaw, h.pitch);
        this.advance(h.mask, h.jump);
      }
      this.rotate(this.pendingYaw, this.pendingPitch);
      // Compare the same simulation instant, excluding the visual offset.
      this.correction = reset
        ? 0
        : Math.hypot(old.x - p.x, old.y - p.y, old.z - p.z);
      if (!p.hp || this.correction >= 1) this.corrections = [];
      else if (this.correction > 0.00001)
        this.corrections.push({
          at: received,
          x: old.x - p.x,
          y: old.y - p.y,
          z: old.z - p.z,
        });
      this.live = true;
      this.status(
        `ping ${this.ping.toFixed(1)} ms  jitter ${this.jitter.toFixed(1)} ms\n` +
          `受信 ${this.receiveMs.toFixed(1)} ms  tick ${this.tickInterval.toFixed(1)} ms\n` +
          `補正 ${(1000 * this.correction).toFixed(2)} mm`,
      );
      if (cash !== p.cash || gear !== [p.primaryGun, p.sideGun, p.armor, p.nade].join()) this.onPurchase();
    };
    ws.onclose = (e) => {
      clearTimeout(timer);
      this.draft?.dialog.close();
      this.draft = undefined;
      this.live = false;
      if (e.code === 4005) {
        this.closed = true;
        this.onLobby();
        return;
      }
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
  onChat: (message: ChatMessage) => void = () => {};
  sendPing({ kind, x, y, z }: MapPing) {
    if (this.live && this.socket?.readyState === 1)
      this.socket.send(JSON.stringify({ type: "pin", kind, x, y, z, round: s.round }));
  }
  vote(draw: boolean) {
    if (this.live && this.socket?.readyState === 1)
      this.socket.send(JSON.stringify({ type: "vote", round: s.round, draw }));
  }
  sendChat(text: string, channel: Channel) {
    if (this.live && this.socket?.readyState === 1 && text.trim())
      this.socket.send(JSON.stringify({ type: "chat", text, channel }));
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
    if (!this.live || s.voteMs || s.intro || (s.oneTap && s.winner)) {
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
    this.pendingYaw += yaw;
    this.pendingPitch += pitch;
  }
  private rotate(yaw: number, pitch: number) {
    p.yaw += yaw;
    p.pitch = Math.max(-1.53, Math.min(1.53, p.pitch + pitch));
  }
  private advance(mask: number, jump: boolean) {
    const held = input.keys,
      taps = input.taps,
      pressed = input.jump;
    input.keys = new Set(keys.filter((_, i) => mask & (1 << i)));
    input.taps = new Set();
    input.jump = jump;
    try {
      predictMovement();
    } finally {
      input.keys = held;
      input.taps = taps;
      input.jump = pressed;
    }
  }
  private predict(at: number) {
    // One history record per transmitted command, independent of rAF.
    this.predictionTime = at;
    this.history.push({
      seq: this.seq,
      yaw: this.pendingYaw,
      pitch: this.pendingPitch,
      mask: this.mask,
      jump: this.jump,
    });
    this.pendingYaw = this.pendingPitch = 0;
    this.advance(this.mask, this.jump);
    input.taps.clear();
    this.jump = false;
    if (this.history.length > 300) this.history.shift();
  }
  renderSeconds() {
    return this.live
      ? Math.max(0, Math.min(tickMs, performance.now() - this.predictionTime)) /
          1000
      : 0;
  }
  display() {
    if (!this.live) return;
    const now = performance.now();
    this.corrections = this.corrections.filter((c) => now - c.at < 100);
    for (const key of axes) {
      network.cameraOffset[key] = 0;
      for (const c of this.corrections)
        network.cameraOffset[key] += c[key] * (1 - (now - c.at) / 100);
    }
    const delay = Math.min(80, 50 + this.ping * 0.15 + this.jitter * 1.5);
    this.renderTime = Math.max(this.renderTime, now + this.clockOffset - delay);
    const frames = this.frames;
    while (frames.length > 2 && frames[1].at <= this.renderTime) frames.shift();
    const [a, b] = frames;
    if (a && b) {
      const t = Math.max(
        0,
        Math.min(1, (this.renderTime - a.at) / Math.max(1, b.at - a.at)),
      );
      const ahead = Math.min(100, Math.max(0, this.renderTime - b.at)) / 1000;
      for (const actor of actors)
        if (actor !== p) {
          const u = a.poses[actor.id],
            v = b.poses[actor.id];
          for (const key of axes) actor[key] = u[key] + (v[key] - u[key]) * t;
          if (actor.hp && ahead > 0) {
            actor.x += actor.vx * ahead;
            actor.y += actor.vy * ahead;
            actor.z += actor.vz * ahead;
          }
          actor.pitch = u.pitch + (v.pitch - u.pitch) * t;
          const angle = v.yaw - u.yaw;
          actor.yaw = u.yaw + Math.atan2(Math.sin(angle), Math.cos(angle)) * t;
        }
      // 投げものも人と同じように、届いた位置の間を補間して動かす
      for (const n of nades) {
        const u = a.nades.get(n.id), v = b.nades.get(n.id);
        if (u && v) for (const key of axes) n[key] = u[key] + (v[key] - u[key]) * t;
      }
    }
    updateEnemySightings();
  }
}
