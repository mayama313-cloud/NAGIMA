// ミッドナイトのとある中学校（校舎は64×16m、3階建て＋屋上）。
// 当たり判定と経路は、64×64の格子に4階分を16行ずつ並べた「帯の座標」で扱う
// （上から 屋上 / 3階 / 2階 / 1階。各帯の中では北が上、廊下が下）。
// 描画・弾・視線・音は、帯を真上に積み重ねた校舎の座標（lift）で扱う。
// 階段は実際の坂で、踊り場の中央を越えると隣の帯へ移る。積み重ねた空間では同じ場所なので切れ目はない。
export const FLOOR = 3.5, CEILING = 3, BAND = 16;
const STAIR = FLOOR / 2; // 踊り場の高さ
const N = 64;
export type Point = { x: number; y: number; z: number };

export const bandOfZ = (z: number) => Math.max(0, Math.min(3, 3 - Math.floor((z + 32) / BAND)));
export const bandRow = (k: number) => (3 - k) * BAND + 1; // 帯 k の教室の最初の行（k=0 が1階）
export const lift = (x: number, y: number, z: number): Point => {
  const k = bandOfZ(z);
  return { x, y: y + k * FLOOR, z: z + k * BAND - 23 };
};
// p を from がいる帯の座標で表す。同じ階ならそのまま
export function nearBand<P extends Point>(from: { z: number }, p: P): Point {
  const d = bandOfZ(p.z) - bandOfZ(from.z);
  return d ? { x: p.x, y: p.y + d * FLOOR, z: p.z + d * BAND } : p;
}

// ---- 階段（折り返し階段） ----
// [左の列, 下の階]。幅3マス：左の坂を北へ上って踊り場、右の坂を南へ上って上の階に着く
export const stairs = [[12, 0], [44, 0], [2, 1], [56, 1], [12, 2], [44, 2]].map(([c, k]) => ({ c, k }));
// 階段室の中の位置。u は左端からの列、v は教室の最初の行からの行（2〜4が踊り場、4〜8が坂）
export function inStair(x: number, z: number, entrance = false) {
  const k = bandOfZ(z), v = z + 32 - bandRow(k);
  if (v < 2 || v >= (entrance ? 9 : 8)) return undefined;
  for (const s of stairs) {
    const u = x + 32 - s.c;
    if (u >= 0 && u < 3 && (k === s.k || k === s.k + 1)) return { s, k, u, v };
  }
  return undefined;
}
export function stairGround(x: number, z: number) {
  const at = inStair(x, z);
  if (!at) return 0;
  const { s, k, u, v } = at, t = v < 4 ? 1 : (8 - v) / 4;
  if (k === s.k) return v < 4 || u < 1 ? STAIR * t : 0;
  if (v < 4) return -STAIR;
  return u >= 2 ? -STAIR * t : u < 1 ? STAIR * t - FLOOR : 0;
}
// 踊り場の中央を越えた物を隣の帯へ移す。移った時は帯の差（±1）を返す
export function climb(o: Point) {
  const at = inStair(o.x, o.z);
  if (!at) return 0;
  const { s, k, u, v } = at;
  const shift = k === s.k
    ? (v < 4 && u >= 2.03) || o.y > FLOOR ? 1 : 0
    : (v < 4 && u < 1.97) || (u < 1 && o.y < -0.3) ? -1 : 0;
  if (shift) {
    o.z -= shift * BAND;
    o.y -= shift * FLOOR;
  }
  return shift;
}
// 上に床（天井）があるか。屋上と、上りの階段の吹き抜けにはない
export function covered(x: number, z: number) {
  const at = inStair(x, z);
  return bandOfZ(z) < 3 && !(at && at.s.k === at.k);
}

// ---- 間取り ----
const g = Array.from({ length: N }, () => Array<string>(N).fill("#"));
const fill = (ch: string, c1: number, c2: number, r1: number, r2: number) => {
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) g[r][c] = ch;
};
const at = (c: number, r: number) => ({ x: c - 31.5, z: r - 31.5 });
const floors = { roof: bandRow(3), f3: bandRow(2), f2: bandRow(1), f1: bandRow(0) };

