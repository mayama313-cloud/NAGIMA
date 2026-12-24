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
// MAP: ASYMMETRIC TWO-SITE
// Ascent / Dust2 inspired
// T Spawn: South
// CT Spawn: North
// A: West / Long approach
// B: East / Short approach
// ============================================================

// Outer boundaries
wall(-23, 0, 2, 48, 7);
wall(23, 0, 2, 48, 7);
wall(0, 23, 44, 2, 7);
wall(0, -23, 44, 2, 7);

// ------------------------------------------------------------
// A SITE - WEST
// Larger site with multiple cover positions.
// ------------------------------------------------------------

// A site outer cover
wall(-20, -9, 2, 12, 5);
wall(-14, -15, 10, 2, 5);
wall(-9, -9, 2, 8, 4);
wall(-16, -3, 8, 2, 4);

// A site containers
wall(-15, -10, 4, 3, 3);
wall(-18, -8, 2, 4, 2.5);
wall(-12, -7, 2, 4, 2.5);
wall(-15, -5, 4, 2, 2.5);

// A site back cover
wall(-19, -14, 3, 2, 3);
wall(-11, -13, 2, 3, 3);

// A site approach from A Long
wall(-19, 0, 2, 8, 5);
wall(-15, 4, 6, 2, 4);
wall(-12, 8, 2, 8, 4);
wall(-17, 10, 6, 2, 3);

// A Long cover
wall(-20, 6, 2, 4, 3);
wall(-17, 14, 4, 2, 3);
wall(-14, 17, 2, 4, 2.5);

// A Short / connector
wall(-7, -5, 2, 8, 4);
wall(-6, -11, 4, 2, 3);
wall(-5, -1, 4, 2, 2.5);

// ------------------------------------------------------------
// MID
// Central area connecting both sides.
// ------------------------------------------------------------

// Mid central cover
wall(-2, 1, 3, 3, 3);
wall(3, -2, 3, 3, 3);
wall(0, -7, 5, 2, 3);
wall(0, 7, 5, 2, 3);

// Mid side cover
wall(-5, 5, 2, 4, 2.5);
wall(6, 1, 2, 5, 3);
wall(-4, -10, 2, 3, 2.5);
wall(5, -10, 2, 3, 2.5);

// Mid connector walls
wall(-8, 0, 2, 8, 4);
wall(8, 0, 2, 8, 4);

// Mid upper passage cover
wall(-4, 13, 4, 2, 3);
wall(4, 13, 4, 2, 3);

// ------------------------------------------------------------
// B SITE - EAST
// Smaller and more compact than A.
// ------------------------------------------------------------

// B site outer structure
wall(20, 5, 2, 12, 5);
wall(14, 12, 10, 2, 5);
wall(9, 6, 2, 10, 4);
wall(16, -1, 8, 2, 4);

// B site cover
wall(14, 5, 4, 3, 3);
wall(18, 7, 2, 4, 2.5);
wall(12, 8, 2, 3, 2.5);
wall(15, 2, 4, 2, 2.5);

// B site back cover
wall(19, 11, 3, 2, 3);
wall(11, 11, 2, 3, 3);

// B Main approach
wall(20, 16, 4, 2, 3);
wall(15, 18, 2, 4, 3);
wall(10, 16, 4, 2, 3);

// B Main cover
wall(18, 19, 2, 3, 2.5);
wall(11, 19, 3, 2, 2.5);

// B Short connector
wall(8, 5, 2, 5, 4);
wall(7, -2, 4, 2, 3);
wall(11, -5, 2, 4, 3);

// ------------------------------------------------------------
// CT SIDE
// Defensive positions and rotation routes.
// ------------------------------------------------------------

// CT spawn cover
wall(-4, -20, 5, 2, 3);
wall(5, -20, 5, 2, 3);

// CT defensive structures
wall(-10, -19, 2, 4, 3);
wall(10, -19, 2, 4, 3);

// CT A connector
wall(-15, -19, 4, 2, 3);
wall(-8, -16, 3, 2, 3);

// CT B connector
wall(14, -19, 4, 2, 3);
wall(8, -16, 3, 2, 3);

// CT mid connector
wall(0, -16, 5, 2, 3);

// ------------------------------------------------------------
// T SIDE
// Spawn cover and initial route separation.
// ------------------------------------------------------------

