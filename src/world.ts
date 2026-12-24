export const walls: {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
}[] = [];
function wall(x: number, z: number, w: number, d: number, h = 5) {
  walls.push({ x, z, w, d, h });
}
for (const s of [-1, 1]) {
  wall(23 * s, 0, 2, 48, 7);
  wall(0, 23 * s, 44, 2, 7);
  // Warehouse islands split mid, short, main and the outer quay.
  wall(7 * s, 11, 6, 10, 6);
  wall(7 * s, 0, 6, 6, 6);
  wall(7 * s, -12, 6, 4, 6);
  wall(17 * s, 6, 2, 14, 4);
  wall(12 * s, 11, 4, 3, 2.5);
  wall(11 * s, 1, 2, 4, 2.5);
  wall(15 * s, -3, 4, 2, 2.5);
  wall(19 * s, -10, 2, 4, 2.4);
  wall(12 * s, -11, 2, 2, 1.15);
  wall(20 * s, 16, 4, 2, 3);
  wall(3 * s, -7, 2, 4, 3);
  wall(9 * s, 19, 2, 2, 2.5);
  wall(15 * s, -21, 4, 2, 3);
}
wall(0, 9, 6, 2, 4);
wall(0, -15, 10, 2, 5);
wall(-1, 0, 4, 3, 3);
wall(2, 4, 2, 2, 1.15);
// マップを変える時は、壁と一緒にここを書き換える（CTとTの戦術はここを参照する）
export const mapInfo = {
  sites: [
    { x: -15, z: -9, half: 3 }, // A
    { x: 15, z: -9, half: 3 }, // B
  ],
  tSpawn: { x: 0, z: 20 },
  ctSpawn: { x: 0, z: -20 },
};
export function area(x: number, z: number) {
  const u = Math.abs(x),
    side = x < 0 ? "A " : "B ";
  if (z > 17 && u < 7) return "T SPAWN";
  if (z < -17 && u < 6) return "CT SPAWN";
  if (u < 4) return "MID";
  if (z <= -15) return side + (floorAt(x, z) > 0 ? "HEAVEN" : "LINK");
  if (z <= -6 && z >= -12 && u >= 12 && u <= 18) return side + "SITE";
  if (u >= 18) return side + "LONG";
  if (z < -3) return side + "SHORT";
  return side + "MAIN";
}
export const actorRadius = 0.34;
function overlaps(b: (typeof walls)[number], x: number, z: number, r: number) {
  return Math.abs(x - b.x) < b.w / 2 + r && Math.abs(z - b.z) < b.d / 2 + r;
}

// Side collisions and landings must use exactly the same footprint, even
// where several expanded wall bounds meet. Only the highest top supports us.
function wallTop(x: number, z: number, r: number) {
  let top = 0;
  for (const b of walls) {
    if (b.h > top && overlaps(b, x, z, r)) top = b.h;
  }
  return top;
}
export function floorAt(x: number, z: number) {
  return Math.max(wallTop(x, z, actorRadius), terrainHeight(x, z));
}
function terrainHeight(x: number, z: number) {
  const u = Math.abs(x);
  // Keep the body clear of the vertical sides, but use the foot centre
  // along the slope so individual stairs remain climbable.
  if (Math.abs(z + 17) >= 2 + actorRadius || u <= 6 || u >= 21.6) return 0;
  if (u < 12) return (u - 6) * 0.4;
  return u <= 18 ? 2.4 : Math.ceil((21.6 - u) / 0.3) * 0.2;
}
export const platforms = Array.from({ length: 12 }, (_, i) => ({
  x: 18 + (i + 0.5) * 0.3,
  w: 0.3,
  h: (12 - i) * 0.2,
}));
function terrainRay(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
) {
  let t = Infinity;
  for (const side of [-1, 1]) {
    if (ray(x, y, z, dx, dy, dz, 14 * side, 1.2, -17, 8, 1.2, 2) === Infinity)
      continue;
    t = Math.min(t, ray(x, y, z, dx, dy, dz, 15 * side, 1.2, -17, 3, 1.2, 2));
    for (const b of platforms)
      t = Math.min(
        t,
        ray(x, y, z, dx, dy, dz, b.x * side, b.h / 2, -17, b.w / 2, b.h / 2, 2),
      );
    // Intersect the ramp bounding box, clipped by its inclined top plane.
    const entry = ray(x, y, z, dx, dy, dz, 9 * side, 1.2, -17, 3, 1.2, 2);
    if (!Number.isFinite(entry)) continue;
    const above = y - 0.4 * (side * x - 6),
      slope = dy - 0.4 * side * dx;
    if (above + slope * entry <= 0) t = Math.min(t, entry);
    else if (slope < 0) {
      const k = -above / slope,
        u = side * (x + k * dx);
      if (u >= 6 && u <= 12 && Math.abs(z + k * dz + 17) <= 2)
        t = Math.min(t, k);
    }
  }
  return t;
}
export function blocked(x: number, z: number, y = 0, r = actorRadius) {
  return wallTop(x, z, r) > y;
}
// Steps can be climbed from below. Vertical wall faces require clearing the top.
export function canMoveTo(x: number, z: number, y: number) {
  return !blocked(x, z, y) && terrainHeight(x, z) <= y + 0.22;
}
export function ray(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
) {
  const a = (cx - w - x) / (dx || 1e-10),
    b = (cx + w - x) / (dx || 1e-10),
    c = (cy - h - y) / (dy || 1e-10),
    e = (cy + h - y) / (dy || 1e-10),
    f = (cz - d - z) / (dz || 1e-10),
    g = (cz + d - z) / (dz || 1e-10);
  const near = Math.max(0, Math.min(a, b), Math.min(c, e), Math.min(f, g));
  return near <= Math.min(Math.max(a, b), Math.max(c, e), Math.max(f, g))
    ? near
    : Infinity;
}
export function trace(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
) {
  let t = Infinity;
  for (let i = 0; i < walls.length; i++) {
    const b = walls[i];
    t = Math.min(
      t,
      ray(x, y, z, dx, dy, dz, b.x, b.h / 2, b.z, b.w / 2, b.h / 2, b.d / 2),
    );
  }
  return Math.min(t, terrainRay(x, y, z, dx, dy, dz));
}
// One shared next-hop table for all destinations on a metre grid.
const N = 44,
  L = N * N,
  routes = new Int16Array(L * L).fill(-1),
  queue = new Int16Array(L),
  open = new Uint8Array(L);
