// Tの戦術用の地形計算。壁の形と mapInfo だけから求めるので、マップが変わっても使える。
import {
  mapInfo, next, px, pz, floorAt, blocked, trace, getCtAngles,
  type CtAngle,
} from "./world.ts";

export type Pt = { x: number; z: number };
type Spot = Pt & { sees: number[]; value: number };
export type AttackPlan = {
  site: Pt;
  entries: Spot[]; // 突入前の待機位置。[0]と[1]が十字（クロス）の組
  posts: Spot[]; // 突入後にサイトを制圧する位置
};

const cells: Pt[] = [];
for (let i = 0; i < 44 * 44; i++)
  if (!blocked(px(i), pz(i))) cells.push({ x: px(i), z: pz(i) });

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

// 経路の長さ。到達できなければ Infinity
export function pathLength(from: Pt, to: Pt) {
  let { x, z } = from,
    total = 0;
  for (let i = 0; i < 300; i++) {
    const hop = next(x, z, to.x, to.z);
    if (hop === -1) return total + Math.hypot(to.x - x, to.z - z);
    if (hop < 0) break;
    total += Math.hypot(px(hop) - x, pz(hop) - z);
    x = px(hop);
    z = pz(hop);
  }
  return Infinity;
}
export function sees(a: Pt, b: Pt) {
  const y = floorAt(a.x, a.z) + 1.6;
  return trace(a.x, y, a.z, b.x - a.x, floorAt(b.x, b.z) + 1.5 - y, b.z - a.z) >= 1;
}
// すぐ隠れられる方向の割合
function cover(p: Pt) {
  const floor = floorAt(p.x, p.z);
  let n = 0;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    if (blocked(p.x + Math.sin(a), p.z + Math.cos(a), floor)) n++;
  }
  return n / 8;
}
// サイトを守る側がいそうな場所（CT用の強ポジのうちサイトに近いもの）
function defenders(site: Pt): CtAngle[] {
  return getCtAngles()
    .filter((c) => dist(c, site) < 13)
    .sort((a, b) => b.score - a.score)
    .slice(0, 24);
}
// 条件に合う場所を、互いに離れた順に count 個選ぶ
function pickSpread(spots: Spot[], count: number, gap: number, picked: Spot[] = []) {
  for (const spot of spots) {
    if (picked.length >= count) break;
    if (picked.every((p) => dist(p, spot) >= gap)) picked.push(spot);
  }
  return picked;
}
function buildPlan(site: Pt): AttackPlan {
  const enemy = defenders(site);
  const spots = (min: number, max: number, attackerSide: boolean): Spot[] =>
    cells
      .filter((c) => {
        const d = dist(c, site);
        if (d < min || d > max) return false;
        const fromT = pathLength(mapInfo.tSpawn, c);
        return Number.isFinite(fromT) &&
          (!attackerSide || fromT < pathLength(mapInfo.ctSpawn, c));
      })
      .map((c) => {
        const seen = enemy.flatMap((e, i) => (sees(c, e) ? [i] : []));
        // 敵の位置を覗けるほど高く、一度に多くから見られる場所は低くする
        const value = Math.min(seen.length, 5) - Math.max(0, seen.length - 8) * 0.6 +
          cover(c) * 4;
        return { ...c, sees: seen, value };
      })
      .sort((a, b) => b.value - a.value);

  let outside = spots(6, 15, true);
  if (outside.length < 6) outside = spots(5, 20, false);
  // 十字：サイトへの角度が45度以上違う2点。同じ敵を両側から見られる組を優先
  const bearing = (p: Pt) => Math.atan2(p.x - site.x, p.z - site.z);
  let pair: Spot[] = outside.slice(0, 2),
    best = -Infinity;
  const top = outside.slice(0, 60);
  for (let i = 0; i < top.length; i++)
    for (let j = i + 1; j < top.length; j++) {
      const a = top[i], b = top[j];
      const angle = Math.abs(Math.atan2(
        Math.sin(bearing(a) - bearing(b)), Math.cos(bearing(a) - bearing(b))));
      if (angle < Math.PI / 4 || dist(a, b) < 5) continue;
      const common = a.sees.filter((k) => b.sees.includes(k)).length;
      const value = a.value + b.value + Math.min(common, 4) * 1.5;
      if (value > best) {
        best = value;
        pair = [a, b];
      }
    }
  return {
    site,
    entries: pickSpread(outside, 4, 4, [...pair]),
    posts: pickSpread(spots(1, 8, false), 5, 3.5),
  };
}
const plans = new Map<number, AttackPlan>();
export function attackPlan(index: number) {
  let plan = plans.get(index);
  if (!plan) plans.set(index, (plan = buildPlan(mapInfo.sites[index])));
  return plan;
}
// 設置後の守り位置：爆弾が見え、隠れやすく、互いに離れた場所
export function postPlantSpots(bomb: Pt) {
  const spots = cells
    .filter((c) => dist(c, bomb) >= 4 && dist(c, bomb) <= 13 && sees(c, bomb) &&
      Number.isFinite(pathLength(bomb, c)))
    .map((c) => ({ ...c, sees: [], value: cover(c) * 4 + Math.min(dist(c, bomb), 9) * 0.2 }))
    .sort((a, b) => b.value - a.value);
  return pickSpread(spots, 5, 4);
}
// 今いる場所から見える「敵がいそうな角」のうち、最も警戒すべきもの
export function preaimTarget(from: Pt, heading: number, cleared: (i: number) => boolean) {
  const angles = getCtAngles();
  let best = -1,
    bestValue = -Infinity;
  for (let i = 0; i < angles.length; i++) {
    const c = angles[i],
      d = dist(from, c);
    if (d < 3 || d > 28 || cleared(i)) continue;
    const off = Math.atan2(c.x - from.x, -(c.z - from.z)) - heading,
      turn = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
    if (turn > 2) continue; // 真後ろは見ない
    const value = c.score - d * 0.08 - turn * 1.2;
    if (value > bestValue && sees(from, c)) {
      bestValue = value;
      best = i;
    }
  }
  return best < 0 ? undefined : { index: best, x: angles[best].x, z: angles[best].z };
}
