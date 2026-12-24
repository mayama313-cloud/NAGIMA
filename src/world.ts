export const walls: {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
}[] = [];

function wall(x: number, z: number, w: number, d: number, h = 4.2) {
  walls.push({ x, z, w, d, h });
}

// ============================================================
// ASCENT-STYLE CORRIDOR MAP
// 通路（左右の壁で囲まれたレーン）とエリアを明確に分離
// T Spawn : 南 (z > 16)
// CT Spawn: 北 (z < -16)
// A Site  : 北西 (x < -10, z < -8)
// B Site  : 北東 (x > 10, z < -8)
// MID     : 中央 (|x| < 5, -10 < z < 11)
// ============================================================

// 外周壁
wall(-24, 0, 1.5, 50, 6.5);
wall(24, 0, 1.5, 50, 6.5);
wall(0, -24, 50, 1.5, 6.5);
wall(0, 24, 50, 1.5, 6.5);

// ============================================================
// 1. A MAIN（T側から北へ伸びる長めの通路：x ≈ -18, z: +16 -> -8）
// ============================================================
wall(-20.5, 4.5, 1.2, 23, 4.2);
wall(-15.2, 5.5, 1.2, 21, 4.2);
wall(-18.6, 4.0, 1.4, 2.2, 2.2);

// ============================================================
// 2. A SITE（北西：x ≈ -16.5, z ≈ -13.5）
// ============================================================
wall(-21.5, -17.5, 5.5, 1.2, 4.2);
wall(-12.5, -17.5, 5.5, 1.2, 4.2);
wall(-18.2, -13.5, 2.6, 2.6, 2.4);
wall(-13.8, -11.5, 2.2, 2.2, 2.0);

// ============================================================
// 3. A SHORT（MID西側から西へ抜けてAサイトへ：z ≈ -7.5, x: -4 -> -12）
// ============================================================
wall(-8.5, -5.2, 9.5, 1.2, 4.0);
wall(-9.5, -9.8, 7.5, 1.2, 4.0);

// ============================================================
// 4. MID（中央エリア：x ≈ 0, z: +11 -> -11）
// ============================================================
wall(-4.5, 13.5, 1.2, 5.5, 3.8);
wall(4.5, 13.5, 1.2, 5.5, 3.8);

wall(-5.2, 1.5, 1.2, 11, 3.8);
wall(5.2, 1.5, 1.2, 11, 3.8);

wall(0, 1.5, 2.4, 2.6, 2.6);
wall(-2.6, -3.5, 1.6, 1.6, 2.2);
wall(2.6, -3.5, 1.6, 1.6, 2.2);

wall(-4.5, -13.5, 1.2, 5.5, 3.8);
wall(4.5, -13.5, 1.2, 5.5, 3.8);

// ============================================================
// 5. MARKET / B SHORT（MID東側から東へ抜けてBサイトへ：z ≈ -7.5, x: +5 -> +14）
// ============================================================
wall(9.2, -5.2, 8.5, 1.2, 4.0);
wall(9.8, -9.8, 7.5, 1.2, 4.0);
wall(11.5, -7.5, 1.8, 1.4, 1.5);

// ============================================================
// 6. B MAIN（T側から北へ伸びる東側通路：x ≈ +18, z: +16 -> -8）
// ============================================================
wall(20.5, 4.5, 1.2, 23, 4.2);
wall(15.2, 5.5, 1.2, 21, 4.2);
wall(18.2, 5.0, 1.4, 2.2, 2.2);

// ============================================================
// 7. B SITE（北東：x ≈ +16.5, z ≈ -13.5）
// ============================================================
wall(12.5, -17.5, 5.5, 1.2, 4.2);
wall(21.5, -17.5, 5.5, 1.2, 4.2);
wall(14.2, -12.5, 2.4, 2.4, 2.2);
wall(18.4, -13.8, 2.6, 2.6, 2.4);

// ============================================================
// 8. CT SPAWN & T SPAWN
// ============================================================
wall(-9.5, -20.5, 4.0, 1.2, 3.5);
wall(9.5, -20.5, 4.0, 1.2, 3.5);

wall(-10.5, 18.5, 5.0, 1.2, 3.5);
wall(10.5, 18.5, 5.0, 1.2, 3.5);

