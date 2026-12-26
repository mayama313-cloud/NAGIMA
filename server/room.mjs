import { Delta, decode } from "../src/wire.ts";
export class Room {
  seats = [];
  constructor(create) {
    this.create = create;
  }
  join(ws, token, map) {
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
      aim: null,
      delta: new Delta(),
      last: Date.now(),
      rtt: 0,
      echo: 0,
      command: { seq: 0, time: 0, mask: 0, events: [], yaw: 0, pitch: 0 },
    });
    old?.close(4001, "replaced");
    this.map ??= map;
    ws.binaryType = "arraybuffer";
    ws.accept?.();
    ws.send(JSON.stringify({ id: seat.id, map: this.map, ack: seat.ack }));
    ws.addEventListener("message", ({ data }) => {
      if (seat.ws !== ws) return;
      try {
        const c = decode(data);
        if (c.seq <= seat.command.seq) return;
        seat.last = Date.now();
        if (c.echo > seat.echo && c.echo <= seat.sent) {
          seat.echo = c.echo;
          const sample = Math.min(250, seat.last - c.echo);
          seat.rtt = seat.rtt ? seat.rtt * 0.85 + sample * 0.15 : sample;
        }
        seat.command = c;
        if (c.mask & 1024) seat.ready = true;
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
  run = () => {
    const now = Date.now();
    if (this.seats.some((s) => !s.ws && now >= s.until)) {
      for (const s of this.seats) s.ws?.close(4003, "expired");
      this.expired = true;
      this.timer = null;
      return;
    }
    const connected = this.seats.length === 2 && this.seats.every((s) => s.ws);
    const playing = connected && this.seats.every((s) => s.ready);
    if (playing) {
      this.game ??= this.create(this.map);
      this.game.step(this.seats, now);
      for (const s of this.seats) {
        if (s.ws.readyState !== 1 || s.ws.bufferedAmount > 65536) continue;
        s.sent = now;
        s.ws.send(
          s.delta.pack(now, s.command, s.ack, this.game.snapshot(s.id)),
        );
      }
    }
    for (const s of this.seats)
      if (s.ws) {
        if (now - s.last > 10000) {
          s.ws.close(4000, "timeout");
          s.ws = null;
          s.until = now + 30000;
        } else if (!connected || !this.game) {
          if (s.ws.readyState === 1 && (!s.notice || now - s.notice > 500)) {
            s.notice = now;
            s.ws.send(
              JSON.stringify({ waiting: connected ? "ready" : "peer" }),
            );
          }
        }
      }
    if (this.game?.g?.state.matchWinner) {
      this.expired = true;
      for (const s of this.seats) s.ws?.close(4004, "finished");
      return;
    }
    this.next = playing ? Math.max(this.next + 1000 / 60, now + 1) : now + 100;
    this.timer = setTimeout(this.run, Math.max(1, this.next - Date.now()));
  };
}
