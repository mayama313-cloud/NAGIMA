export { mapNames, mapStorageKey } from "./mapChoice.ts";
import {
  currentMap, ascentLayout, ascentInfo, sapporoLayout, sapporoInfo, okinawaLayout, okinawaInfo,
  schoolLayout, schoolInfo, schoolDoors, schoolSlices, slabs, stairGround, covered, nearBand, lift, bandOfZ,
  doorBoxes, navLinks, navBlocked, stairCells, FLOOR, CEILING, BAND, DOOR_HEIGHT,
  egyptLayout, egyptInfo, egyptHeights, egyptCrypt, inTunnel, onMidStairs, midStairs,
} from "./mapData.ts";
import { hospitalLayout, hospitalInfo } from "./hospital.ts";

export const mapId = currentMap();

export const walls: {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  material: Material;
  y0?: number; // 学校の床や欄間など、下が空いている物
  version?: number;
  carved?: boolean; // どこかが壊れている
  kind?: string; // layout の文字
  low?: number; // 見た目と弾・視線が当たる高さ。移動は h で止まる
}[] = [];

// ============================================================
// 壁の材質（貫通の調整はここ）
//   depth: 貫通力1.0の銃が抜ける限界の厚さ(m)。0なら絶対に抜けない
//   keep : 抜けた弾に残る威力の倍率
// ============================================================
// chip: 破片の色, soft: 弾での削れやすさ, blast: フラグで吹き飛ぶ半径(m)
export type Material = { depth: number; keep: number; chip: number; soft: number; blast: number; fragile?: boolean; armored?: boolean };
const materialList = {
  wood: { depth: 4, keep: 0.9, chip: 0xc99a5b, soft: 0.9, blast: 2.7 }, // もろい：低い箱
  metal: { depth: 1.6, keep: 0.7, chip: 0xaab7bb, soft: 0.55, blast: 2.1 }, // 普通：高い遮蔽物
  concrete: { depth: 0.35, keep: 0.5, chip: 0xd8cfc0, soft: 0.35, blast: 1.8 }, // 固い：建物の壁（角だけ抜ける）
  solid: { depth: 0.2, keep: 0.2, chip: 0xd8cfc0, soft: 0.1, blast: 0 }, // 抜けない：外周
  // 車と給油所：弾は抜けず削れない。爆風で表面が少しだけ欠ける
  // soft を 0 にすると爆風でも削れなくなるので、実質 0 の値にする
  armor: { depth: 0.2, keep: 0.2, chip: 0xaab7bb, soft: 1e-9, blast: 0.6, armored: true },
  // 学校の床（階をまたぐ弾は強い銃だけ抜ける）と、薄い扉
  floor: { depth: 1, keep: 0.6, chip: 0xb8b0a0, soft: 0, blast: 0 },
  door: { depth: 1.2, keep: 0.8, chip: 0xc99a5b, soft: 0, blast: 0 },
} satisfies Record<string, Material>;
type MaterialName = keyof typeof materialList;
// どの素材も Material 型にそろえる（armored などの省略できる項目を読めるようにする）
export const materials: Record<MaterialName, Material> = materialList;

const materialByChar: Record<string, MaterialName> = { "#": "solid", H: "metal", M: "wood", o: "wood", C: "armor", c: "armor", P: "armor", "|": "armor", T: "wood", Q: "wood",
  p: "concrete", I: "solid", s: "metal", J: "wood", k: "metal", b: "metal", S: "solid", K: "solid", q: "concrete", "^": "solid",
  // 学校の家具と階段
  d: "wood", t: "wood", L: "wood", V: "wood", A: "wood", m: "wood", Z: "metal", G: "metal", D: "wood", F: "metal", w: "concrete", R: "solid", U: "solid" };

// 特定の場所だけ材質を変える [左列, 右列, 上行, 下行, 材質]（下の layout の列と行）
// 例: [21, 26, 14, 14, "wood"]
const materialOverrides: [number, number, number, number, MaterialName][] = [];

function materialAt(c: number, r: number): MaterialName {
  const o = mapId === "ascent" && materialOverrides.find((v) => c >= v[0] && c <= v[1] && r >= v[2] && r <= v[3]);
  return o ? o[4] : materialByChar[layout[r][c]];
}

// ============================================================
export const layout = mapId === "sapporo" ? sapporoLayout : mapId === "okinawa" ? okinawaLayout
  : mapId === "egypt" ? egyptLayout : mapId === "school" ? schoolLayout : mapId === "hospital" ? hospitalLayout : ascentLayout;
export const mapSize = layout.length;
const half = mapSize / 2;
const heightsByChar: Record<string, number> = { "#": 7, H: 3.3, M: 2.2, o: 1.1, C: 1.6, c: 1, P: 1.9, "|": 4.6, T: 2.4, ...egyptHeights };
// 学校は天井の高さに合わせる
const school = mapId === "school";
// 校舎の外壁と階段は学校専用の固定メッシュで描く。
const schoolStructure = { ...materials.solid, depth: 0, keep: 0, soft: 0 };
if (school) Object.assign(heightsByChar, { "#": FLOOR, H: 2.2, M: 1.9, o: 0.9, d: 0.75, t: 1, L: 0.9, V: 1, Z: 1.9, G: 1.9, D: 1.95, F: 2.2,
  A: 1.1, m: 0.75, w: 0.85, R: 1.3 });
let cryptState = false,
  cryptVersion = -1,
  cryptReady = false;

// 地面の高さ。サッポロだけ北（CT側）が高い
// 階段の幅と踊り場の端には体の半径を含め、坂の高さは足元の中心で測る。
// 横に降りる時も体が縁を離れるまで支えることで、側面へのめり込みを防ぐ。
function stairHeight(x: number, z: number, radius: number) {
  for (const [foot, top, end, z0, z1, h] of okinawaInfo.stairs) {
    if (z < z0 - radius || z >= z1 + radius ||
        x < Math.min(foot, end) - radius || x > Math.max(foot, end) + radius) continue;
    return h * Math.max(0, Math.min(1, (x - foot) / (top - foot)));
  }
  return 0;
}
export function groundAt(x: number, z: number, r = 0, y = Infinity) {
  if (school) return stairGround(x, z);
  if (mapId === "okinawa") return stairHeight(x, z, r);
  if (mapId === "egypt") {
    if (onMidStairs(x, z) && x - r >= midStairs[0] && x + r <= midStairs[1])
      return (-egyptCrypt.depth * (midStairs[3] - z)) / (midStairs[3] - midStairs[2]);
    if (y <= -0.25 && inTunnel(x, z)) {
      if (
        r &&
        !(inTunnel(x - r, z - r) && inTunnel(x + r, z - r) && inTunnel(x - r, z + r) && inTunnel(x + r, z + r))
      )
        return 0;
      if (!inCrypt(x, z) || x - r < egyptCrypt.x0) return -egyptCrypt.depth;
      return cryptHeight(x, z, r);
    }
    return cryptOpen() && inCrypt(x, z) ? cryptHeight(x, z, r) : 0;
  }
  if (mapId !== "sapporo") return 0;
  const { from, to, height } = sapporoInfo.slope,
    t = Math.max(0, Math.min(1, (from - z) / (from - to)));
  return height * t * t * (3 - 2 * t);
}
export function inCrypt(x: number, z: number) {
  const c = egyptCrypt;
  return x >= c.x0 && x < c.x1 && z >= c.z0 && z < c.z1;
}
// 射線は点、移動と着地は足元の幅で調べる。縁に足が残る間は地下に落とさない。
function cryptHeight(x: number, z: number, r: number) {
  const { depth, stairX, stairEnd, x0, x1, z0, z1, cover: [a, b, d, e, h] } = egyptCrypt;
  if (x - r < x0 || x + r > x1 || z - r < z0 || z + r > z1) return 0;
  if (x - r < stairX) return -depth * Math.min(1, (z - z0) / (stairEnd - z0));
  return x + r >= a && x - r < b && z + r >= d && z - r < e ? h - depth : -depth;
}
// 封印の壊れ具合から決めるので、壁の同期やラウンドの初期化がそのまま反映される
export function cryptOpen() {
  if (!cryptReady || cryptVersion === wallDamage.version) return cryptState;
  cryptVersion = wallDamage.version;
  const state = cryptSeals.every((b) => brokenShare(b) >= egyptCrypt.open);
  if (state !== cryptState) {
    cryptState = state;
    Object.assign(egyptInfo.sites[1], state ? egyptCrypt.cryptSite : egyptCrypt.surfaceSite);
    routes = state ? cryptRoutes : flatRoutes;
  }
  return cryptState;
}
function brokenShare(b: (typeof walls)[number]) {
  let gone = 0,
    total = 0;
  for (let x = b.x - b.w / 2 + VOXEL / 2; x < b.x + b.w / 2; x += VOXEL)
    for (let y = VOXEL / 2; y < b.h; y += VOXEL)
      for (let z = b.z - b.d / 2 + VOXEL / 2; z < b.z + b.d / 2; z += VOXEL, total++)
        if (isBroken(x, y, z)) gone++;
  return gone / total;
}
const rowGround = (r: number) => (mapId === "sapporo" ? groundAt(0, r - half + 0.5) : 0);
// 段差は o・M・H の順に1.1mずつ。通常ジャンプでは届かず、しゃがみジャンプで登れる。
// H から # は1.7mあるので登れない

