// 投げものの種類・飛び方・煙と炎の範囲。効果（ダメージなど）は game.ts
import { topAt, blocked, ceilingAt, mapSize, mapId, upperDecks } from "./world.ts";
import { climb, lift } from "./mapData.ts";
const limit = mapSize / 2 - 0.2;

export const nadeNames = ["フラッシュ", "フラグ", "スモーク", "モロトフ", "リモコン爆弾", "ホールチャージ", "タレット"] as const,
  nadePrices = [200, 300, 300, 400, 500, 1000, 600];
export const FLASH = 0, FRAG = 1, SMOKE = 2, MOLOTOV = 3, REMOTE = 4, HOLE_CHARGE = 5, TURRET = 6;
export const nadeTuning = {
  chargeRange: 10,
  chargeBeatTicks: 26, // 3回の電子音の間隔（128tick/秒）
  gravity: 14,
  throwSpeed: 17,
  lobSpeed: 8,
  fragRadius: 6,
  smokeRadius: 4,
  smokeTicks: 18 * 128,
  fireRadius: 3.0,
  fireTicks: 8 * 128,
};
export type Nade = {
  id: number; type: number; owner: number; team: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number;
  dud?: boolean;
  stuck?: boolean;
  face?: number; // タレットを向ける方向（未指定なら投げた方向）
  fuse?: number;
  carrier?: { id: number; dx: number; height: number; dz: number };
  land?: { x: number; y: number; z: number; ticks: number };
  landTick?: number;
};
export type Zone = {
  type: number; owner: number; x: number; y: number; z: number;
  age: number; life: number; r: number;
  clearedUntil?: number;
};
export function isSmokeCleared(zone: Zone): boolean {
  return zone.type === SMOKE && zone.clearedUntil !== undefined && zone.age < zone.clearedUntil;
}
export const nades: Nade[] = [];
export const zones: Zone[] = [];
// 爆発の見た目用
export const blasts = Array.from({ length: 16 }, () => ({ serial: 0, tick: 0, type: 0, x: 0, y: 0, z: 0 }));
let nextId = 0,
  blastSerial = 0;
