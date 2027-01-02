import { createRoomChat } from "./chat.mjs";
import { roomAverage } from "./botLevels.mjs";
import { Delta, decode, tickMs } from "../src/wire.ts";
import { chooseBotLoad, findLoad } from "../src/loads.ts";
import { drawMap, banChoices } from "../src/mapBan.ts";
export class Room {
  seats = [];
  constructor(create, random = Math.random, botAverage = 3, oneTap = false) {
    this.oneTap = oneTap;
    this.botAverage = roomAverage(botAverage);
    this.random = random;
    this.create = create;
  }
  join(ws, token, toxic = false) {
    let seat = this.seats.find((s) => s.token === token);
    if (seat && !seat.ws && Date.now() >= seat.until) return false;
    if (!seat) {
      if (this.seats.length === 2 || this.game) return false;
      seat = { token, id: this.seats.length * 5, ack: 0 };
      this.seats.push(seat);
    }
    const old = seat.ws;
    Object.assign(seat, {
      ws,
      toxic,
      aim: null,
      pending: [],
      ready: false,
      replayOffset: 0,
      wantsReplay: false,
      delta: new Delta(),
      last: Date.now(),
      lastTime: 0,
      rtt: 0,
      echo: 0,
      command: { seq: 0, time: 0, mask: 0, events: [], yaw: 0, pitch: 0 },
    });
    old?.close(4001, "replaced");
    ws.binaryType = "arraybuffer";
    ws.accept?.();
    this.sendLobby(seat);
    if (this.seats.length === 2 && !this.map)
      this.sendLobby(this.seats.find(s => s !== seat));
    ws.addEventListener("message", ({ data }) => {
      if (seat.ws !== ws) return;
      try {
        if (typeof data === "string") {
          if (data === "replay-v1") {
            seat.wantsReplay = true;
            return;
          }
          if (data === "replay-next" && seat.replayOffset && this.game?.recording) {
            this.sendReplay(seat);
            return;
          }
          if (this.oneTap && !this.playing && data.length <= 128 && JSON.parse(data).type === "returnLobby") {
            this.expired = this.returned = true;
            clearTimeout(this.timer);
            for (const s of this.seats) s.ws?.close(4005, "lobby");
            return;
          }
          if (!seat.confirmed) {
            if (this.seats.length !== 2 || data.length > 128) return;
            const message = JSON.parse(data);
            if (message.type === "ban" && !seat.ban && banChoices.includes(message.map)) {
              seat.ban = message.map;
              if (this.seats.every(s => s.ban)) {
                this.map = drawMap(this.seats.map(s => s.ban), this.random);
                for (const s of this.seats) this.sendLobby(s);
              } else this.sendLobby(seat);
            } else if (message.type === "confirmMap" && this.map) {
              seat.confirmed = true;
              if (this.oneTap) {
                seat.load = "oneTap";
                this.prepare();
              } else seat.bots = Array.from({ length: 4 }, () => chooseBotLoad().name);
              this.sendLobby(seat);
            }
            return;
          }
          if (!seat.load) {
            if (data.length > 128) return;
            const message = JSON.parse(data);
            if (message.type === "selectLoad" && findLoad(message.load)) {
              seat.load = message.load;
              this.prepare();
            }
            return;
          }
          if (this.playing && this.seats.every((s) => s.ws?.readyState === 1)) {
            if (this.game.g?.state.voteMs) {
              if (data.length > 128) return;
              const msg = JSON.parse(data);
              if (msg.type === "vote") this.game.g.vote(seat.id, msg.round, msg.draw);
            } else this.chat?.receive(seat, data, Date.now());
          }
          return;
        }
        const c = decode(data);
        if (!Number.isSafeInteger(c.seq) || c.seq <= seat.command.seq) return;
        seat.last = Date.now();
        seat.lastTime = c.time;
        if (c.echo > seat.echo && c.echo <= seat.sent) {
          seat.echo = c.echo;
          const sample = Math.min(250, seat.last - c.echo);
          seat.rtt = seat.rtt ? seat.rtt * 0.85 + sample * 0.15 : sample;
        }
        c.received = seat.last;
        if (!this.playing) {
          // Lobby heartbeats must never build a movement backlog.
          seat.command = c;
        } else {
          const at = seat.pending.findIndex((item) => item.seq >= c.seq);
          if (at < 0) seat.pending.push(c);
          else if (seat.pending[at].seq !== c.seq)
            seat.pending.splice(at, 0, c);
          if (seat.pending.length > 120) ws.close(4002, "input overflow");
        }
        if (c.mask & 1024 && seat.load) seat.ready = true;
      } catch {
        ws.close(4002, "invalid input");
      }
    });
    ws.addEventListener("close", () => {
      if (seat.ws === ws) {
        seat.ws = null;
        seat.until = Date.now() + 30000;
      }
    });
    if (!this.timer) {
      this.next = Date.now();
      this.run();
    }
    return true;
  }
  // Only transfer after the last authoritative tick. Bound outstanding
  // data on slow connections by waiting for each batch acknowledgement.
  sendReplay(seat) {
    const { tape, parts } = this.game.recording;
    const from = seat.replayOffset;
    if (from && from >= parts.length) return;
    const batch = parts.slice(from, from + 8);
    seat.replayOffset = from + batch.length || 1;
    seat.ws.send(JSON.stringify({ replayBatch: batch.length, tape: from ? undefined : tape }));
    for (const bytes of batch) seat.ws.send(bytes);
    this.finishAt = Date.now() + 15000;
  }
  sendLobby(seat) {
    if (seat.ws?.readyState !== 1) return;
    const info = { id: seat.id, ack: seat.ack, botAverage: this.botAverage, oneTap: this.oneTap };
    if (!seat.confirmed) {
      // Never serialize the other seat's choice before the draw.
      info.draft = { paired: this.seats.length === 2, mine: seat.ban };
      if (this.map) {
        info.draft.map = this.map;
        info.draft.theirs = this.seats.find(s => s !== seat).ban;
      }
    } else {
      info.map = this.map;
      info.load = seat.load;
      info.bots = seat.bots;
    }
    seat.ws.send(JSON.stringify(info));
  }
  prepare() {
    if (this.seats.length !== 2 || !this.seats.every(s => s.load)) return;
    if (this.game) return;
    const loads = this.oneTap ? undefined : this.seats.flatMap(s => [s.load, ...s.bots]);
    this.game = this.create(this.map, loads, this.botAverage, this.oneTap);
    if (this.game?.g) this.chat ??= createRoomChat(this.game, this.seats);
  }
  run = () => {
    const now = Date.now();
    if (this.seats.some((s) => !s.ws && now >= s.until)) {
      for (const s of this.seats) s.ws?.close(4003, "expired");
      this.expired = true;
      this.timer = null;
      return;
    }
    const connected = this.seats.length === 2 && this.seats.every((s) => s.ws);
    const playing = !!this.game && connected && this.seats.every((s) => s.ready);
    if (playing) {
      const interval = this.playing ? now - this.previous : 0;
      this.previous = now;
      if (!this.playing) {
        this.next = now;
        for (const seat of this.seats) seat.expected = seat.command.seq + 1;
      }
      this.playing = true;
      // Exactly one command per seat per tick. When the queue runs dry
      // retain the held controls and leave the input acknowledgement alone.
      for (const seat of this.seats) {
        // 溜まった入力は、1tickに1つずつ余分に捨てて遅れを解消する。
        // 未処理の操作（events）は後の入力にも含まれるので失われない。
        if (seat.pending.length > 4) {
          seat.pending.shift();
          seat.expected = Math.max(seat.expected, seat.pending[0].seq);
        }
        const head = seat.pending[0];
        if (head && head.seq <= seat.expected) {
          seat.command = seat.pending.shift();
          seat.expected = seat.command.seq + 1;
        } else {
          // A gap consumes a real tick too. Do not acknowledge an input
          // we haven't simulated, even if a newer packet is waiting.
          seat.expected++;
        }
      }
      // 代理購入（100 + 購入番号）はここで処理し、ゲーム本体には渡さない
      const allyAcks = new Map();
      for (const seat of this.seats) {
        const events = seat.command.events;
        if (!events.some((e) => e.kind >= 100)) continue;
        for (const e of events) {
          if (e.kind < 100 || e.id <= (seat.allyAck ?? 0)) continue;
          this.game.g.allyBuy(seat.id, e.kind - 100);
          seat.allyAck = e.id;
        }
        allyAcks.set(seat, seat.allyAck);
        seat.command = { ...seat.command, events: events.filter((e) => e.kind < 100) };
      }
      this.game.step(this.seats, now);
      for (const [seat, id] of allyAcks) seat.ack = Math.max(seat.ack, id);
      // 受け手の補間が揺れないように、実行した時刻ではなく予定の時刻を付ける
      const stamp = this.next;
      if (!this.game.g?.state.voteMs) this.chat?.update(now);
      for (const s of this.seats) {
        if (s.ws.readyState !== 1 || s.ws.bufferedAmount > 65536) continue;
        s.sent = stamp;
        s.ws.send(
          s.delta.pack(
            stamp,
            s.command,
            s.ack,
            this.game.snapshot(s.id),
            interval,
            s.lastTime,
          ),
        );
        if (s.wantsReplay && this.game.recording && !s.replayOffset) this.sendReplay(s);
      }
    } else {
      this.playing = false;
      for (const seat of this.seats) seat.pending.length = 0;
    }
    for (const s of this.seats)
      if (s.ws) {
        if (now - s.last > 10000) {
          s.ws.close(4000, "timeout");
          s.ws = null;
          s.until = now + 30000;
        } else if (!playing) {
          if (s.ws.readyState === 1 && (!s.notice || now - s.notice > 500)) {
            s.notice = now;
            s.ws.send(
              JSON.stringify({ waiting: connected ? "ready" : "peer" }),
            );
          }
        }
      }
    // Allow final messages and delayed bot replies before closing.
    if (this.oneTap && this.game?.g.state.winner) {
      this.nextBan ??= now + 1800;
      if (now >= this.nextBan) {
        this.playing = false;
        this.nextBan = this.game = this.chat = this.map = undefined;
        for (const seat of this.seats) {
          seat.ban = seat.load = seat.aim = undefined;
          seat.confirmed = seat.ready = false;
          seat.pending.length = 0;
          this.sendLobby(seat);
        }
      }
    }
    if (this.game?.g?.state.matchWinner) this.finishAt ??= now + 8000;
    if (now >= this.finishAt) {
      this.expired = true;
      for (const s of this.seats) s.ws?.close(4004, "finished");
      return;
    }
    this.next = playing ? this.next + tickMs : now + 100;
    // タイマーが少し遅れても tick を捨てず、すぐ次を実行して追いつく
    if (this.next < now - 100) this.next = now + 1;
    this.timer = setTimeout(this.run, Math.max(1, this.next - Date.now()));
  };
}