// 同じ文字が並ぶ部分を、できるだけ大きな長方形にまとめて壁にする
function buildWalls() {
  const used = layout.map((row) => Array.from(row, () => false));
  for (let r = 0; r < mapSize; r++)
    for (let c = 0; c < mapSize; c++) {
      const ch = layout[r][c];
      if (!heightsByChar[ch] || used[r][c]) continue;
      let w = 1,
        d = 1;
      const material = materialAt(c, r),
        same = (col: number, row: number) =>
          layout[row][col] === ch && !used[row][col] && materialAt(col, row) === material &&
          // 斜面の遮蔽物は、地面の高さが同じ列だけをまとめる
          (ch === "#" || rowGround(row) === rowGround(r));
      while (c + w < mapSize && same(c + w, r)) w++;
      while (
        r + d < mapSize && !(school && (r + d) % BAND === 0) &&
        Array.from({ length: w }, (_, k) => k).every(
          (k) => same(c + k, r + d),
        )
      ) d++;
      for (let i = 0; i < d; i++) for (let k = 0; k < w; k++) used[r + i][c + k] = true;
      // サッポロの遮蔽物だけ壊れやすくする。建物 (#) と弾の貫通性能は従来通り。
      const base = school && material === "solid" ? schoolStructure : materials[material];
      // エジプトの石段は石。大壺だけは撃つと割れる
      const stone = mapId === "egypt" && "oMH".includes(ch) ? materials.concrete
        : mapId === "egypt" && ch === "J" ? { ...base, soft: 5, blast: 3.5, fragile: true } : base;
      const surface = mapId === "sapporo" && ch !== "#" && !base.armored
        ? { ...base, soft: 5, blast: 3.5, fragile: true }
        : stone;
      walls.push({ x: c - half + w / 2, z: r - half + d / 2, w, d, h: heightsByChar[ch] + rowGround(r), material: surface, kind: ch });
    }
  // 外周（学校は各帯を壁で閉じているので要らない）
  for (const s of school ? [] : [-1, 1]) {
    walls.push({ x: (half + 0.75) * s, z: 0, w: 1.5, d: mapSize + 3, h: 6.5 + rowGround(0), material: materials.solid });
    walls.push({ x: 0, z: (half + 0.75) * s, w: mapSize, d: 1.5, h: 6.5 + rowGround(0), material: materials.solid });
  }
}
buildWalls();
if (school) {
  for (const b of walls) {
    const row = (b.z - b.d / 2 + half) % BAND;
    // 屋上の外周は低い立ち上がりとフェンス。弾と視線は上を通る
    if (b.kind === "#" && bandOfZ(b.z) === 3 &&
        (Math.abs(b.x) + b.w / 2 > half - 1e-6 && b.w === 1 || b.d === 1 && row === 0 || row >= 14)) b.low = 1.1;
    if (b.kind === "R") b.low = 0; // 手すりは移動だけを止める
  }
  for (const u of schoolSlices) walls.push({ ...u, material: schoolStructure, kind: "U" });
}
// 万座の西側は低い岩場。上は海が見えるので、弾と視線も通す
if (mapId === "okinawa")
  for (const b of walls) if (b.x + b.w / 2 <= 3 - half) b.low = 0.4;
const maxBlastRadius = Math.max(...walls.map(wall => wall.material.blast));

// ============================================================
// MAP INFORMATION
// ============================================================


export const mapInfo = mapId === "sapporo" ? sapporoInfo : mapId === "okinawa" ? okinawaInfo
  : mapId === "egypt" ? egyptInfo : mapId === "school" ? schoolInfo : mapId === "hospital" ? hospitalInfo : ascentInfo;
// 戦術上はA/Bの2サイトのまま、設置判定と地図には開放された地下も加える。
const egyptSites = mapId === "egypt" ? [egyptInfo.sites[0], egyptCrypt.surfaceSite] : [];
const egyptOpenSites = mapId === "egypt" ? [...egyptSites, egyptCrypt.cryptSite] : [];
export function plantSites(y = 0) {
  if (mapId !== "egypt") return mapInfo.sites;
  return cryptOpen() || y < -0.25 ? egyptOpenSites : egyptSites;
}
// 沖縄の海の家：ベランダと階段上の踊り場にも設置できる（階段の途中は除く）
function onVeranda(x: number, z: number, y: number) {
  if (mapId !== "okinawa" || y < 2.65) return false;
  return mapFloor(x, z, 1) !== undefined || okinawaInfo.stairs.some(([, top, end, z0, z1]) =>
    x >= Math.min(top, end) && x <= Math.max(top, end) && z >= z0 && z <= z1);
}
export function inPlantSite(x: number, z: number, y = 0) {
  return onVeranda(x, z, y) || plantSites(y).some(site =>
    Math.abs(x - site.x) < site.half && Math.abs(z - site.z) < site.half);
}
// 同じ平面座標を共有する階だけ、マップ上で切り替える。
export function mapLayer({ x, y, z }: { x: number; y: number; z: number }) {
  if (mapId === "egypt" && y < -0.25) return -1;
  if (mapId === "okinawa" && y >= 2.65 && mapFloor(x, z, 1) !== undefined) return 1;
  return 0;
}
export const upperDecks = mapId === "okinawa" ? okinawaInfo.decks.filter(d => d[4] === 2.4) : [];
export function mapFloor(x: number, z: number, layer: number) {
  if (layer === -1 && mapId === "egypt")
    return inTunnel(x, z) ? groundAt(x, z, 0, -egyptCrypt.depth) : undefined;
  if (layer === 1 && mapId === "okinawa")
    return upperDecks.find(([cx, cz, w, d]) => Math.abs(x - cx) <= w / 2 && Math.abs(z - cz) <= d / 2)?.[5];
  if (layer !== 0) return undefined;
  const y = floorAt(x, z);
  return mapId === "egypt" && y < -0.25 ? undefined : y;
}