export const px = (i: number) => (i % N) - 21.5,
  pz = (i: number) => Math.floor(i / N) - 21.5;
for (let i = 0; i < L; i++) open[i] = +!blocked(px(i), pz(i));
const heights = Array.from(open, (_, i) => floorAt(px(i), pz(i)));
const offsets = [1, -1, N, -N];
for (let goal = 0; goal < L; goal++) {
  if (!open[goal]) continue;
  const base = L * goal;
  routes[base + goal] = queue[0] = goal;
  let end = 1;
  for (let j = 0; j < end; j++) {
    const a = queue[j];
    for (let k = 0; k < 4; k++) {
      const b = a + offsets[k];
      if (
        !open[b] ||
        Math.abs(heights[a] - heights[b]) > (k < 2 ? 0.81 : 0.21) ||
        routes[base + b] >= 0 ||
        Math.abs(px(a) - px(b)) > 1
      )
        continue;
      routes[base + b] = a;
      queue[end++] = b;
    }
  }
}
function cell(x: number, z: number) {
  const gx = Math.floor(x + 22),
    gz = Math.floor(z + 22);
  if (gx < 0 || gx >= N || gz < 0 || gz >= N) return -1;
  const a = gx + N * gz;
  if (open[a]) return a;
  for (let i = 0; i < 4; i++) {
    if (i === 0 && gx + 1 < N && open[a + 1]) return a + 1;
    if (i === 1 && gx > 0 && open[a - 1]) return a - 1;
    if (i === 2 && gz + 1 < N && open[a + N]) return a + N;
    if (i === 3 && gz > 0 && open[a - N]) return a - N;
  }
  return -1;
}
export function next(x: number, z: number, tx: number, tz: number) {
  const a = cell(x, z),
    b = cell(tx, tz);
  if (a < 0 || b < 0) return -2;
  if (a === b) return -1;
  const hop = routes[b * L + a];
  return hop < 0 ? -2 : hop;
}
export interface CtAngle {
  x: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  score: number;
}

const ctAngles: CtAngle[] = [];