// ============================================================
// MAP INFORMATION
// ============================================================

export const mapInfo = {
  sites: [
    { x: -16.5, z: -13.5, half: 3.0 }, // A
    { x: 16.5, z: -13.5, half: 3.0 },  // B
  ],
  tSpawn: { x: 0, z: 20.5 },
  ctSpawn: { x: 0, z: -20.5 },
};

export function area(x: number, z: number) {
  if (z < -16.2) return "CT SPAWN";
  if (z > 16.2) return "T SPAWN";

  if (x < -11.5 && z <= -8.2) return "A SITE";
  if (x > 11.5 && z <= -8.2) return "B SITE";

  if (x >= -20.0 && x <= -15.8 && z > -8.2 && z <= 16.2) return "A MAIN";
  if (x >= -13.5 && x < -5.8 && z > -10.4 && z < -4.6) return "A SHORT";

  if (x >= 15.8 && x <= 20.0 && z > -8.2 && z <= 16.2) return "B MAIN";
  if (x > 5.8 && x <= 14.5 && z > -10.4 && z < -4.6) return "MARKET / B SHORT";

  if (Math.abs(x) <= 5.8 && z > -16.2 && z <= 16.2) return "MID";

  return "MID";
}

// ============================================================
// COLLISION
// ============================================================

export const actorRadius = 0.34;

function overlaps(
  b: (typeof walls)[number],
  x: number,
  z: number,
  r: number,
) {
  return (
    Math.abs(x - b.x) < b.w / 2 + r &&
    Math.abs(z - b.z) < b.d / 2 + r
  );
}

function wallTop(x: number, z: number, r: number) {
  let top = 0;

  for (const b of walls) {
    if (b.h > top && overlaps(b, x, z, r)) {
      top = b.h;
    }
  }

  return top;
}

export function floorAt(_x: number, _z: number) {
  return 0;
}

export const platforms: {
  x: number;
  w: number;
  h: number;
}[] = [];

function terrainRay(
  _x: number,
  _y: number,
  _z: number,
  _dx: number,
  _dy: number,
  _dz: number,
) {
  return Infinity;
}

export function blocked(
  x: number,
  z: number,
  y = 0,
  r = actorRadius,
) {
  return wallTop(x, z, r) > y;
}

export function canMoveTo(x: number, z: number, y: number) {
  return !blocked(x, z, y);
}

// ============================================================
// RAYCAST
// ============================================================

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
  const a = (cx - w - x) / (dx || 1e-10);
  const b = (cx + w - x) / (dx || 1e-10);
  const c = (cy - h - y) / (dy || 1e-10);
  const e = (cy + h - y) / (dy || 1e-10);
  const f = (cz - d - z) / (dz || 1e-10);
  const g = (cz + d - z) / (dz || 1e-10);

  const near = Math.max(
    0,
    Math.min(a, b),
    Math.min(c, e),
    Math.min(f, g),
  );

  return near <= Math.min(
    Math.max(a, b),
    Math.max(c, e),
    Math.max(f, g),
  )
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

  for (const b of walls) {
    t = Math.min(
      t,
      ray(
        x, y, z, dx, dy, dz,
        b.x, b.h / 2, b.z,
        b.w / 2, b.h / 2, b.d / 2,
      ),
    );
  }

  return Math.min(t, terrainRay(x, y, z, dx, dy, dz));
}

// ============================================================
// PATHFINDING
// ============================================================

const N = 44;
const L = N * N;

const routes = new Int16Array(L * L).fill(-1);
const queue = new Int16Array(L);
const open = new Uint8Array(L);

export const px = (i: number) => (i % N) - 21.5;
export const pz = (i: number) => Math.floor(i / N) - 21.5;

for (let i = 0; i < L; i++) {
  open[i] = +!blocked(px(i), pz(i));
}

const heights = Array.from(open, (_, i) =>
  floorAt(px(i), pz(i)),
);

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
        b < 0 ||
        b >= L ||
        !open[b] ||
        Math.abs(heights[a] - heights[b]) > (k < 2 ? 0.81 : 0.21) ||
        routes[base + b] >= 0 ||
        Math.abs(px(a) - px(b)) > 1
      ) {
        continue;
      }

      routes[base + b] = a;
      queue[end++] = b;
    }
  }
}