export function area(x: number, z: number, y = 0) {
  if (mapId === "egypt" && y < -0.25) return inCrypt(x,z) ? "B 地下墓室" : x < 5 ? "MID 地下" : "B 地下通路";
  const c = Math.floor(x + half),
    r = Math.floor(z + half),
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

export const standingHeight = 1.75;
const floorLimit = mapId === "school" ? -FLOOR : 0;

// Find the highest solid surface below a limit, or the first ceiling above it.
// Intact walls retain the cheap rectangle test. Only scan touched voxel columns.
// 学校の壁は帯をまたがないので、同じ帯の壁だけ調べればよい
let footWalls: Wall[][] | undefined;
const wallsAt = (z: number) => mapId !== "school" ? walls
  : (footWalls ??= [0, 1, 2, 3].map((k) => walls.filter((w) => bandOfZ(w.z) === k)))[bandOfZ(z)];
function wallSurface(x: number, z: number, r: number, limit: number, ceiling: boolean, moving = false) {
  let result = ceiling ? Infinity : 0;
  for (const b of wallsAt(z)) {
    if (!overlaps(b, x, z, r)) continue;
    if (!b.carved) {
      if (ceiling || limit <= floorLimit) continue;
      if (mapId === "sapporo" && (b.kind === "C" || b.kind === "c")) {
        // 車体は描画と同じく坂に沿う。移動判定だけは一歩で上がる分を許容する。
        const rise = moving && b.z < sapporoInfo.slope.from ? 0.04 : 0;
        result = Math.max(result, groundAt(x, z) + heightsByChar[b.kind] - rise);
      } else result = Math.max(result, b.h);
      continue;
    }
    const i0 = Math.floor((half + Math.max(x - r, b.x - b.w / 2)) / VOXEL),
      i1 = r === 0 ? i0 + 1 : Math.ceil((half + Math.min(x + r, b.x + b.w / 2)) / VOXEL),
      k0 = Math.floor((half + Math.max(z - r, b.z - b.d / 2)) / VOXEL),
      k1 = r === 0 ? k0 + 1 : Math.ceil((half + Math.min(z + r, b.z + b.d / 2)) / VOXEL),
      levels = Math.ceil(b.h / VOXEL),
      first = ceiling ? Math.ceil(limit / VOXEL) : Math.min(levels, Math.ceil(limit / VOXEL)) - 1;
    for (let j = first; j >= 0 && j < levels; j += ceiling ? 1 : -1) {
      const surface = ceiling ? j * VOXEL : Math.min(b.h, (j + 1) * VOXEL);
      if (ceiling ? surface >= result : surface <= result) break;
      for (let k = k0; k < k1; k++)
        for (let i = i0; i < i1; i++)
          if (!broken[voxelIndex(i, j, k)]) result = surface;
    }
  }
  return result;
}

export function topAt(x: number, z: number, r: number, limit = Infinity) {
  const ground = groundAt(x, z, r, limit);
  const surface = wallSurface(x, z, r, limit, false),
    floor = ground < 0 && surface <= 0 ? ground : Math.max(ground, surface);
  // 屋根やベランダの上は、高さを指定して調べた時だけ床になる（経路やピンは下を使う）
  if (!Number.isFinite(limit)) return floor;
  return solidsAt(x, z, r).reduce((top, s) => (limit >= s[5] - 1e-6 ? Math.max(top, s[5]) : top), floor);
}

function tunnelRoof(x: number, z: number, r: number) {
  const c = egyptCrypt;
  return (
    !onMidStairs(x, z, r) && !(cryptOpen() && x - r >= c.x0 && x + r <= c.x1 && z - r >= c.z0 && z + r <= c.z1)
  );
}

export function ceilingAt(x: number, z: number, r: number, head: number) {
  if (mapId === "egypt" && head <= -0.25 + 1e-6 && tunnelRoof(x,z,r)) return -0.25;
  const wall = brokenList.length ? wallSurface(x, z, r, head - 1e-7, true) : Infinity;
  const roof = school && head <= CEILING + 1e-6 && covered(x, z) ? CEILING
    : mapId === "hospital" && head <= 4.2 + 1e-6 ? 4.2 : Infinity; // 病院の天井
  return solidsAt(x, z, r).reduce((low, s) => (head - 1e-6 <= s[4] ? Math.min(low, s[4]) : low), Math.min(wall, roof));
}

export function floorAt(x: number, z: number, feet?: number) {
  if (feet !== undefined) return topAt(x, z, actorRadius, feet + 1e-7);
  if (brokenList.length && !blocked(x, z)) return groundAt(x, z, actorRadius);
  return topAt(x, z, actorRadius);
}

export const platforms: {
  x: number;
  w: number;
  h: number;
}[] = [];

// 下をくぐれる足場（給油所の屋根、海の家のベランダと手すり）
const solids =
  mapId === "sapporo" ? [sapporoInfo.canopy] : mapId === "okinawa" ? okinawaInfo.decks
    : ([] as [number, number, number, number, number, number][]);
// 当たり判定は毎フレーム何度も呼ぶので、配列を作らずに調べる
const solidsAt = (x: number, z: number, r: number) => {
  let found: typeof solids | undefined;
  for (const s of solids)
    if (Math.abs(x - s[0]) < s[2] / 2 + r && Math.abs(z - s[1]) < s[3] / 2 + r) (found ??= []).push(s);
  return found ?? noSolids;
};
const noSolids: typeof solids = [];

// 地面が 0 より高い範囲 [x最小, x最大, z最小, z最大, 高さ]。射線はこの中だけを調べる
type Raised = [number, number, number, number, number];
const raised: Raised[] = mapId === "egypt" ? [[-Infinity, Infinity, -Infinity, Infinity, 0]] :
  mapId === "sapporo"
    ? [[-Infinity, Infinity, -Infinity, sapporoInfo.slope.from, sapporoInfo.slope.height]]
    : mapId === "okinawa"
      ? okinawaInfo.stairs.map(([foot, , end, z0, z1, h]): Raised =>
          [Math.min(foot, end), Math.max(foot, end), z0, z1, h])
      : [];

// サッポロの斜面、給油所の屋根、海の家と階段に当たるまでの距離
function terrainRay(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
  let hit = Infinity;
  for (const [cx, cz, w, d, y0, y1] of school ? noSolids : solids)
    hit = Math.min(hit, ray(x, y, z, dx, dy, dz, cx, (y0 + y1) / 2, cz, w / 2, (y1 - y0) / 2, d / 2));
  for (const [x0, x1, z0, z1, h] of raised) {
    // 射線が範囲の中で、かつ地面の最大の高さより低い区間 [from, to]
    let from = 0,
      to = Math.min(hit, 100);
    if (dx) {
      const a = (x0 - x) / dx, b = (x1 - x) / dx;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    } else if (x < x0 || x > x1) continue;
    if (dz) {
      const a = (z0 - z) / dz, b = (z1 - z) / dz;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    } else if (z < z0 || z > z1) continue;
    if (dy > 0) to = Math.min(to, (h - y) / dy);
    else if (dy < 0) from = Math.max(from, (h - y) / dy);
    else if (y >= h) continue;
    if (from >= to) continue;
    const under = (t: number) => y + dy * t < groundAt(x + dx * t, z + dz * t, 0, y + dy * t) - 1e-4;
    const step = mapId === "egypt" ? 0.15 / Math.max(1, Math.hypot(dx, dy, dz)) : 0.2;
    for (let last = from, t = from + 1e-4; ; last = t, t = Math.min(to, t + step)) {
      if (under(t)) {
        for (let i = 0; i < 8; i++) {
          const mid = (last + t) / 2;
          if (under(mid)) t = mid; else last = mid;
        }
        hit = Math.min(hit, t);
        break;
      }
      if (t >= to - 1e-4) break;
    }
  }
  return hit;
}

// ============================================================
// 学校の扉。開いている扉のビットが1。扉は少しずつ動き、当たり判定も板の位置に合わせる
// ============================================================
let doorMask = -1;
export const doorPos = schoolDoors.map(() => 0); // 0=閉 1=開
export const doorWalls: Wall[][] = schoolDoors.map(() => []);
function placeDoor(i: number) {
  doorWalls[i] = doorBoxes(i, doorPos[i]).map((v) => ({ ...v, h: DOOR_HEIGHT, material: materials.door, kind: "door" }));
}
function placeDoors() {
  solids.length = 0;
  for (const boxes of doorWalls)
    for (const b of boxes) solids.push([b.x, b.z, b.w, b.d, 0, DOOR_HEIGHT]);
}
export function setDoors(mask: number, snap: boolean | number[] = false) {
  if (mapId !== "school" || (mask === doorMask && !snap)) return;
  const first = doorMask === -1;
  doorMask = mask;
  if (!first && !snap) return;
  let changed = false;
  doorPos.forEach((previous, i) => {
    const position = Array.isArray(snap) ? snap[i] : mask & (1 << i) ? 1 : 0;
    if (!first && previous === position) return;
    changed = true;
    doorPos[i] = position;
    placeDoor(i);
  });
  if (changed) placeDoors();
}
export const doorOpen = (i: number) => (doorMask & (1 << i)) !== 0;
// 扉を seconds 秒ぶん動かす。動いた扉の番号を返す。allow が false を返す位置へは進まない
export function stepDoors(seconds: number, allow?: (boxes: Wall[], closing: boolean) => boolean) {
  const moved: number[] = [];
  doorPos.forEach((from, i) => {
    const goal = doorOpen(i) ? 1 : 0;
    if (from === goal) return;
    const step = seconds / 0.55;
    doorPos[i] = goal ? Math.min(1, from + step) : Math.max(0, from - step);
    const before = doorWalls[i];
    placeDoor(i);
    if (allow && !allow(doorWalls[i], !goal)) {
      doorPos[i] = from;
      doorWalls[i] = before;
    } else moved.push(i);
  });
  if (moved.length) placeDoors();
  return moved;
}

// ============================================================
// 学校の射線。帯の座標で受け取り、積み重ねた校舎の中を階ごとの区間に分けて調べる
// ============================================================
let bandWalls: Wall[][] | undefined;
function wallsOfBand(k: number) {
  bandWalls ??= [0, 1, 2, 3].map((band) => [
    ...walls.filter((w) => w.low !== 0 && bandOfZ(w.z) === band),
    ...slabs[band].map((v) => ({ ...v, material: materials.floor, kind: "slab" })),
  ]);
  return bandWalls[k];
}
export function schoolBoxes(k: number, visit: (b: Wall) => boolean | void) {
  for (const b of wallsOfBand(k)) if (visit(b)) return true;
  for (let i = 0; i < doorWalls.length; i++)
    if (bandOfZ(schoolDoors[i][1]) === k)
      for (const b of doorWalls[i]) if (visit(b)) return true;
  return false;
}
type Segment = { k: number; from: number; to: number; x: number; y: number; z: number };
function segments(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number) {
  const k0 = bandOfZ(z), diff = bandOfZ(z + dz) - k0;
  // 帯の座標どうしの差で別の階を指された時は、実際の向きに直す
  if (diff) {
    dz += diff * BAND;
    dy += diff * FLOOR;
  }
  const height = y + k0 * FLOOR, cuts = [0, max];
  if (dy)
    for (let k = 1; k < 4; k++) {
      const t = (k * FLOOR - height) / dy;
      if (t > 0 && t < max) cuts.push(t);
    }
  cuts.sort((a, b) => a - b);
  const list: Segment[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const from = cuts[i], to = cuts[i + 1], mid = height + dy * Math.min(from + 0.001, (from + to) / 2),
      k = Math.max(0, Math.min(3, Math.floor(mid / FLOOR)));
    list.push({ k, from, to, x, y: y - (k - k0) * FLOOR, z: z - (k - k0) * BAND });
  }
  return { list, dx, dy, dz };
}
// 区間の中で、射線が b に入っている最初の距離
function hitInSegment(b: Wall, s: Segment, dx: number, dy: number, dz: number) {
  // 区間の通る範囲に重ならない箱は、すぐに除く
  const far = s.to < 200 ? s.to : 200,
    x0 = s.x + dx * s.from, x1 = s.x + dx * far, z0 = s.z + dz * s.from, z1 = s.z + dz * far;
  if (b.x - b.w / 2 > (x0 > x1 ? x0 : x1) || b.x + b.w / 2 < (x0 < x1 ? x0 : x1) ||
      b.z - b.d / 2 > (z0 > z1 ? z0 : z1) || b.z + b.d / 2 < (z0 < z1 ? z0 : z1)) return Infinity;
  let [from, to] = span(b, s.x, s.y, s.z, dx, dy, dz);
  from = Math.max(from, s.from);
  to = Math.min(to, s.to);
  if (to <= from) return Infinity;
  if (!b.carved) return from;
  return solidPieces(from, to, s.x, s.y, s.z, dx, dy, dz, true)[0]?.[0] ?? Infinity;
}
function schoolTrace(x: number, y: number, z: number, dx: number, dy: number, dz: number, max: number) {
  const ray = segments(x, y, z, dx, dy, dz, max);
  for (const s of ray.list) {
    let hit = Infinity;
    schoolBoxes(s.k, (b) => {
      hit = Math.min(hit, hitInSegment(b, s, ray.dx, ray.dy, ray.dz));
    });
    if (hit < Infinity) return hit;
  }
  return Infinity;
}
function schoolSight(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
  const ray = segments(x, y, z, dx, dy, dz, 1);
  return !ray.list.some((s) => schoolBoxes(s.k, (b) => hitInSegment(b, s, ray.dx, ray.dy, ray.dz) < 1));
}
// 別の階にある点を from の帯の座標で表す
export function near<P extends { x: number; y: number; z: number }>(from: { z: number }, p: P): { x: number; y: number; z: number } {
  return mapId === "school" ? nearBand(from, p) : p;
}

export function blocked(
  x: number,
  z: number,
  y = 0,
  r = actorRadius,
  height = standingHeight,
) {
  // 地面は移動を止めない（斜面を登れるように、壁だけを調べる）
  if (solidsAt(x, z, r).some((s) => y < s[5] - 1e-7 && y + height > s[4] + 1e-7)) return true;
  // 階段と踊り場の横からは登れない
  if (mapId === "okinawa" && stairHeight(x, z, r) > y + 0.3) return true;
  // 地下墓室の壁は地面の高さで表す
  if (mapId === "egypt") {
    const floor = groundAt(x, z, r, y);
    if (floor > y + 0.3) return true;
    // 着地や段差補正で足が上がる分も含めて、頭が天井を越えないか調べる。
    if (y < -0.3 && Math.max(y, floor) + height > -0.25 + 1e-6 && tunnelRoof(x, z, r)) return true;
  }
  const surface = wallSurface(x, z, r, y + height - 1e-7, false, true);
  return surface > 0 && surface > y + 1e-7;
}

export function canMoveTo(x: number, z: number, y: number, height = standingHeight) {
  return !blocked(x, z, y, actorRadius, height);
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

// 視線には最短距離が不要。前の射線を遮った壁から調べ、途中で遮られたら打ち切る。
let lastBlocker = 0;
export function clearSight(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
  if (mapId === "school") return schoolSight(x, y, z, dx, dy, dz);
  const midX = x + dx / 2, midZ = z + dz / 2, halfX = Math.abs(dx) / 2, halfZ = Math.abs(dz) / 2;
  for (let n = 0; n < walls.length; n++) {
    const i = n === 0 ? lastBlocker : n === lastBlocker ? 0 : n;
    const b = walls[i];
    if (Math.abs(midX - b.x) > halfX + b.w / 2 || Math.abs(midZ - b.z) > halfZ + b.d / 2) continue;
    const h = b.low ?? b.h;
    if (ray(x, y, z, dx, dy, dz, b.x, h / 2, b.z, b.w / 2, h / 2, b.d / 2) >= 1) continue;
    if (b.carved) {
      const [from, to] = span(b, x, y, z, dx, dy, dz);
      if (!solidPieces(from, Math.min(1, to), x, y, z, dx, dy, dz, true).length) continue;
    }
    lastBlocker = i;
    return false;
  }
  return terrainRay(x, y, z, dx, dy, dz) >= 1;
}

export function trace(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
) {
  if (mapId === "school") return schoolTrace(x, y, z, dx, dy, dz, 200);
  let t = Infinity;

  for (const b of walls) {
    let hit = ray(
      x, y, z, dx, dy, dz,
      b.x, (b.low ?? b.h) / 2, b.z,
      b.w / 2, (b.low ?? b.h) / 2, b.d / 2,
    );
    if (b.carved && hit < t) {
      const [from, to] = span(b, x, y, z, dx, dy, dz);
      hit = solidPieces(from, to, x, y, z, dx, dy, dz, true)[0]?.[0] ?? Infinity;
    }
    t = Math.min(t, hit);
  }

  return Math.min(t, terrainRay(x, y, z, dx, dy, dz));
}

// ============================================================
// PENETRATION
// ============================================================

// Rendering, raycasts and movement share the same voxel occupancy grid.
export const VOXEL = 0.5,
  GRID = mapSize / VOXEL;
export const LEVELS = Math.ceil(Math.max(...walls.map((wall) => wall.h)) / VOXEL);
export const broken = new Uint8Array(GRID * LEVELS * GRID);
export const brokenList: number[] = [];
const hurt = new Float32Array(broken.length);
export const wallDamage = { version: 0 };
const damaged = new Set<number>();
export function wallSnapshot() {
  return { holes: brokenList, damage: Array.from(damaged, i => [i, hurt[i]]) };
}
export function restoreWalls({ holes, damage }: ReturnType<typeof wallSnapshot>) {
  resetWalls();
  for (const at of holes) {
    const wall = wallAtVoxel(at % GRID, Math.floor(at / GRID) % LEVELS, Math.floor(at / (GRID * LEVELS)));
    if (!wall || broken[at]) throw Error("Invalid wall");
    breakVoxel(at, wall);
  }
  if (holes.length) wallDamage.version++;
  for (const [i, value] of damage) {
    damaged.add(i);
    hurt[i] = value;
  }
}
export function resetWalls() {
  damaged.clear();
  broken.fill(0);
  hurt.fill(0);
  brokenList.length = 0;
  for (const b of walls) b.carved = false;
  wallDamage.version++;
}
const voxelIndex = (i: number, j: number, k: number) => i + GRID * (j + LEVELS * k);
export function isBroken(x: number, y: number, z: number) {
  const i = Math.floor((x + half) / VOXEL), j = Math.floor(y / VOXEL), k = Math.floor((z + half) / VOXEL);
  return i >= 0 && i < GRID && j >= 0 && j < LEVELS && k >= 0 && k < GRID &&
    broken[voxelIndex(i, j, k)] > 0;
}
// 壁は地面から立つ直方体なので、水平方向の各列に対応する壁は一つ。
type Wall = (typeof walls)[number];
const columns = new Array<Wall | undefined>(GRID * GRID);
for (const b of walls) {
  if (!b.material.soft) continue;
  const i0 = (b.x - b.w / 2 + half) / VOXEL, k0 = (b.z - b.d / 2 + half) / VOXEL;
  for (let k = k0; k < k0 + b.d / VOXEL; k++)
    for (let i = i0; i < i0 + b.w / VOXEL; i++) columns[i + k * GRID] = b;
}
export function wallAtVoxel(i: number, j: number, k: number) {
  if (i < 0 || i >= GRID || k < 0 || k >= GRID || j < 0) return;
  const b = columns[i + k * GRID];
  return b && j * VOXEL < b.h ? b : undefined;
}

type WallHit = Pick<Surface, "nx" | "ny" | "nz"> & { x: number; y: number; z: number; kind: number };
export const impactSize = (kind: number) => kind === 2 ? 0.34 : kind === 1 ? 0.24 : 0.12;

// 弾痕は1ボクセルより小さい。四隅の裏がすべて同じ壁に接しているかを調べる。
export function impactWall(hit: WallHit) {
  const { nx, ny, nz } = hit, eps = 0.0001;
  if (mapId === "school") return schoolImpactWall(hit);
  const x = hit.x - nx * eps, y = hit.y - ny * eps, z = hit.z - nz * eps;
  const i = Math.floor((x + half) / VOXEL), k = Math.floor((z + half) / VOXEL);
  const b = i >= 0 && i < GRID && k >= 0 && k < GRID ? columns[i + k * GRID] :
    walls.find(w => !w.material.soft && overlaps(w, x, z, 0));
  if (!b) return;
  const radius = impactSize(hit.kind) / 2;
  if (Math.abs(x - b.x) + (nx ? 0 : radius) > b.w / 2 ||
      Math.abs(z - b.z) + (nz ? 0 : radius) > b.d / 2 ||
      y < (ny ? 0 : radius) || y + (ny ? 0 : radius) > (b.low ?? b.h)) return;
  if (b.carved) {
    for (const u of [-radius, radius]) for (const v of [-radius, radius]) {
      if (isBroken(x + (nx ? 0 : u), y + (ny ? 0 : v), z + (nz ? 0 : nx ? u : v))) return;
    }
  }
  return b;
}
// 弾痕の四隅が、同じ床・壁・扉の面に乗っているか（位置は撃った側の帯の座標でもよい）
function schoolImpactWall(hit: WallHit) {
  const { nx, ny, nz } = hit, radius = impactSize(hit.kind) / 2, eps = 0.002;
  const world = lift(hit.x - nx * eps, hit.y - ny * eps, hit.z - nz * eps),
    k = Math.max(0, Math.min(3, Math.floor(world.y / FLOOR))),
    x = world.x, y = world.y - k * FLOOR, z = world.z - k * BAND + 23;
  let found: Wall | undefined;
  schoolBoxes(k, (b) => {
    const top = b.low ?? b.h, bottom = b.y0 ?? 0;
    if (Math.abs(x - b.x) + (nx ? 0 : radius) > b.w / 2 + 1e-6 ||
        Math.abs(z - b.z) + (nz ? 0 : radius) > b.d / 2 + 1e-6 ||
        y < bottom + (ny ? -0.01 : radius) || y + (ny ? 0 : radius) > top + 0.01) return false;
    if (b.carved)
      for (const u of [-radius, radius]) for (const v of [-radius, radius])
        if (isBroken(x + (nx ? 0 : u), y + (ny ? 0 : v), z + (nz ? 0 : nx ? u : v))) return false;
    found = b;
    return true;
  });
  return found;
}
// 体を (x, y, z) に置く時に引っかかる、壊せる壁の破片のうち体の中心に一番近いもの
export function blockingPiece(x: number, y: number, z: number,
  r = actorRadius, height = standingHeight) {
  const first = (v: number) => Math.floor(v / VOXEL),
    last = (v: number) => Math.ceil(v / VOXEL) - 1;
  let best: { x: number; y: number; z: number; fragile?: boolean } | undefined,
    nearest = Infinity;
  for (let k = first(z - r + half); k <= last(z + r + half); k++)
    for (let j = Math.max(0, first(y + 1e-7)); j <= Math.min(LEVELS - 1, last(y + height - 1e-7)); j++)
      for (let i = first(x - r + half); i <= last(x + r + half); i++) {
        if (i < 0 || i >= GRID || k < 0 || k >= GRID || broken[voxelIndex(i, j, k)]) continue;
        const wall = wallAtVoxel(i, j, k);
        // ボットが削ろうとし続けないように、硬い物は対象から外す
        if (!wall || wall.material.armored) continue;
        const px = (i + 0.5) * VOXEL - half, py = (j + 0.5) * VOXEL, pz = (k + 0.5) * VOXEL - half,
          d = Math.hypot(px - x, py - (y + 0.9), pz - z);
        if (d < nearest) {
          nearest = d;
          // 雪は進路の中央寄りを狙い、左右に細い破片を残さない。
          best = wall.material.fragile ? {
            fragile: true,
            x: Math.floor(px) + 0.5,
            y: Math.min(Math.floor(py) + 0.5, wall.h),
            z: Math.floor(pz) + 0.5,
          } : { x: px, y: py, z: pz };
        }
      }
  return best;
}
function breakVoxel(at: number, wall: (typeof walls)[number]) {
  damaged.delete(at);
  broken[at] = 255;
  brokenList.push(at);
  wall.carved = true;
  wall.version = wallDamage.version + 1;
}

// 今回削った面の隣だけを起点に、地面までつながらなくなった塊を除く。
// 既に接地を確認した塊に届いたら、それ以上は探索しない。
const supportSeen = new Uint32Array(broken.length);
const component = new Int32Array(broken.length);
function finishCarve(before: number) {
  const end = brokenList.length;
  if (before === end) return false;
  const stamp = wallDamage.version + 1;
  const row = GRID * LEVELS;
  function neighbors(at: number, visit: (index: number) => void) {
    const i = at % GRID, j = Math.floor(at / GRID) % LEVELS;
    if (j > 0) visit(at - GRID);
    if (j + 1 < LEVELS) visit(at + GRID);
    if (i > 0) visit(at - 1);
    if (i + 1 < GRID) visit(at + 1);
    if (at >= row) visit(at - row);
    if (at + row < broken.length) visit(at + row);
  }
  let count = 0, grounded = false;
  function visit(at: number) {
    if (broken[at] || grounded) return;
    if (supportSeen[at] === stamp) {
      grounded = true;
      return;
    }
    if (supportSeen[at] === stamp + 1) return;
    const i = at % GRID, j = Math.floor(at / GRID) % LEVELS, k = Math.floor(at / row);
    if (!wallAtVoxel(i, j, k)) return;
    supportSeen[at] = stamp + 1;
    component[count++] = at;
    grounded = j === 0 || j * VOXEL <= groundAt((i + 0.5) * VOXEL - half, (k + 0.5) * VOXEL - half);
  }
  function check(at: number) {
    if (broken[at] || supportSeen[at] === stamp) return;
    count = 0;
    grounded = false;
    visit(at);
    for (let n = 0; n < count && !grounded; n++) neighbors(component[n], visit);
    for (let n = 0; n < count; n++) {
      const index = component[n];
      supportSeen[index] = stamp;
      if (!grounded) breakVoxel(index, columns[index % GRID + Math.floor(index / row) * GRID]!);
    }
  }
  for (let n = before; n < end; n++) neighbors(brokenList[n], check);
  wallDamage.version++;
  return true;
}

// 単位方向ベクトルに沿って、材質によらず射線の周囲だけをくり抜く。
export function drill(x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number) {
  // ボクセルの半対角を取ると、斜めの射線がかすめる角も残らない。
  const radius = Math.sqrt(3) * VOXEL / 2,
    bounds = (v: number, d: number, max: number) => [
      Math.max(0, Math.floor((v + Math.min(0, d * length) - radius) / VOXEL)),
      Math.min(max - 1, Math.floor((v + Math.max(0, d * length) + radius) / VOXEL)),
    ],
    [i0, i1] = bounds(x + half, dx, GRID),
    [j0, j1] = bounds(y, dy, LEVELS),
    [k0, k1] = bounds(z + half, dz, GRID),
    extent = (Math.abs(dx) + Math.abs(dy) + Math.abs(dz)) * VOXEL / 2,
    before = brokenList.length;
  for (let k = k0; k <= k1; k++)
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const u = (i + 0.5) * VOXEL - half - x, v = (j + 0.5) * VOXEL - y,
          w = (k + 0.5) * VOXEL - half - z, t = u * dx + v * dy + w * dz;
        if (t + extent <= 0 || t - extent >= length - 1e-8 ||
            Math.hypot(u - dx * t, v - dy * t, w - dz * t) > radius) continue;
        const at = voxelIndex(i, j, k);
        if (broken[at]) continue;
        const wall = wallAtVoxel(i, j, k);
        if (wall && !wall.material.armored) breakVoxel(at, wall);
      }
  return finishCarve(before);
}

// 球の範囲を削る。bullet は弾の威力(銃の貫通力)、省略すると爆発で一気に吹き飛ばす
export function carve(x: number, y: number, z: number, radius: number, bullet?: number, blastScale = 1) {
  // 高威力の直撃で脆い壁が崩れる。隣接する硬い壁には元の半径だけを使う。
  const shatter = bullet !== undefined && bullet > 1 && walls.some(wall =>
    wall.material.fragile && y >= 0 && y <= wall.h &&
    Math.abs(x - wall.x) <= wall.w / 2 && Math.abs(z - wall.z) <= wall.d / 2);
  const reach = bullet === undefined ? maxBlastRadius * blastScale
      : shatter ? radius * Math.min(2, 1 + (bullet - 1) * 1.5) : radius,
    range = (v: number, max: number) =>
      [Math.max(0, Math.floor((v - reach) / VOXEL)), Math.min(max - 1, Math.floor((v + reach) / VOXEL))],
    [i0, i1] = range(x + half, GRID), [j0, j1] = range(y, LEVELS), [k0, k1] = range(z + half, GRID);
  const before = brokenList.length;
  for (let k = k0; k <= k1; k++)
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const at = voxelIndex(i, j, k);
        if (broken[at]) continue;
        const d = Math.hypot((i + 0.5) * VOXEL - half - x, (j + 0.5) * VOXEL - y, (k + 0.5) * VOXEL - half - z);
        if (d > reach) continue;
        const wall = wallAtVoxel(i, j, k);
        if (!wall) continue;
        if (bullet === undefined) {
          if (d > wall.material.blast * blastScale) continue;
        } else {
          // 当たった中心ほど大きく削れる
          const damageRadius = wall.material.fragile ? reach : radius;
          if (d > damageRadius) continue;
          damaged.add(at);
          hurt[at] += 100 * wall.material.soft * bullet * Math.max(0, 1 - (d / damageRadius) * 0.6);
          if (hurt[at] < 100) continue;
        }
        breakVoxel(at, wall);
      }
  return finishCarve(before);
}
// 線の区間 [from, to] のうち、壊れていない部分。first なら最初の1つだけ返す
function solidPieces(from: number, to: number, x: number, y: number, z: number,
  dx: number, dy: number, dz: number, first = false) {
  const pieces: [number, number][] = [];
  if (to <= from) return pieces;
  const start = from + 1e-6,
    axis = (o: number, d: number) => {
      const cell = Math.floor((o + d * start) / VOXEL),
        next = d > 0 ? ((cell + 1) * VOXEL - o) / d : d < 0 ? (cell * VOXEL - o) / d : Infinity;
      return { cell, next, step: Math.sign(d), size: d ? VOXEL / Math.abs(d) : Infinity };
    },
    a = axis(x + half, dx), b = axis(y, dy), c = axis(z + half, dz);
  let t = from;
  while (t < to) {
    const near = a.next < b.next ? (a.next < c.next ? a : c) : b.next < c.next ? b : c,
      end = Math.min(near.next, to),
      gone = a.cell >= 0 && a.cell < GRID && b.cell >= 0 && b.cell < LEVELS &&
        c.cell >= 0 && c.cell < GRID && broken[voxelIndex(a.cell, b.cell, c.cell)];
    if (!gone && end > t) {
      const last = pieces[pieces.length - 1];
      if (last && t - last[1] < 1e-6) last[1] = end;
      else if (first && last) break;
      else pieces.push([t, end]);
    } else if (first && pieces.length) break;
    t = end;
    near.cell += near.step;
    near.next += near.size;
  }
  return pieces;
}

