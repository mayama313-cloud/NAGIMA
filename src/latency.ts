// Opt in with ?latency=1. All timestamps are DOMHighResTimeStamp (ms).
type Sample = {
  code: string;
  action: string;
  eventAt: number;
  receivedAt: number;
  physicsAt?: number;
  physicsTick?: number;
  changedAt?: number;
  changedTick?: number;
  frame?: number;
  drawnAt?: number;
  status: string;
};

export class InputLatency {
  readonly records: Sample[] = [];
  private active = new Set<Sample>();
  private frame = 0;

  receive(code: string, action: string, eventAt: number, receivedAt: number) {
    for (const row of this.active) {
      if (row.action === action && row.changedAt === undefined)
        this.finish(row, "replaced");
    }
    const row = { code, action, eventAt, receivedAt, status: "pending" };
    if (this.records.length >= 200) this.finish(this.records.shift()!, "evicted");
    this.records.push(row);
    this.active.add(row);
  }

  private finish(row: Sample, status: string) {
    if (this.active.delete(row)) row.status = status;
  }

  cancel() {
    for (const row of this.active) this.finish(row, "cancelled");
  }

  read(tick: number) {
    for (const row of this.active) {
      if (row.physicsAt !== undefined) continue;
      row.physicsAt = performance.now();
      row.physicsTick = tick;
    }
  }

  jump(tick: number, expired = false) {
    for (const row of this.active) {
      if (row.action !== "Space" || row.changedAt !== undefined) continue;
      if (expired) this.finish(row, "expired");
      else this.changed(row, tick);
    }
  }

  motion(tick: number, yaw: number, dvx: number, dvz: number) {
    for (const row of this.active) {
      if (row.action === "Space" || row.changedAt !== undefined) continue;
      const side = row.action === "KeyA" || row.action === "KeyD";
      const delta = side
        ? dvx * Math.cos(yaw) + dvz * Math.sin(yaw)
        : dvx * Math.sin(yaw) - dvz * Math.cos(yaw);
      if (Math.abs(delta) > 1e-8) this.changed(row, tick);
      else this.finish(row, "unchanged");
    }
  }

  private changed(row: Sample, tick: number) {
    row.changedAt = performance.now();
    row.changedTick = tick;
    row.status = "awaiting draw";
  }

  // First submitted frame after the physics change, not display scan-out.
  drawn() {
    this.frame++;
    for (const row of this.active) {
      if (row.changedAt === undefined) continue;
      row.frame = this.frame;
      row.drawnAt = performance.now();
      this.finish(row, "drawn");
    }
  }
}

export const latency =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("latency") === "1"
    ? new InputLatency()
    : undefined;
if (latency) Object.assign(window, { inputLatency: latency });