export function grenadeSnapshot() {
  return { nades, zones, nextId };
}
export function restoreGrenades(saved: ReturnType<typeof grenadeSnapshot>) {
  clearNades();
  nades.push(...saved.nades);
  zones.push(...saved.zones);
  nextId = saved.nextId;
}
export function clearNades() {
  nades.length = zones.length = 0;
  for (const blast of blasts) blast.serial = 0;
}
export function addBlast(n: Nade, tick: number) {
  const serial = ++blastSerial;
  Object.assign(blasts[serial % blasts.length], { serial, tick, type: n.type, x: n.x, y: n.y, z: n.z });
}
export function makeNade(type: number, owner: number, team: number, x: number, y: number, z: number,
  yaw: number, pitch: number, speed: number, vx = 0, vz = 0, preview = false): Nade {
  if (type === REMOTE) speed *= 0.6;
  return {
    id: preview ? 0 : ++nextId, type, owner, team, x, y, z, age: 0,
    vx: Math.sin(yaw) * Math.cos(pitch) * speed + vx,
    vy: Math.sin(pitch) * speed,
    vz: -Math.cos(yaw) * Math.cos(pitch) * speed + vz,
  };
}
// 1tick進める。起爆する時は true
export function stepNade(n: Nade, dt: number) {
  if (n.dud) return false;
  const size = 0.08;
  let floorHit = false;
  n.age++;
  if (n.stuck) return false;
  const stick = () => {
    n.stuck = true;
    n.vx = n.vy = n.vz = 0;
    return false;
  };
  const nx = Math.max(-limit, Math.min(limit, n.x + n.vx * dt));
  if (blocked(nx, n.z, n.y - size, size, size * 2)) {
    if (n.type === REMOTE) return stick();
    n.vx *= -0.45;
  } else n.x = nx;
  const nz = Math.max(-limit, Math.min(limit, n.z + n.vz * dt));
  if (blocked(n.x, nz, n.y - size, size, size * 2)) {
    if (n.type === REMOTE) return stick();
    n.vz *= -0.45;
  } else n.z = nz;
  n.vy -= nadeTuning.gravity * dt;
  const floor = topAt(n.x, n.z, size, n.y) + size;
  const ceiling = n.vy > 0 ? ceilingAt(n.x, n.z, size, n.y + size) : Infinity;
  n.y += n.vy * dt;
  if (n.y + size > ceiling) {
    n.y = ceiling - size;
    if (n.type === REMOTE) return stick();
    n.vy *= -0.4;
  }
  if (n.y <= floor) {
    n.y = floor;
    if (n.type === REMOTE) return stick();
    floorHit = true;
    if (n.vy < -1.5) {
      n.vy *= -0.4;
      n.vx *= 0.72;
      n.vz *= 0.72;
    } else {
      n.vy = 0;
      n.vx *= 0.985;
      n.vz *= 0.985;
    }
  }
  if (mapId === "school") climb(n); // 階段や吹き抜けから隣の階へ
  if (n.type === TURRET) { // 床に着いたら設置。vx=正面の向き, vy=被弾数, vz=砲塔の向き
    if (floorHit) {
      n.vx = n.vz = n.face ?? Math.atan2(n.vx, -n.vz);
      n.vy = n.age = n.fuse = 0;
      n.stuck = true;
    }
    return false;
  }
  if (n.type === REMOTE) return false;
  if (n.type === MOLOTOV) return floorHit || n.age >= 320; // 床に当たると割れる
  if (n.type === SMOKE) // 止まってから開く
    return (n.age >= 192 && Math.hypot(n.vx, n.vy, n.vz) < 0.6) || n.age >= 768;
  if (n.type === FLASH) // 止まってから開く
  return n.age >= 155; // フラッシュ・フラグは約1.6秒
  if (n.type === FRAG) // 止まってから開く
  return n.age >= 205; // フラッシュ・フラグは約1.6秒
}
// このまま飛ぶとどこで起爆するか
export function predictNade(n: Nade, dt: number) {
  const copy = { ...n };
  let ticks = 1;
  while (!stepNade(copy, dt) && !copy.stuck && ticks < 800) ticks++;
  return { x: copy.x, y: copy.y, z: copy.z, ticks };
}
// 発煙地点の床から天井まで。ベランダは煙の端だけが重なる場合も考慮する。
export function smokeHeight(zone: Zone) {
  let ceiling = ceilingAt(zone.x, zone.z, 0.08, zone.y + 0.01);
  for (const [x, z, w, d, bottom] of upperDecks) {
    if (bottom <= zone.y) continue;
    const dx = Math.max(0, Math.abs(x - zone.x) - w / 2),
      dz = Math.max(0, Math.abs(z - zone.z) - d / 2);
    if (Math.hypot(dx, dz) < zone.r * 1.08) ceiling = Math.min(ceiling, bottom);
  }
  return ceiling - zone.y;
}
export function inSmoke(x: number, y: number, z: number) {
  const eye = mapId === "school" ? lift(x, y, z) : { x, y, z };
  return zones.some(zone => {
    if (zone.type !== SMOKE || isSmokeCleared(zone)) return false;
    const at = mapId === "school" ? lift(zone.x, zone.y, zone.z) : zone;
    const h = eye.y - at.y;
    return h >= 0 && Math.hypot(eye.x - at.x, h - 1, eye.z - at.z) < zone.r * Math.min(1, zone.age / 80)
      && h <= smokeHeight(zone);
  });
}
// 2点の間を煙が遮っているか
export function smokeBlocks(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const school = mapId === "school";
  if (school) {
    ({ x: ax, y: ay, z: az } = lift(ax, ay, az));
    ({ x: bx, y: by, z: bz } = lift(bx, by, bz));
  }
  const dx = bx - ax, dy = by - ay, dz = bz - az,
    length = dx * dx + dy * dy + dz * dz;
  if (length < 1.44) return false; // ごく近距離は煙の中でも見える
  for (const zone of zones) {
    if (zone.type !== SMOKE || isSmokeCleared(zone)) continue;
    const at = school ? lift(zone.x, zone.y, zone.z) : zone;
    const cy = at.y + 1, r = zone.r * Math.min(1, zone.age / 80),
      closest = ((at.x - ax) * dx + (cy - ay) * dy + (at.z - az) * dz) / length;
    let t = Math.max(0, Math.min(1, closest));
    if (Math.hypot(ax + dx * t - at.x, ay + dy * t - cy, az + dz * t - at.z) >= r) continue;
    // 床と天井の間に収まる線分だけで最近点を求め直す。
    const top = at.y + smokeHeight(zone);
    if (Math.max(ay, by) < at.y || Math.min(ay, by) > top) continue;
    if (dy !== 0) {
      const floorT = (at.y - ay) / dy, ceilingT = (top - ay) / dy;
      t = Math.max(Math.min(floorT, ceilingT), Math.min(t, Math.max(floorT, ceilingT)));
    }
    if (Math.hypot(ax + dx * t - at.x, ay + dy * t - cy, az + dz * t - at.z) < r) return true;
  }
  return false;
}