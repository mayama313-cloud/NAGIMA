export const walls: {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  material: Material;
}[] = [];

// ============================================================
// 壁の材質（貫通の調整はここ）
//   depth: 貫通力1.0の銃が抜ける限界の厚さ(m)。0なら絶対に抜けない
//   keep : 抜けた弾に残る威力の倍率
// ============================================================
export type Material = { depth: number; keep: number; chip: number }; // chip: 破片の色
export const materials = {
  wood: { depth: 4, keep: 0.9, chip: 0xc99a5b }, // もろい：低い箱
  metal: { depth: 1.6, keep: 0.7, chip: 0xaab7bb }, // 普通：高い遮蔽物
  concrete: { depth: 0.35, keep: 0.5, chip: 0xd8cfc0 }, // 固い：建物の壁（角だけ抜ける）
  solid: { depth: 0, keep: 0, chip: 0xd8cfc0 }, // 抜けない：外周
} satisfies Record<string, Material>;
type MaterialName = keyof typeof materials;

const materialByChar: Record<string, MaterialName> = { "#": "concrete", H: "metal", o: "wood" };

// 特定の場所だけ材質を変える [左列, 右列, 上行, 下行, 材質]（下の layout の列と行）
// 例: [21, 26, 14, 14, "wood"]
const materialOverrides: [number, number, number, number, MaterialName][] = [];

function materialAt(c: number, r: number): MaterialName {
  const o = materialOverrides.find((v) => c >= v[0] && c <= v[1] && r >= v[2] && r <= v[3]);
  return o ? o[4] : materialByChar[layout[r][c]];
}

// ============================================================
// マップ（1文字 = 1m四方。上が北 = CT側、左がA側）
//   #  建物の壁（高さ4.2）
//   H  高い遮蔽物（高さ3.2、乗れない）
//   o  低い箱（高さ1.1、ジャンプ＋頂点しゃがみで乗れる）
//   .  床
// 形を変える時は、この44行×44文字だけを書き換える。
// 通路は幅3マス以上、スポーンの前後の行は空けておく。
// ============================================================
export const layout = [
  "############################################",
  "################............################",
  "########.............................#######",
  "########...........HH................#######",
  "########.............................#######",
  "########....####............#####....#######",
  "##............###....############....#######",
  "##.........HH.###....##########...........##",
  "##...HH....HH.###....##########.......HH..##",
  "##...HH.......###........#....#..HH...HH..##",
  "##..............H........#..H.#..HH.......##",
  "##..............H.....H.....H.............##",
  "##........oo..........H...................##",
  "##........oo..######..H..............oo...##",
  "##..o.........######.................oo...##",
  "##............######.....######..o........##",
  "##............###..........####...........##",
  "###.....##....###.H........####...........##",
  "###.....##....###.H.....oo.#########.....###",
  "###.....##....###.......oo.#########.....###",
  "###...HH##.................#########...oo###",
  "###...HH##..........HH.....#########.....###",
  "###.....##..........HH.....#########.....###",
  "###oo...#########........................###",
  "###.....#########...................HH...###",
  "###.....#########...................HH...###",
  "###.....#########..........#########.....###",
  "###.....#########..........#########.....###",
  "###.........#####....###########.........###",
  "###.........#####....###########.........###",
  "###.........#####....###########.........###",
  "###.........#####..........#####.........###",
  "###.........#####..........#####.........###",
  "###.........#####..........#####.........###",
  "########....##########.....#####....########",
  "########....##########.....#####....########",
  "########....##########.....#####....########",
  "########....##########.....#####....########",
  "########............................########",
  "########............................########",
  "########................H...........########",
  "########............................########",
  "###############..............###############",
  "############################################",
];

const heightsByChar: Record<string, number> = { "#": 4.2, H: 3.2, o: 1.1 };