// 線が壁の中にいる区間 [入る距離, 出る距離]
function span(b: (typeof walls)[number], x: number, y: number, z: number,
  dx: number, dy: number, dz: number): [number, number] {
  const a = (b.x - b.w / 2 - x) / (dx || 1e-10),
    c = (b.x + b.w / 2 - x) / (dx || 1e-10),
    e = ((b.y0 ?? 0) - y) / (dy || 1e-10),
    f = ((b.low ?? b.h) - y) / (dy || 1e-10),
    g = (b.z - b.d / 2 - z) / (dz || 1e-10),
    h = (b.z + b.d / 2 - z) / (dz || 1e-10);
  return [
    Math.max(0, Math.min(a, c), Math.min(e, f), Math.min(g, h)),
    Math.min(Math.max(a, c), Math.max(e, f), Math.max(g, h)),
  ];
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
function penetrateWalls(
  x: number, y: number, z: number,
  dx: number, dy: number, dz: number,
  gunPower: number,
  distance = Infinity,
) {
  type Part = { from: number; to: number; wall: Wall; x: number; y: number; z: number };
  const parts: Part[] = [];
  if (mapId === "school") {
    const ray = segments(x, y, z, dx, dy, dz, 200);
    ({ dx, dy, dz } = ray);
    for (const s of ray.list)
      schoolBoxes(s.k, (wall) => {
        let [from, to] = span(wall, s.x, s.y, s.z, dx, dy, dz);
        from = Math.max(from, s.from);
        to = Math.min(to, s.to);
        if (to <= from) return;
        const at = { wall, x: s.x, y: s.y, z: s.z };
        if (!wall.carved) parts.push({ from, to, ...at });
        else for (const [a, b] of solidPieces(from, to, s.x, s.y, s.z, dx, dy, dz))
          parts.push({ from: a, to: b, ...at });
      });
  } else for (const wall of walls) {
    const [from, to] = span(wall, x, y, z, dx, dy, dz);
    if (to <= from) continue;
    if (!wall.carved) parts.push({ from, to, wall, x, y, z });
    else for (const [a, b] of solidPieces(from, to, x, y, z, dx, dy, dz))
      parts.push({ from: a, to: b, wall, x, y, z });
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
  const mark = (dist: number, { wall, x, y, z }: Part, kind: 0 | 1 | 2) => {
    const py = y + dy * dist;
    if (dist <= 0 || py < (mapId === "school" ? -FLOOR : 0.01)) return;
    const ox = (x + dx * dist - wall.x) / (wall.w / 2),
      oz = (z + dz * dist - wall.z) / (wall.d / 2),
      under = !!wall.y0 && Math.abs(py - wall.y0) < 1e-4,
      top = under || Math.abs(py - (wall.low ?? wall.h)) < 1e-4,
      alongX = !top && Math.abs(Math.abs(ox) - 1) * wall.w < Math.abs(Math.abs(oz) - 1) * wall.d;
    let nx = alongX ? Math.sign(ox) : 0,
      ny = under ? -1 : top ? 1 : 0,
      nz = !top && !alongX ? Math.sign(oz) : 0;
    const inside = !top && Math.abs(Math.abs(ox) - 1) * wall.w > 0.01 &&
      Math.abs(Math.abs(oz) - 1) * wall.d > 0.01;
    if (inside) {
      // 穴の内側では、弾の主方向と実際に横切った面が異なることがある。
      const sign = kind === 2 ? 1 : -1;
      const crosses = (v: number, d: number) => d !== 0 && Math.abs(v - Math.round(v)) < 1e-6;
      nx = ny = nz = 0;
      if (crosses((x + dx * dist + half) / VOXEL, dx)) nx = sign * Math.sign(dx);
      else if (crosses(py / VOXEL, dy)) ny = sign * Math.sign(dy);
      else nz = sign * Math.sign(dz);
    }
    surfaces.push({
      dist,
      nx,
      ny,
      nz,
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
        mark(first.from, first, 0);
        return { scale: 0, end: dist, surfaces, through: false };
      };
      if (limit <= 0) return stop(from);
      const thickness = Math.min(to, distance) - from;
      if (used + thickness / limit >= 1) return stop(from + (1 - used) * limit);
      used += thickness / limit;
      keep = Math.min(keep, wall.material.keep * gunPower);
    }
    through = true;
    mark(first.from, first, 1);
    if (last.to <= distance) mark(last.to, last, 2);
  }
  return { scale: keep * (1 - used), end: Infinity, surfaces, through };
}

// ============================================================
// PATHFINDING
export function penetrate(
  x: number, y: number, z: number,
  dx: number, dy: number, dz: number,
  gunPower: number,
  distance = Infinity,
): ReturnType<typeof penetrateWalls> {
  const ground = terrainRay(x, y, z, dx, dy, dz);
  if (ground >= distance) return penetrateWalls(x, y, z, dx, dy, dz, gunPower, distance);
  const hit = penetrateWalls(x, y, z, dx, dy, dz, gunPower, ground);
  return hit.end < ground ? hit : { ...hit, scale: 0, end: ground, through: false };
}


// ============================================================

const N = mapSize;
const L = N * N;

// Only the immutable hop tables can cross ranked iframe boundaries. Keep one
// map in the title window, never its doors, broken walls or recovery searches.
type RouteHost = Window & typeof globalThis & { nagimaRoutes?: Map<string, Int16Array> };
function routeHost() {
  if (typeof window === "undefined") return;
  try {
    const host = window.parent as RouteHost;
    if (host.location.origin === location.origin) return host;
  } catch { /* Embedded on another origin. */ }
}
const host = routeHost();
const previous = host?.nagimaRoutes;
const routeArray = host?.Int16Array ?? Int16Array;
const cachedFlat = previous?.get(mapId), cachedCrypt = previous?.get("crypt");
const flatRoutes = cachedFlat ?? new routeArray(L * L).fill(-1);
const cryptRoutes = mapId === "egypt" ? cachedCrypt ?? new routeArray(L * L).fill(-1) : flatRoutes;
let routes = flatRoutes;
const queue = new Int16Array(L);
const open = new Uint8Array(L);
export const botMaxRise = 1.15;
const jumpCells = new Uint8Array(L);
const lowCrates = mapId === "okinawa" ? walls.filter(b => b.kind === "o") : [];

// マスの中心だけでなく、木箱の角に体が触れる経路も調べる。
export function touchesLowCrate(x: number, z: number, r = actorRadius) {
  for (const crate of lowCrates) if (overlaps(crate, x, z, r)) return true;
  return false;
}

export const px = (i: number) => (i % N) - half + 0.5;
export const pz = (i: number) => Math.floor(i / N) - half + 0.5;

// 地上の経路探索では、壁のない地下階段も横断不可。階の移動は verandaStep が扱う。
const surfaceCell = (i: number) => school ? !navBlocked.has(i) : mapId !== "egypt" || !onMidStairs(px(i), pz(i));

for (let i = 0; i < L; i++) {
  const kind = layout[Math.floor(i / N)][i % N];
  jumpCells[i] = +(mapId === "egypt" ? "oMH^sJbqS".includes(kind) : mapId === "okinawa" && kind === "o");
  open[i] = +(surfaceCell(i) && (jumpCells[i] || !blocked(px(i), pz(i))));
}

const heights = Array.from(open, (_, i) =>
  floorAt(px(i), pz(i)),
);

const offsets = [1, -1, N, -N];

function buildRoutes(routes: Int16Array, passable: Uint8Array) {
for (let goal = 0; goal < L; goal++) {
  if (!passable[goal]) continue;

  const base = L * goal;

  routes[base + goal] = queue[0] = goal;

  let end = 1;

  for (let j = 0; j < end; j++) {
    const a = queue[j];

    // 踊り場は帯をまたいでつながる
    if (mapId === "school")
      for (const t of navLinks.get(a) ?? [])
        if (passable[t] && routes[base + t] < 0) {
          routes[base + t] = a;
          queue[end++] = t;
        }
    for (let k = 0; k < 4; k++) {
      const b = a + offsets[k];

      if (
        b < 0 ||
        b >= L ||
        !passable[b] ||
        Math.abs(heights[a] - heights[b]) > (mapId === "school" && stairCells.has(a) && stairCells.has(b) ? 0.6
          : jumpCells[a] || jumpCells[b] ? botMaxRise : k < 2 ? 0.81 : 0.21) ||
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
}
if (!cachedFlat) buildRoutes(flatRoutes, open);
setDoors(0); // 経路は扉が開いた状態で作ってから閉める（ボットは開けて通る）
const cryptSeals = walls.filter((w) => w.kind === "Q").sort((a, b) => a.x - b.x);

export function sealProgress(i: number) {
  return Math.min(1, brokenShare(cryptSeals[i]) / egyptCrypt.open);
}

// 墓室の北壁に命中した時だけ、対応する地上の封印を上から削る。
// 同じボクセルを使うので、地上からの攻撃・壁の同期・ラウンドリセットと共通。
export function strikeCryptSeal(x: number, y: number, z: number, radius: number, power: number) {
  if (mapId !== "egypt") return false;
  const { seals, z0 } = egyptCrypt;
  if (Math.abs(z - z0) > 0.002 || Math.abs(y - seals.y) > seals.size / 2) return false;
  const i = seals.xs.findIndex(cx => Math.abs(x - cx) <= seals.size / 2);
  if (i < 0 || sealProgress(i) >= 1) return false;
  const b = cryptSeals[i];
  for (let py = (Math.round(b.h / VOXEL) - 0.5) * VOXEL; py > 0; py -= VOXEL)
    for (let px = b.x - b.w / 2 + VOXEL / 2; px < b.x + b.w / 2; px += VOXEL)
      for (let pz = b.z - b.d / 2 + VOXEL / 2; pz < b.z + b.d / 2; pz += VOXEL)
        if (!isBroken(px, py, pz)) return carve(px, py, pz, radius, power);
  return false;
}

if (mapId === "egypt") {
  if (!cachedCrypt) buildRoutes(cryptRoutes, open.map((v, i) => (inCrypt(px(i), pz(i)) ? 0 : v)));
  cryptReady = true;
}
if (host && !cachedFlat) {
  const tables = new host.Map<string, Int16Array>();
  tables.set(mapId, flatRoutes);
  if (mapId === "egypt") tables.set("crypt", cryptRoutes);
  host.nagimaRoutes = tables;
}

export function jumpCellAt(x: number, z: number) {
  return !!jumpCells[Math.floor(z + half) * N + Math.floor(x + half)];
}

function cell(x: number, z: number) {
  const gx = Math.floor(x + half);
  const gz = Math.floor(z + half);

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

// Dropped C4 has one destination shared by all attackers. A reverse weighted
// search prefers a short walk around a wall over spending time cutting it.
// 目的地ごとの経路と、マスごとの通りにくさを覚えておく。
// 毎回作り直すと、大きいマップでは数人が別々の目的地へ向かうだけで急に重くなる
type Recovery = { hop: Int16Array; costs: Int32Array; version: number };
const recoveries = new Map<number, Recovery>();
const stepCost = new Int16Array(L); // 0=通れない
let stepVersion = -1,
  recoveryHop: Int16Array,
  recoveryCosts: Int32Array;
// 弾が当たるたびに作り直さないよう、壁の変化は一定間隔でまとめて反映する
const recoveryRefreshMs = 500;
let stepTime = -Infinity;

function updateStepCosts() {
  if (stepVersion === wallDamage.version || performance.now() - stepTime < recoveryRefreshMs) return;
  stepVersion = wallDamage.version;
  stepTime = performance.now();
  for (let i = 0; i < L; i++) {
    if (!surfaceCell(i)) {
      stepCost[i] = 0;
      continue;
    }
    if (open[i] || !blocked(px(i), pz(i), groundAt(px(i), pz(i)))) {
      stepCost[i] = 1;
      continue;
    }
    // 階段や手すりのマスは壁ではないので、素材がない
    const kind = materialAt(i % N, Math.floor(i / N));
    const material = materials[kind];
    // 硬い建物を人が通れるまで削るには何度も斬る必要がある。
    stepCost[i] = !material?.soft || material.armored || kind === "solid" ? 0 : kind === "concrete" ? 36 : 5;
  }
}

function planRecovery(goal: number) {
  updateStepCosts();
  let plan = recoveries.get(goal);
  if (!plan) {
    if (recoveries.size >= 16) recoveries.delete(recoveries.keys().next().value!);
    recoveries.set(goal, (plan = { hop: new Int16Array(L), costs: new Int32Array(L), version: -2 }));
  }
  recoveryHop = plan.hop;
  recoveryCosts = plan.costs;
  if (plan.version === stepVersion) return;
  plan.version = stepVersion;
  recoveryHop.fill(-1);
  const costs = recoveryCosts.fill(0x7fffffff);
  const buckets: number[][] = [[goal]];
  costs[goal] = 0;
  for (let cost = 0; cost < buckets.length; cost++) {
    const cells = buckets[cost];
    if (!cells) continue;
    for (const i of cells) {
      if (cost !== costs[i]) continue;
      const step = i === goal ? stepCost[i] || 1 : stepCost[i];
      if (!step) continue;
      const total = cost + step;
      if (school) {
        for (const j of navLinks.get(i) ?? []) {
          if (total >= costs[j]) continue;
          costs[j] = total;
          recoveryHop[j] = i;
          (buckets[total] ??= []).push(j);
        }
      }
      for (const offset of offsets) {
        const j = i + offset;
        if (j < 0 || j >= L || Math.abs(px(i) - px(j)) > 1 || total >= costs[j]) continue;
        // 踊り場の反対階と重なるマスには、隣接マスから逆向きの経路を作らない。
        if (school && navBlocked.has(j)) continue;
        // Reverse search: the bot climbs from j to i.
        if (mapId === "egypt" && jumpCells[i] && heights[i] - heights[j] > botMaxRise) continue;
        // 海の家の階段は東西に上る。南北から側面を横切る経路は使えない。
        if (mapId === "okinawa" && Math.abs(offset) === N &&
            groundAt(px(i), pz(i)) !== groundAt(px(j), pz(j))) continue;
        costs[j] = total;
        recoveryHop[j] = i;
        (buckets[total] ??= []).push(j);
      }
    }
  }
}

function recoveryCell(x: number, z: number) {
  if (Math.abs(x) >= half || Math.abs(z) >= half) return -1;
  const i = Math.floor(x + half) + N * Math.floor(z + half);
  // climb が階を切り替えるまでの境界幅では、通常経路と同じ側から踊り場を渡り続ける。
  return school && navBlocked.has(i) ? cell(x, z) : i;
}
function recoveryNext(start: number, goal: number) {
  if (start < 0 || goal < 0 || start === goal) return -1;
  planRecovery(goal);
  return recoveryHop[start];
}
export function recoveryStep(x: number, z: number, tx: number, tz: number) {
  const start = recoveryCell(x, z);
  return sameBand(start, recoveryNext(start, recoveryCell(tx, tz)));
}
export function recoveryDistance(x: number, z: number, tx: number, tz: number) {
  const start = recoveryCell(x, z), hop = recoveryNext(start, recoveryCell(tx, tz));
  if (hop < 0) return Math.hypot(tx - x, tz - z);
  // コストは移動先の階から読み、歩く距離だけを現在の階に投影する。
  const step = sameBand(start, hop);
  return recoveryCosts[hop] + Math.hypot(px(step) - x, pz(step) - z);
}

export function next(
  x: number,
  z: number,
  tx: number,
  tz: number,
  space: "walk" | "route" = "walk",
) {
  const a = cell(x, z);
  const b = cell(tx, tz);

  // 地下の出入りは verandaStep が中継するので、経路探索は使わない
  if (cryptOpen() && (inCrypt(x, z) || inCrypt(tx, tz))) return -1;
  if (a < 0 || b < 0) return -2;
  if (a === b) return -1;

  const hop = routes[b * L + a];

  // 経路を先読みする側は climb を呼ばないので、次の階のマスをそのまま返す。
  return hop < 0 ? -2 : space === "route" ? hop : sameBand(a, hop);
}
// 帯をまたぐ次のマスは、今いる帯の同じ場所のマスに直す（歩いて越えると帯が移る）
function sameBand(from: number, hop: number) {
  if (mapId !== "school" || hop < 0) return hop;
  const row = (i: number) => Math.floor(i / N / BAND) * BAND;
  return hop + (row(from) - row(hop)) * N;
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

function* buildCtAngles(): Generator<void, CtAngle[]> {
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
    if (!open[i] || jumpCells[i] || (school && stairCells.has(i))) continue;
    yield;

    const x = px(i);
    const z = pz(i);

    if (Math.abs(x) > half - 1.5 || Math.abs(z) > half - 1.5) continue;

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

      const sideX = Math.cos(ang);
      const sideZ = Math.sin(ang);

      const hitCenter = trace(
        x, eyeY, z,
        rx * 26, 0, rz * 26,
      );

      if (hitCenter * 26 < 2.2) continue;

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

      const nearBack = z < -half * 0.6 || lookZ < -half * 0.6;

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

// タイトル画面では少しずつ進め、試合開始が早ければ残りだけを同期計算する。
let angleSearch: ReturnType<typeof buildCtAngles> | undefined;
export function prepareCtAngles(budgetMs = Infinity) {
  if (ctAngles.length) return true;
  const search = angleSearch ??= buildCtAngles();
  const deadline = Number.isFinite(budgetMs) ? performance.now() + budgetMs : Infinity;
  do {
    const step = search.next();
    if (step.done) {
      ctAngles.push(...step.value);
      angleSearch = undefined;
      return true;
    }
  } while (deadline === Infinity || performance.now() < deadline);
  return false;
}

export function getCtAngles(): readonly CtAngle[] {
  prepareCtAngles();
  return ctAngles;
}
// ボット用：海の家のベランダの持ち場（[0]がA、[1]がB）
export const verandaSpots =
  mapId === "okinawa" ? [{ x: -23, z: -15.7 }, { x: 23, z: -15.7 }] : [];

// 経路探索は1階分しか扱えないので、階段の上り下りは中継点をたどる。
// direct は経路探索を使わず直進する。null なら通常の移動でよい
// 広間と屈曲部を順に通る。墓室の階段・石棺の手前で一度南側に回る。
const tunnelPath = [
  [-4.5, 14.6],
  [-4.5, 0],
  [11.5, -0.5],
  [11.5, -5.75],
  [21.5, -5.75],
  [21.5, -10],
];
function tunnelSegment(x: number, z: number) {
  let best = Infinity,
    index = 0;
  for (let i = 0; i < tunnelPath.length - 1; i++) {
    const [a, b] = tunnelPath[i],
      [c, d] = tunnelPath[i + 1];
    const dx = c - a,
      dz = d - b;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(x - a - t * dx, z - b - t * dz);
    if (distance < best) {
      best = distance;
      index = i;
    }
  }
  return index;
}

export function verandaStep(x: number, z: number, y: number, goalX: number, goalZ: number, goalY = 0) {
  const to = (px: number, pz: number, direct = true) => ({ x: px, z: pz, direct });
  if (mapId === "egypt") {
    const open = cryptOpen();
    const inside = y < -0.05 || onMidStairs(x, z);
    const targetBelow = goalY < -0.05 || (open && inCrypt(goalX, goalZ));
    const viaMid = (inside && (!open || !inCrypt(x, z))) || (targetBelow && (!open || !inCrypt(goalX, goalZ)));
    if (viaMid) {
      if (!inside && (Math.abs(x + 4.5) > 0.85 || z < 14 || z > 15.4)) return to(-4.5, 14.6, false);
      const start = inside ? tunnelSegment(x, z) : 0;
      const end = targetBelow ? tunnelSegment(goalX, goalZ) : -1;
      if (start === end) return to(goalX, goalZ);
      const dir = end > start ? 1 : -1;
      let i = dir > 0 ? start + 1 : start;
      if (Math.hypot(x - tunnelPath[i][0], z - tunnelPath[i][1]) < 0.55) {
        if (start + dir === end) return targetBelow ? to(goalX, goalZ) : to(-4.5, 14.6);
        i += dir;
      }
      return to(tunnelPath[i][0], tunnelPath[i][1]);
    }
  }
  if (cryptOpen()) {
    const c = egyptCrypt,
      lane = x < c.stairX,
      down = y < -0.05 || inCrypt(x, z),
      wanted = inCrypt(goalX, goalZ),
      mid = c.x0 + 1;
    if (down && wanted) return lane && z < c.stairEnd ? to(mid, c.stairEnd + 1) : to(goalX, goalZ);
    if (down) return lane ? to(mid, c.z0 - 0.7) : to(mid, c.stairEnd + 1);
    if (!wanted) return null;
    return Math.abs(x - mid) < 0.8 && z > c.z0 - 1.3 && z <= c.z0
      ? to(mid, c.stairEnd + 1)
      : to(mid, c.z0 - 0.7, false);
  }
  if (!verandaSpots.length) return null;
  const landing = stairHeight(goalX, goalZ, actorRadius) >= 2.6;
  const up = landing || (goalY >= 2.65 && mapFloor(goalX, goalZ, 1) !== undefined)
    ? { x: goalX, z: goalZ }
    : verandaSpots.find((p) => Math.hypot(p.x - goalX, p.z - goalZ) < 0.05);
  const k = x < 0 ? -1 : 1, // 今いる側の階段
    onDeck = y > 2.6 && Math.abs(x) > 17.9 && z >= -19 && z < -14.8,
    onStairs = y > 0.02 && groundAt(x, z) > 0.02;
  if (onDeck || onStairs) {
    const stay = up && Math.sign(up.x) === k;
    if (stay && landing && onStairs) return to(k * 19, -20);
    if (onDeck) {
      if (stay) return to(up.x, up.z);
      // 手すりに沿って階段の南側まで戻ってから、踊り場へ
      return Math.abs(x - k * 19) > 0.3 ? to(k * 19, -17) : to(k * 19, -20);
    }
    // 内側の手すりの端に引っかからないよう、階段の中央へ寄ってから下りる
    if (!stay) return z > -19.6 && Math.abs(x) > 17.9 ? to(k * 19, -20) : to(k * 11, -20);
    return Math.abs(x - k * 19) > 0.3 || y < 2.6 ? to(k * 19, -20) : to(k * 19, -17);
  }
  if (!up) return null;
  const side = Math.sign(up.x);
  if (x * side >= 10.8 && x * side <= 12.3 && Math.abs(z + 20) < 0.4) return to(side * 19, -20);
  return to(side * 11.5, -20, false);
}
