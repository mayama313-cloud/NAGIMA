export const tickMs = 1000 / 60;
export const keys = [
  "KeyW",
  "KeyS",
  "KeyA",
  "KeyD",
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "KeyE",
  // mask の 512 は射撃の長押し、1024 は準備完了で使うので空けておく
  "",
  "",
  "KeyV", // ドアの開閉（2048）
];
export type Action = {
  id: number;
  time: number;
  kind: number;
  yaw: number;
  pitch: number;
};
export type Command = {
  seq: number;
  time: number;
  echo: number;
  mask: number;
  yaw: number;
  pitch: number;
  events: Action[];
};
export function encode(c: Command) {
  const a = new Float64Array(6 + c.events.length * 5);
  a.set([c.seq, c.time, c.echo, c.mask, c.yaw, c.pitch]);
  c.events.forEach((e, i) =>
    a.set([e.id, e.time, e.kind, e.yaw, e.pitch], 6 + i * 5),
  );
  return a.buffer;
}
export function decode(buf: ArrayBuffer): Command {
  if (
    buf.byteLength < 48 ||
    buf.byteLength > 1328 ||
    (buf.byteLength - 48) % 40
  )
    throw Error();
  const a = new Float64Array(buf);
  if (!a.every(Number.isFinite)) throw Error();
  const [seq, time, echo, mask, yaw, pitch] = a;
  const events: Action[] = [];
  for (let i = 6; i < a.length; i += 5)
    events.push({
      id: a[i],
      time: a[i + 1],
      kind: a[i + 2],
      yaw: a[i + 3],
      pitch: a[i + 4],
    });
  for (const e of [{ yaw, pitch }, ...events])
    if (Math.abs(e.yaw) > 1e5 || Math.abs(e.pitch) > 1e5) throw Error();
  return { seq, time, echo, mask, yaw, pitch, events };
}
// Ordered WebSocket stream. Each connection starts with a complete baseline.
export class Delta {
  values: number[] = [];
  seq = 0;
  pack(
    now: number,
    c: Command,
    ack: number,
    values: number[],
    interval = 0,
    echoTime = c.time,
  ) {
    const buf = new ArrayBuffer(56 + values.length * 8);
    new Float64Array(buf, 0, 7).set([
      ++this.seq,
      now,
      echoTime,
      c.seq,
      ack,
      values.length,
      interval,
    ]);
    const data = new Float32Array(buf, 56);
    let n = 0;
    for (let i = 0; i < values.length; i++) {
      const v = Math.fround(values[i]);
      if (this.values[i] !== v) {
        data[n++] = i;
        data[n++] = v;
        this.values[i] = v;
      }
    }
    this.values.length = values.length;
    return buf.slice(0, 56 + n * 4);
  }
  unpack(buf: ArrayBuffer) {
    const [seq, now, time, input, ack, length, interval] = new Float64Array(
      buf,
      0,
      7,
    );
    if (seq <= this.seq) return;
    this.seq = seq;
    const data = new Float32Array(buf, 56);
    this.values.length = length;
    for (let i = 0; i < data.length; i += 2) this.values[data[i]] = data[i + 1];
    return { now, time, input, ack, interval, values: this.values };
  }
}