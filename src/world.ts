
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

// ============================================================
// NAGIMA - ASYMMETRIC TWO SITE MAP
// A: West / Long
// B: East / Main
// T: South
// CT: North
// ============================================================

// Outer boundaries
wall(-23, 0, 2, 48, 7);
wall(23, 0, 2, 48, 7);
wall(0, -23, 48, 2, 7);
wall(0, 23, 48, 2, 7);

// ============================================================
// A SITE - WEST
// Three approaches: A LONG / A SHORT / CT
// ============================================================

// Site back boundary. Large gaps remain on both sides.
wall(-14, -15.5, 9, 1, 4);
wall(-20, -9, 1, 12, 4);
wall(-8, -9, 1, 12, 4);

// Site cover: two large, separated boxes.
wall(-15.5, -9, 3, 3, 3.2);
wall(-11.5, -6, 3, 2.5, 2.8);
wall(-17, -4, 2.5, 2, 2.5);

// A LONG: broad western approach.
wall(-20, 5, 2, 4, 3);
wall(-17, 12, 3, 2, 3.2);
wall(-21, -1, 2, 3, 2.5);

// A SHORT: direct route from MID.
wall(-7, -3, 2, 4, 3);
wall(-7, -11, 2, 3, 3);

// CT-side A approach.
wall(-12, -18, 5, 1.5, 3);
wall(-19, -18, 3, 1.5, 3);

// ============================================================
// B SITE - EAST
// Three approaches: B MAIN / B SHORT / CT
// ============================================================

// Site boundary. Intentionally different from A.
wall(14, -15, 7, 1, 4);
wall(20, -8, 1, 10, 4);
wall(8, -8, 1, 10, 4);

// Site cover.
wall(12, -9, 3, 3, 3);
wall(17, -5, 3, 2.5, 2.8);
wall(13, -3, 2, 2, 2.5);

// B MAIN: open eastern approach.
wall(20, 5, 2, 4, 3);
wall(17, 13, 3, 2, 3);
wall(21, -1, 2, 3, 2.5);

// B SHORT: route from MID.
wall(7, -4, 2, 4, 3);
wall(7, -12, 2, 3, 3);

// CT-side B approach.
wall(12, -18, 5, 1.5, 3);
wall(19, -18, 3, 1.5, 3);

// ============================================================
// MID
// Wide, readable central area.
// No narrow maze-like corridors.
// ============================================================

// Main central cover.
wall(-2.5, -1, 2.5, 3, 3);
wall(3, 5, 2.5, 3, 3);

// Secondary cover.
wall(-4, 8, 2, 2.5, 2.5);
wall(5, -8, 2, 2.5, 2.5);

// MID-to-A/B connector cover.
wall(-6, 1, 2, 3, 2.8);
wall(7, 2, 2, 3, 2.8);

// ============================================================
// CT SPAWN
// Large open spawn with two broad site routes and MID access.
// ============================================================

wall(-5, -20, 4, 1.5, 3);
wall(5, -20, 4, 1.5, 3);

wall(-9, -17, 2, 2, 2.5);
wall(9, -17, 2, 2, 2.5);

// ============================================================
// T SPAWN
// Three broad initial routes.
// ============================================================

wall(-5, 20, 4, 1.5, 3);
wall(5, 20, 4, 1.5, 3);

wall(-10, 16, 2, 2, 2.5);
wall(10, 16, 2, 2, 2.5);

// Spawn-side cover.
wall(-3, 12, 2, 2, 2);
wall(4, 12, 2, 2, 2);

// ============================================================
// MAP INFORMATION
// ============================================================

export const mapInfo = {
  sites: [
    { x: -14, z: -9, half: 3 }, // A
    { x: 14, z: -8, half: 3 }, // B
  ],
  tSpawn: { x: 0, z: 20 },
  ctSpawn: { x: 0, z: -20 },
};

export function area(x: number, z: number) {
  const u = Math.abs(x);

  if (z > 17 && u < 7) return "T SPAWN";
  if (z < -17 && u < 7) return "CT SPAWN";

  if (x < -9 && z >= -13 && z <= -4) return "A SITE";
  if (x > 9 && z >= -13 && z <= -3) return "B SITE";

  if (u < 5 && z > -14 && z < 14) return "MID";

  if (x < -16 && z >= -3 && z < 17) return "A LONG";
  if (x > 16 && z >= -3 && z < 17) return "B MAIN";

  if (x < -5 && x >= -10 && z > -13 && z < 5) {
    return "A SHORT";
  }

  if (x > 5 && x <= 10 && z > -13 && z < 5) {
    return "B SHORT";
  }

  if (z <= -14) return "CT LINK";
  if (z >= 14) return "T MAIN";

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

// The new map has a flat floor.
// Old ramp and stair geometry have been removed.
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