wall(-5, 20, 4, 2, 3);
wall(5, 20, 4, 2, 3);

wall(-9, 17, 2, 4, 3);
wall(9, 17, 2, 4, 3);

wall(-3, 15, 2, 3, 2.5);
wall(3, 15, 2, 3, 2.5);

// Additional small cover
wall(-1, 10, 2, 2, 1.15);
wall(2, 4, 2, 2, 1.15);
wall(-3, -3, 2, 2, 2.5);
wall(3, 9, 2, 2, 2.5);

// ============================================================
// MAP INFORMATION
// ============================================================

export const mapInfo = {
  sites: [
    { x: -15, z: -9, half: 3 }, // A
    { x: 15, z: 5, half: 3 },   // B
  ],
  tSpawn: { x: 0, z: 20 },
  ctSpawn: { x: 0, z: -20 },
};

export function area(x: number, z: number) {
  const u = Math.abs(x);
  const side = x < 0 ? "A " : "B ";

  if (z > 17 && u < 7) return "T SPAWN";
  if (z < -17 && u < 7) return "CT SPAWN";

  // Sites
  if (x < -10 && z >= -13 && z <= -5) return "A SITE";
  if (x > 10 && z >= 2 && z <= 10) return "B SITE";

  // Mid
  if (u < 4 && z > -13 && z < 14) return "MID";

  // Long routes
  if (x < -17 && z > -5 && z < 17) return "A LONG";
  if (x > 17 && z > 10 && z < 21) return "B MAIN";

  // Connectors
  if (x < -7 && x > -12 && z > -12 && z < 3) return "A SHORT";
  if (x > 7 && x < 12 && z > -5 && z < 5) return "B SHORT";

  // CT-side areas
  if (z <= -15) return side + "HEAVEN";
  if (z <= -12) return side + "LINK";

  if (z < -3) return side + "SHORT";
  if (z > 10) return side + "MAIN";

  return side + "MAIN";
}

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

// Side collisions and landings must use exactly the same footprint.
// Only the highest top supports us.
function wallTop(x: number, z: number, r: number) {
  let top = 0;

  for (const b of walls) {
    if (b.h > top && overlaps(b, x, z, r)) {
      top = b.h;
    }
  }

  return top;
}

export function floorAt(x: number, z: number) {
  return Math.max(wallTop(x, z, actorRadius), terrainHeight(x, z));
}

function terrainHeight(x: number, z: number) {
  const u = Math.abs(x);

  if (
    Math.abs(z + 17) >= 2 + actorRadius ||
    u <= 6 ||
    u >= 21.6
  ) {
    return 0;
  }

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
    if (
      ray(
        x, y, z, dx, dy, dz,
        14 * side, 1.2, -17, 8, 1.2, 2,
      ) === Infinity
    ) {
      continue;
    }

    t = Math.min(
      t,
      ray(
        x, y, z, dx, dy, dz,
        15 * side, 1.2, -17, 3, 1.2, 2,
      ),
    );

    for (const b of platforms) {
      t = Math.min(
        t,
        ray(
          x, y, z, dx, dy, dz,
          b.x * side, b.h / 2, -17,
          b.w / 2, b.h / 2, 2,
        ),
      );
    }

    const entry = ray(
      x, y, z, dx, dy, dz,
      9 * side, 1.2, -17, 3, 1.2, 2,
    );

    if (!Number.isFinite(entry)) continue;

    const above = y - 0.4 * (side * x - 6);
    const slope = dy - 0.4 * side * dx;

    if (above + slope * entry <= 0) {
      t = Math.min(t, entry);
    } else if (slope < 0) {
      const k = -above / slope;
      const u = side * (x + k * dx);

      if (
        u >= 6 &&
        u <= 12 &&
        Math.abs(z + k * dz + 17) <= 2
      ) {
        t = Math.min(t, k);
      }
    }
  }

  return t;
}

export function blocked(
  x: number,
  z: number,
  y = 0,
  r = actorRadius,
) {
  return wallTop(x, z, r) > y;
}

// Steps can be climbed from below.
// Vertical wall faces require clearing the top.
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

  for (let i = 0; i < walls.length; i++) {
    const b = walls[i];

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

// One shared next-hop table for all destinations on a metre grid.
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

      const nearBack =
        z < -13 ||
        lookZ < -13;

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