// 扉の出入口 [中心x, 中心z, 幅, 奥行]。slide は引き戸（dir の向きに滑る）、swing は開き戸
export const schoolDoors: [number, number, number, number][] = [];
export const doorKinds: { kind: "slide" | "swing"; dir: number }[] = [];
function door(c1: number, c2: number, r1: number, r2: number, kind: "slide" | "swing", dir = -1) {
  fill(".", c1, c2, r1, r2);
  schoolDoors.push([(c1 + c2) / 2 - 31.5, (r1 + r2) / 2 - 31.5, c2 - c1 + 1, r2 - r1 + 1]);
  doorKinds.push({ kind, dir });
}

export type RoomType = "class" | "science" | "prep" | "music";
export const rooms: { name: string; k: number; c1: number; c2: number; type: RoomType }[] = [
  { name: "2年C組", k: 2, c1: 18, c2: 27, type: "class" },
  { name: "3年B組", k: 2, c1: 30, c2: 40, type: "class" },
  { name: "1年A組", k: 1, c1: 16, c2: 23, type: "class" },
  { name: "理科室", k: 1, c1: 26, c2: 35, type: "science" },
  { name: "理科準備室", k: 1, c1: 37, c2: 42, type: "prep" },
  { name: "音楽室", k: 0, c1: 48, c2: 62, type: "music" },
];

fill(".", 1, 62, floors.roof, floors.roof + 12); // 屋上
fill("H", 20, 23, 4, 7); fill("H", 38, 41, 4, 7); fill("o", 28, 29, 8, 8); fill("Z", 33, 34, 3, 4);
for (const b of [floors.f3, floors.f2, floors.f1]) fill(".", 1, 62, b + 9, b + 12); // 廊下

for (const room of rooms) {
  const { c1, c2, type } = room, b = bandRow(room.k), kind = type === "music" ? "swing" : "slide";
  fill(".", c1, c2, b, b + 7);
  door(c1 + 1, c1 + 2, b + 8, b + 8, kind, type === "prep" ? 1 : -1); // 準備室は理科室の戸と逆側へ引く
  if (c2 - c1 > 6) door(c2 - 2, c2 - 1, b + 8, b + 8, kind, 1);
  if (type === "class") {
    // 黒板は東の壁。机は西のロッカーと教卓の間に、通路を1マス空けて並べる
    for (let r = b + 2; r <= b + 6; r += 2) for (let c = c1 + 2; c <= c2 - 2; c += 2) g[r][c] = "d";
    fill("t", c2 - 1, c2 - 1, b + 3, b + 3);
    fill("V", c1, c1, b + 1, b + 6);
    g[b + 7][c1] = "Z";
  } else if (type === "science") {
    for (const r of [b + 2, b + 5]) for (const c of [c1 + 2, c1 + 6]) fill("L", c, c + 1, r, r);
    // 東の連絡扉を空け、西の黒板側に教卓と標本棚を置く。
    g[b + 3][c1 + 1] = "t";
    g[b][c1] = g[b + 7][c1] = "D";
  } else if (type === "prep") {
    fill("F", c1 + 1, c1 + 2, b, b); // ドラフトチャンバー
    fill("G", c2, c2, b + 2, b + 3);
    fill("G", c2, c2, b + 5, b + 6);
  } else {
    fill("A", 58, 60, b + 2, b + 3); // グランドピアノ
    for (const c of [51, 54]) fill("m", c, c, b + 4, b + 5);
  }
}
door(36, 36, floors.f2 + 3, floors.f2 + 4, "swing"); // 理科室と準備室の間
fill(".", 1, 9, floors.f1, floors.f1 + 8); // 昇降口（下駄箱）
for (const c of [3, 6]) fill("M", c, c, floors.f1 + 2, floors.f1 + 6);
// 廊下の手洗い場
export const sinkColumns = [30, 48, 22];
sinkColumns.forEach((c, k) => fill("w", c, c + 3, bandRow(k) + 12, bandRow(k) + 12));