function buildCtAngles(): CtAngle[] {
  const candidates: CtAngle[] = [];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [Math.SQRT1_2, Math.SQRT1_2],
    [Math.SQRT1_2, -Math.SQRT1_2],
    [-Math.SQRT1_2, Math.SQRT1_2],
    [-Math.SQRT1_2, -Math.SQRT1_2],
  ];

  for (let i = 0; i < L; i++) {
    if (!open[i]) continue;
    const x = px(i),
      z = pz(i);
    // CTスポーン真裏や外周壁ギリギリは除外
    if (Math.abs(x) > 20.5 || Math.abs(z) > 20.5) continue;

    const baseFloor = floorAt(x, z);
    const eyeY = baseFloor + 1.6;

    // 周囲の遮蔽度（すぐ隠れられる壁/段差が多いほど高い）
    let blockedNeighbors = 0;
    for (const [dx, dz] of dirs) {
      const nx = x + dx * 0.85,
        nz = z + dz * 0.85;
      if (blocked(nx, nz, baseFloor) || floorAt(nx, nz) > baseFloor + 0.25) {
        blockedNeighbors++;
      }
    }
    if (blockedNeighbors === 0) continue; // 完全な開けた場所は除外

    // 高所ボーナス（箱上・HEAVEN・ランプ上など）
    const highGroundGain = Math.max(0, baseFloor);
    const coverScore = blockedNeighbors / dirs.length;

    // 36方向へレイを飛ばし、中〜遠距離（5m〜24m）まで視線が抜けるアングルを探す
    for (let a = 0; a < 36; a++) {
      const ang = (a * Math.PI * 2) / 36;
      const rx = Math.sin(ang),
        rz = -Math.cos(ang);

      // 自分のすぐ目の前に壁がある方向はスキップ
      const nearHit = trace(x, eyeY, z, rx * 2.2, 0, rz * 2.2);
      if (nearHit < 1) continue;

      // 少し横へずらしたレイと突き合わせ、壁の端（コーナー）付近の視線を検出
      const sideX = Math.cos(ang),
        sideZ = Math.sin(ang);
      const hitCenter = trace(x, eyeY, z, rx * 26, 0, rz * 26);
      const hitLeft = trace(
        x + sideX * 0.45,
        eyeY,
        z + sideZ * 0.45,
        rx * 26,
        0,
        rz * 26,
      );
      const hitRight = trace(
        x - sideX * 0.45,
        eyeY,
        z - sideZ * 0.45,
        rx * 26,
        0,
        rz * 26,
      );

      const maxDist = Math.max(hitCenter, hitLeft, hitRight) * 26;
      const minDist = Math.min(hitCenter, hitLeft, hitRight) * 26;
      if (maxDist < 5.5) continue;

      // 片側だけ遮られている（＝コーナー/遮蔽越しのアングル）ほど加点
      const edgeContrast = Math.min(1, Math.max(0, (maxDist - minDist) / 5));

      // 狙う座標は射線が通る範囲の少し手前〜中距離に置き、敵の頭高に合わせる
      const lookDist = Math.min(maxDist - 0.5, Math.max(4.5, minDist + 1.2));
      const lookX = x + rx * lookDist;
      const lookZ = z + rz * lookDist;
      const lookFloor = floorAt(lookX, lookZ);
      const lookY = lookFloor + 1.5;

      // 実際に目線から lookY へ視線が通るか確認
      const aimDx = lookX - x,
        aimDy = lookY - eyeY,
        aimDz = lookZ - z;
      if (trace(x, eyeY, z, aimDx, aimDy, aimDz) < 0.98) continue;

      // 防衛エリア（サイト・MID・LINK/HEAVEN・SHORT付近）へのボーナス
      const nearSite = mapInfo.sites.some(
        (p) => Math.hypot(x - p.x, z - p.z) < 7 || Math.hypot(lookX - p.x, lookZ - p.z) < 6,
      );
      const nearMid = Math.abs(x) < 4.5 || Math.abs(lookX) < 4.5;
      const nearBack = z < -13 || lookZ < -13;
      const defenseBonus =
        (nearSite ? 1.4 : 0) +
        (nearMid ? 0.8 : 0) +
        (nearBack ? 0.6 : 0);

      const score =
        coverScore * 2.2 +
        highGroundGain * 1.35 +
        edgeContrast * 1.6 +
        defenseBonus +
        Math.min(1.5, maxDist * 0.05);

      candidates.push({ x, z, lookX, lookY, lookZ, score });
    }
  }

  // 近すぎる重複候補を間引きつつ、スコア上位を残す
  candidates.sort((u, v) => v.score - u.score);
  const picked: CtAngle[] = [];
  for (const c of candidates) {
    const tooClose = picked.some(
      (p) =>
        Math.hypot(p.x - c.x, p.z - c.z) < 2.2 &&
        Math.abs(Math.atan2(p.lookX - p.x, -(p.lookZ - p.z)) -
          Math.atan2(c.lookX - c.x, -(c.lookZ - c.z))) < 0.45,
    );
    if (!tooClose) picked.push(c);
    if (picked.length >= 160) break;
  }
  return picked;
}

export function getCtAngles(): readonly CtAngle[] {
  if (!ctAngles.length) ctAngles.push(...buildCtAngles());
  return ctAngles;
}