// 同じ文字が並ぶ部分を、できるだけ大きな長方形にまとめて壁にする
function buildWalls() {
  const used = layout.map((row) => Array.from(row, () => false));
  for (let r = 0; r < 44; r++)
    for (let c = 0; c < 44; c++) {
      const ch = layout[r][c];
      if (!heightsByChar[ch] || used[r][c]) continue;
      let w = 1,
        d = 1;
      const material = materialAt(c, r),
        same = (col: number, row: number) =>
          layout[row][col] === ch && !used[row][col] && materialAt(col, row) === material;
      while (c + w < 44 && same(c + w, r)) w++;
      while (
        r + d < 44 &&
        Array.from({ length: w }, (_, k) => k).every(
          (k) => same(c + k, r + d),
        )
      ) d++;
      for (let i = 0; i < d; i++) for (let k = 0; k < w; k++) used[r + i][c + k] = true;
      walls.push({ x: c - 22 + w / 2, z: r - 22 + d / 2, w, d, h: heightsByChar[ch], material: materials[material] });
    }
  // 外周
  for (const s of [-1, 1]) {
    walls.push({ x: 22.75 * s, z: 0, w: 1.5, d: 47, h: 6.5, material: materials.solid });
    walls.push({ x: 0, z: 22.75 * s, w: 44, d: 1.5, h: 6.5, material: materials.solid });
  }
}
buildWalls();

// ============================================================
// MAP INFORMATION
// ============================================================

export const mapInfo = {
  sites: [
    { x: -14, z: -11, half: 3 }, // A
    { x: 14, z: -10, half: 3 }, // B
  ],
  tSpawn: { x: 0, z: 19.5 },
  ctSpawn: { x: 0, z: -19.5 },
  // デスマッチや手がかりがない時の巡回地点
  patrol: [
    [-14, -11], [14, -10], [-17, -3], [16, -4], [0, 2],
    [-2, -10], [-10, -19], [10, -19], [-13, 9], [12, 9],
  ],
  // 画面に出す場所の名前 [名前, 左列, 右列, 上行, 下行]（先に書いた方を優先）
  zones: [
    ["CT SPAWN", 16, 27, 0, 5], ["T SPAWN", 15, 28, 38, 43],
    ["A SITE", 2, 13, 6, 16], ["B SITE", 31, 41, 7, 17],
    ["A LINK", 13, 20, 9, 12], ["MARKET", 24, 31, 8, 15],
    ["CT A", 7, 15, 0, 6], ["CT B", 27, 37, 0, 7],
    ["A SHORT", 8, 16, 16, 23], ["B CONNECT", 27, 35, 22, 26],
    ["A MAIN", 0, 15, 16, 43], ["B MAIN", 28, 43, 16, 43],
  ] as [string, number, number, number, number][],
};