for (const { c, k } of stairs) {
  const b = bandRow(k), u = bandRow(k + 1);
  // 下の階：左が上りの坂、中央は仕切り壁、右は折り返しの階段の下
  fill(".", c, c + 2, b + 2, b + 3);
  fill(".", c, c, b + 4, b + 7);
  fill("#", c + 1, c + 1, b + 4, b + 7);
  fill("U", c + 2, c + 2, b + 4, b + 7);
  fill(".", c, c + 2, b + 8, b + 8);
  // 上の階：右が下から上ってくる坂、左は手すりで囲った吹き抜け
  fill("#", c - 1, c + 3, u, u + 1);
  fill("#", c - 1, c - 1, u, u + 7);
  fill("#", c + 3, c + 3, u, u + 7);
  fill(".", c, c + 2, u + 2, u + 3);
  fill("R", c, c, u + 4, u + 7);
  fill("#", c + 1, c + 1, u + 4, u + 7);
  fill(".", c + 2, c + 2, u + 4, u + 7);
  fill(".", c, c + 2, u + 8, u + 8);
}

export const schoolLayout = g.map((row) => row.join(""));

// 折り返しの階段の下（'U'）。下の階からは斜めの天井に見え、弾もこの形で止まる
export const schoolSlices = stairs.flatMap(({ c, k }) =>
  Array.from({ length: 8 }, (_, i) => ({
    x: c + 2.5 - 32, z: bandRow(k) - 32 + 4.25 + i * 0.5, w: 1, d: 0.5,
    h: STAIR + (STAIR * (i + 0.5)) / 8 - 0.25,
  })));

// ---- 射線だけが当たる物（床・坂・踊り場・扉の上の欄間）。帯ごと ----
export type Slab = { x: number; z: number; w: number; d: number; y0: number; h: number };
export const slabs: Slab[][] = [[], [], [], []];
// 上の階の床。吹き抜け以外をまとめた長方形にする
for (let k = 0; k < 3; k++) {
  const z0 = bandRow(k) - 33;
  const used = Array.from({ length: BAND }, () => Array<boolean>(N).fill(false));
  const free = (c: number, r: number) => !used[r][c] && covered(c - 31.5, z0 + r + 0.5);
  for (let r = 0; r < BAND; r++)
    for (let c = 0; c < N; c++) {
      if (!free(c, r)) continue;
      let w = 1, d = 1;
      while (c + w < N && free(c + w, r)) w++;
      while (r + d < BAND && Array.from({ length: w }, (_, i) => free(c + i, r + d)).every(Boolean)) d++;
      for (let j = r; j < r + d; j++) used[j].fill(true, c, c + w);
      slabs[k].push({ x: c - 32 + w / 2, z: z0 + r + d / 2, w, d, y0: CEILING, h: FLOOR });
    }
}
for (const { c, k } of stairs) {
  const z0 = bandRow(k) - 32;
  for (let i = 0; i < 8; i++) {
    const top = (STAIR * (8 - (4.25 + i * 0.5))) / 4;
    slabs[k].push({ x: c + 0.5 - 32, z: z0 + 4.25 + i * 0.5, w: 1, d: 0.5, y0: Math.max(0, top - 0.3), h: top });
  }
  slabs[k].push({ x: c + 1.5 - 32, z: z0 + 3, w: 3, d: 2, y0: STAIR - 0.3, h: STAIR });
}
slabs[0].push({ x: 0, z: 24, w: 64, d: 16, y0: -1, h: 0 }); // 1階の地面
export const DOOR_HEIGHT = 2.3;
for (const [x, z, w, d] of schoolDoors) slabs[bandOfZ(z)].push({ x, z, w, d, y0: DOOR_HEIGHT, h: FLOOR });