function cell(x: number, z: number) {
  const gx = Math.floor(x + 22);
  const gz = Math.floor(z + 22);

  if (gx < 0 || gx >= N || gz < 0 || gz >= N) {
    return -1;
  }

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

export function next(
  x: number,
  z: number,
  tx: number,
  tz: number,
) {
  const a = cell(x, z);
  const b = cell(tx, tz);

  if (a < 0 || b < 0) return -2;
  if (a === b) return -1;

  const hop = routes[b * L + a];

  return hop < 0 ? -2 : hop;
}

// ============================================================
// CT DEFENSIVE ANGLES
// ============================================================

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

    const x = px(i);
    const z = pz(i);

    if (Math.abs(x) > 20.5 || Math.abs(z) > 20.5) continue;

    const baseFloor = floorAt(x, z);
    const eyeY = baseFloor + 1.6;

    let blockedNeighbors = 0;

    for (const [dx, dz] of dirs) {
      const nx = x + dx * 0.85;
      const nz = z + dz * 0.85;

      if (
        blocked(nx, nz, baseFloor) ||
        floorAt(nx, nz) > baseFloor + 0.25
      ) {
        blockedNeighbors++;
      }
    }

    if (blockedNeighbors === 0) continue;

    const highGroundGain = Math.max(0, baseFloor);
    const coverScore = blockedNeighbors / dirs.length;

    for (let a = 0; a < 36; a++) {
      const ang = (a * Math.PI * 2) / 36;

      const rx = Math.sin(ang);
      const rz = -Math.cos(ang);

      const nearHit = trace(
        x, eyeY, z,
        rx * 2.2, 0, rz * 2.2,
      );

      if (nearHit < 1) continue;

      const sideX = Math.cos(ang);
      const sideZ = Math.sin(ang);

      const hitCenter = trace(
        x, eyeY, z,
        rx * 26, 0, rz * 26,
      );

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

      const maxDist = Math.max(
        hitCenter,
        hitLeft,
        hitRight,
      ) * 26;

      const minDist = Math.min(
        hitCenter,
        hitLeft,
        hitRight,
      ) * 26;

      if (maxDist < 5.5) continue;

      const edgeContrast = Math.min(
        1,
        Math.max(0, (maxDist - minDist) / 5),
      );

      const lookDist = Math.min(
        maxDist - 0.5,
        Math.max(4.5, minDist + 1.2),
      );

      const lookX = x + rx * lookDist;
      const lookZ = z + rz * lookDist;

      const lookFloor = floorAt(lookX, lookZ);
      const lookY = lookFloor + 1.5;

      const aimDx = lookX - x;
      const aimDy = lookY - eyeY;
      const aimDz = lookZ - z;

      if (
        trace(
          x, eyeY, z,
          aimDx, aimDy, aimDz,
        ) < 0.98
      ) {
        continue;
      }

      const nearSite = mapInfo.sites.some(
        (p) =>
          Math.hypot(x - p.x, z - p.z) < 7 ||
          Math.hypot(lookX - p.x, lookZ - p.z) < 6,
      );

      const nearMid =
        Math.abs(x) < 4.5 ||
        Math.abs(lookX) < 4.5;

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

      candidates.push({
        x,
        z,
        lookX,
        lookY,
        lookZ,
        score,
      });
    }
  }

  candidates.sort((u, v) => v.score - u.score);

  const picked: CtAngle[] = [];

  for (const c of candidates) {
    const tooClose = picked.some(
      (p) =>
        Math.hypot(p.x - c.x, p.z - c.z) < 2.2 &&
        Math.abs(
          Math.atan2(
            p.lookX - p.x,
            -(p.lookZ - p.z),
          ) -
          Math.atan2(
            c.lookX - c.x,
            -(c.lookZ - c.z),
          ),
        ) < 0.45,
    );

    if (!tooClose) picked.push(c);

    if (picked.length >= 160) break;
  }

  return picked;
}

export function getCtAngles(): readonly CtAngle[] {
  if (!ctAngles.length) {
    ctAngles.push(...buildCtAngles());
  }

  return ctAngles;
}