export function area(x: number, z: number) {
  const c = Math.floor(x + 22),
    r = Math.floor(z + 22),
    zone = mapInfo.zones.find((v) => c >= v[1] && c <= v[2] && r >= v[3] && r <= v[4]);
  return zone ? zone[0] : "MID";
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

// 投げもの用：半径rで見た地面や壁の上面
export const topAt = wallTop;

// 足元の高さ。箱の上にいる時は、その箱の高さになる
export function floorAt(x: number, z: number) {
  return wallTop(x, z, actorRadius);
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
// PENETRATION
// ============================================================

// 弾で削れた穴（球の範囲は壁の厚さに数えない）
type Hole = { x: number; y: number; z: number; r: number };
const holes: Hole[] = [];
export function clearHoles() {
  holes.length = 0;
}
export function addHole(x: number, y: number, z: number, r: number) {
  const near = holes.find((h) => Math.hypot(h.x - x, h.y - y, h.z - z) < h.r);
  if (near) near.r = Math.min(0.22, near.r + r * 0.25); // 同じ所を撃つと少しずつ広がる
  else {
    if (holes.length >= 256) holes.shift();
    holes.push({ x, y, z, r });
  }
}

// 線が壁の中にいる区間 [入る距離, 出る距離]
function span(b: (typeof walls)[number], x: number, y: number, z: number,
  dx: number, dy: number, dz: number): [number, number] {
  const a = (b.x - b.w / 2 - x) / (dx || 1e-10),
    c = (b.x + b.w / 2 - x) / (dx || 1e-10),
    e = (0 - y) / (dy || 1e-10),
    f = (b.h - y) / (dy || 1e-10),
    g = (b.z - b.d / 2 - z) / (dz || 1e-10),
    h = (b.z + b.d / 2 - z) / (dz || 1e-10);
  return [
    Math.max(0, Math.min(a, c), Math.min(e, f), Math.min(g, h)),
    Math.min(Math.max(a, c), Math.max(e, f), Math.max(g, h)),
  ];
}

// 区間 [from, to] から、穴を通る部分を除いた残り
function solidPieces(from: number, to: number, x: number, y: number, z: number,
  dx: number, dy: number, dz: number) {
  let pieces: [number, number][] = to > from ? [[from, to]] : [];
  for (const h of holes) {
    const t = (h.x - x) * dx + (h.y - y) * dy + (h.z - z) * dz,
      miss = (x + dx * t - h.x) ** 2 + (y + dy * t - h.y) ** 2 + (z + dz * t - h.z) ** 2;
    if (miss >= h.r * h.r) continue;
    const half = Math.sqrt(h.r * h.r - miss);
    pieces = pieces.flatMap(([a, b]) =>
      ([[a, Math.min(b, t - half)], [Math.max(a, t + half), b]] as [number, number][])
        .filter(([u, v]) => v > u));
  }
  return pieces;
}

export type Surface = {
  dist: number;
  nx: number;
  ny: number;
  nz: number;
  kind: 0 | 1 | 2; // 0=跡だけ, 1=貫通の入口, 2=貫通の出口
  chip: number;
  wallHeight: number;
};

// 弾が distance(m) 先まで届く時の威力の倍率、止まる距離、当たった壁の面。(dx, dy, dz) は長さ1。
// 倍率 = 材質の残存率 × 銃の貫通力 × (1 - 通過した厚さ / 抜ける限界)
// 限界 = 材質の depth × 銃の貫通力。複数の壁は、使った割合を足していく
export function penetrate(
  x: number, y: number, z: number,
  dx: number, dy: number, dz: number,
  gunPower: number,
  distance = Infinity,
) {
  type Part = { from: number; to: number; wall: (typeof walls)[number] };
  const parts: Part[] = [];
  for (const wall of walls) {
    const [from, to] = span(wall, x, y, z, dx, dy, dz);
    if (to > from) parts.push({ from, to, wall });
  }
  parts.sort((u, v) => u.from - v.from);
  // つながっている壁は、ひとかたまりとして扱う
  const bodies: Part[][] = [];
  for (const part of parts) {
    const last = bodies[bodies.length - 1];
    if (last && part.from <= last[last.length - 1].to + 1e-6) last.push(part);
    else bodies.push([part]);
  }
  const surfaces: Surface[] = [];
  const mark = (dist: number, wall: (typeof walls)[number], kind: 0 | 1 | 2) => {
    const py = y + dy * dist;
    if (dist <= 0 || py < 0.01) return;
    const ox = (x + dx * dist - wall.x) / (wall.w / 2),
      oz = (z + dz * dist - wall.z) / (wall.d / 2),
      top = Math.abs(py - wall.h) < 1e-4,
      alongX = !top && Math.abs(Math.abs(ox) - 1) * wall.w < Math.abs(Math.abs(oz) - 1) * wall.d;
    surfaces.push({
      dist,
      nx: alongX ? Math.sign(ox) : 0,
      ny: top ? 1 : 0,
      nz: !top && !alongX ? Math.sign(oz) : 0,
      kind,
      chip: wall.material.chip,
      wallHeight: wall.h,
    });
  };
  let used = 0,
    keep = 1,
    through = false; // 的までの間に壁を抜けたか
  for (const body of bodies) {
    const first = body[0],
      last = body[body.length - 1];
    if (first.from >= distance) break;
    for (const { from, to, wall } of body) {
      if (from >= distance) break;
      const limit = wall.material.depth * gunPower;
      const stop = (dist: number) => {
        mark(first.from, first.wall, 0);
        return { scale: 0, end: dist, surfaces, through: false };
      };
      if (limit <= 0) return stop(from);
      for (const [a, b] of solidPieces(from, Math.min(to, distance), x, y, z, dx, dy, dz)) {
        if (used + (b - a) / limit >= 1) return stop(a + (1 - used) * limit);
        used += (b - a) / limit;
      }
      keep = Math.min(keep, wall.material.keep * gunPower);
    }
    through = true;
    mark(first.from, first.wall, 1);
    if (last.to <= distance) mark(last.to, last.wall, 2);
  }
  return { scale: keep * (1 - used), end: Infinity, surfaces, through };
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