// ---- 扉の動き。見た目と当たり判定は同じ板の位置を使う ----
export type Leaf = { x: number; z: number; ux: number; uz: number; len: number };
export function doorLeaves(i: number, p: number): Leaf[] {
  const [x, z, w, d] = schoolDoors[i], { kind, dir } = doorKinds[i], e = p * p * (3 - 2 * p);
  if (kind === "slide") return [{ x: x + dir * e * (w - 0.1), z: z + d / 2 + 0.07, ux: 1, uz: 0, len: w }];
  // 両開き。180度まで開いて壁にぴったり沿わせる（通り道をふさがない）
  const a = e * Math.PI, cos = Math.cos(a), sin = Math.sin(a), half = Math.max(w, d) / 2;
  return [-1, 1].map((side) => {
    const across = w >= d;
    const ux = across ? -side * cos : sin, uz = across ? sin : -side * cos;
    const hx = across ? x + side * half : x + w / 2 + 0.07, hz = across ? z + d / 2 + 0.07 : z + side * half;
    return { x: hx + (ux * half) / 2, z: hz + (uz * half) / 2, ux, uz, len: half };
  });
}
export function doorBoxes(i: number, p: number) {
  return doorLeaves(i, p).flatMap((l) => {
    const n = Math.abs(l.ux) < 0.01 || Math.abs(l.uz) < 0.01 ? 1 : 5, step = l.len / n;
    return Array.from({ length: n }, (_, j) => {
      const o = (j + 0.5) * step - l.len / 2;
      return {
        x: l.x + l.ux * o, z: l.z + l.uz * o,
        w: Math.max(0.12, Math.abs(l.ux) * step), d: Math.max(0.12, Math.abs(l.uz) * step),
      };
    });
  });
}

// ---- 経路。踊り場は帯をまたいでつながる ----
export const navLinks = new Map<number, number[]>();
export const navBlocked = new Set<number>(); // 隣の帯と同じ場所になるマス
export const stairCells = new Set<number>();
for (const { c, k } of stairs) {
  const b = bandRow(k), u = bandRow(k + 1);
  for (const r of [2, 3]) {
    const low = c + 1 + (b + r) * N, high = c + 2 + (u + r) * N;
    navLinks.set(low, [high]);
    navLinks.set(high, [low]);
    navBlocked.add(c + 2 + (b + r) * N);
    navBlocked.add(c + (u + r) * N);
    navBlocked.add(c + 1 + (u + r) * N);
  }
  for (const row of [b, u])
    for (let r = 2; r <= 8; r++) for (let i = 0; i < 3; i++) stairCells.add(c + i + (row + r) * N);
}

// 足音と演出で使う床の種類
export function surfaceAt(x: number, z: number) {
  if (inStair(x, z)) return "stair";
  const k = bandOfZ(z), row = z + 32 - bandRow(k);
  if (k === 3) return "concrete";
  if (k === 0 && x + 32 < 10 && row < 9) return "entrance";
  return row < 8 ? "wood" : "lino";
}

export const schoolInfo = {
  sites: [
    { ...at(55.5, 53), half: 3.5 }, // A：音楽室
    { ...at(39.5, 36.5), half: 2.8 }, // B：理科の実験部屋
    { ...at(30, 6), half: 4 }, // C：屋上
  ],
  tSpawn: at(5, 59),
  ctSpawn: at(30, 43), // 作戦計算の基準（2階の廊下）
  tSpawns: [at(2, 57), at(5, 57), at(8, 57), at(4, 60), at(7, 60)],
  // 屋上、音楽室、1年A組、2年C組、3年B組
  ctSpawns: [at(25, 9), at(52, 54), at(19, 38), at(22, 22), at(35, 22)],
  patrol: [
    [23.5, 21.5], [8, 5], [-1.5, -25.5], [-9, 3], [-9.5, -3.5], [3.5, -3.5], [-10, 28], [15, 28], [-6, 12], [12, -4],
  ],
  zones: [
    ...stairs.flatMap(({ c, k }): [string, number, number, number, number][] => [k, k + 1].map((f) =>
      ["階段", c, c + 2, bandRow(f) + 2, bandRow(f) + 7])),
    ["屋上", 0, 63, 0, 14], ["2年C組", 18, 27, 17, 24], ["3年B組", 30, 40, 17, 24], ["3階廊下", 0, 63, 15, 30],
    ["1年A組", 16, 23, 33, 40], ["理科室", 26, 35, 33, 40], ["理科準備室", 36, 42, 33, 40], ["2階廊下", 0, 63, 31, 46],
    ["音楽室", 48, 62, 49, 56], ["昇降口", 0, 9, 47, 63], ["1階廊下", 0, 63, 47, 63],
  ] as [string, number, number, number, number][],
};
