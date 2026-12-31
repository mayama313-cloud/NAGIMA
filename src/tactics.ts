// Tの戦術用の地形計算。壁の形と mapInfo だけから求めるので、マップが変わっても使える。
import {
  mapInfo, mapSize, mapId, near, botMaxRise, groundAt, next, px, pz, floorAt, blocked, clearSight, getCtAngles, prepareCtAngles,
  type CtAngle,
} from "./world.ts";

import { stairCells } from "./mapData.ts";

export type Pt = { x: number; z: number };
type Spot = Pt & { sees: number[]; value: number };
export type AttackRoute = { via: Pt; angle: Pt };
export type AttackPlan = {
  routes: AttackRoute[];
  site: Pt;
  entries: Spot[]; // 突入前の待機位置。[0]と[1]が十字（クロス）の組
  posts: Spot[]; // 突入後にサイトを制圧する位置
};

const cells: Pt[] = [];
for (let i = 0; i < mapSize * mapSize; i++)
  // 階段とその出入口は移動にのみ使い、待機・防衛で塞がない。
  if (!(mapId === "school" && stairCells.has(i)) && !blocked(px(i), pz(i)))
    cells.push({ x: px(i), z: pz(i) });

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

// 経路の長さ。到達できなければ Infinity
export function pathLength(from: Pt, to: Pt) {
  let { x, z } = from,
    total = 0;
  for (let i = 0; i < 300; i++) {
    const hop = next(x, z, to.x, to.z, "route");
    if (hop === -1) return total + Math.hypot(to.x - x, to.z - z);
    if (hop < 0) break;
    const stepZ = mapId === "school" ? near({ z }, { x: px(hop), y: 0, z: pz(hop) }).z : pz(hop);
    total += Math.hypot(px(hop) - x, stepZ - z);
    x = px(hop);
    z = pz(hop);
  }
  return Infinity;
}
// 爆風の外周にある退避先を全員で共有する。校舎の各階は同じ空間に投影する。
let exits: { x: number; z: number; radius: number; points: Pt[] } | undefined;
export function escapeRoute(from: Pt, x: number, z: number, radius: number) {
  if (!exits || exits.x !== x || exits.z !== z || exits.radius !== radius) {
    const points = cells.filter(c => {
      const d = dist(c, near(c, { x, y: 0, z }));
      return d >= radius && d < radius + 1.5;
    });
    exits = { x, z, radius, points };
  }
  let goal: Pt | undefined, length = Infinity;
  for (const point of exits.points) {
    if (dist(from, near(from, { ...point, y: 0 })) >= length) continue;
    const travel = pathLength(from, point);
    if (travel < length) {
      goal = point;
      length = travel;
    }
  }
  return goal && { goal, length };
}

export function sees(a: Pt, b: Pt) {
  const y = floorAt(a.x, a.z) + 1.6;
  return clearSight(a.x, y, a.z, b.x - a.x, floorAt(b.x, b.z) + 1.5 - y, b.z - a.z);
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
// Pair a mid-route waypoint with a position that can actually cover the plant.
function* attackRoutes(site: Pt, entry: Pt): Generator<void, AttackRoute[]> {
  const spawn = mapInfo.tSpawn, direct = pathLength(spawn, site);
  if (!Number.isFinite(direct)) return [];
  const waypoints: Pt[] = [], angles: Pt[] = [], closeAngles: Pt[] = [];
  for (const c of cells) {
    yield;
    const range = dist(c, site);
    const pool = range >= 5 ? angles : closeAngles;
    if (range >= 2.5 && range <= 14 && sees(c, site) &&
        pathLength(c, site) < range + 9 && pool.every(p => dist(c, p) >= 2))
      pool.push(c);
    if (dist(spawn, c) > direct * 0.5 || range < 10) continue;
    const travel = pathLength(spawn, c);
    if (Math.abs(travel - direct * 0.45) <= 1.5 && pathLength(c, site) + travel <= direct * 1.55 &&
        waypoints.every(p => dist(p, c) >= 3)) waypoints.push(c);
  }
  if (angles.length < 4) angles.push(...closeAngles);
  const options: (AttackRoute & { bearing: number; cost: number })[] = [];
  for (const via of waypoints) {
    const start = pathLength(spawn, via);
    for (const angle of angles) {
      yield;
      const travel = start + pathLength(via, angle);
      if (travel > direct * 1.45 || travel + pathLength(angle, site) > direct * 1.65) continue;
      options.push({ via, angle, bearing: Math.atan2(angle.x - site.x, angle.z - site.z),
        cost: travel + dist(angle, site) * 0.6 - cover(angle) * 3 });
    }
  }
  // A teammate holding a narrow passage can block the next bot indefinitely.
  function crosses(route: AttackRoute, point: Pt) {
    let { x, z } = route.via;
    for (let i = 0; i < 300; i++) {
      if (Math.hypot(x - point.x, z - point.z) < 1.2) return true;
      const hop = next(x, z, route.angle.x, route.angle.z, "route");
      if (hop < 0) return false;
      x = px(hop);
      z = pz(hop);
    }
    return true;
  }
  // Keep the approach to the plant open for the bomb carrier.
  const inWay = new Set(angles.filter(angle =>
    crosses({ via: spawn, angle: entry }, angle) || crosses({ via: entry, angle: site }, angle)));
  for (const option of options) if (inWay.has(option.angle)) option.cost += 50;
  const chosen: typeof options = [];
  while (chosen.length < 4) {
    let best, bestScore = -Infinity;
    for (const route of options) {
      let gap = 18, arc = Math.PI, nearby = 0;
      for (const other of chosen) {
        const separation = dist(route.via, other.via);
        if (separation < 10) nearby++;
        gap = Math.min(gap, separation);
        arc = Math.min(arc, Math.acos(Math.cos(route.bearing - other.bearing)));
      }
      if (arc < Math.PI / 6) continue;
      let score = gap * 1.6 + arc * 10 - route.cost * 0.55 - nearby * 9;
      if (score > bestScore) {
        yield;
        if (chosen.some(other => crosses(route, other.angle) || crosses(other, route.angle))) score -= 20;
        if (score <= bestScore) continue;
        bestScore = score;
        best = route;
      }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen.map(({ via, angle }) => ({ via, angle }));
}

function* buildPlan(site: Pt): Generator<void, AttackPlan> {
  const enemy = defenders(site).map(e => ({ ...e, eye: floorAt(e.x, e.z) + 1.5 }));
  function* spots(min: number, max: number, attackerSide: boolean) {
    const result: Spot[] = [];
    for (const c of cells) {
      const d = dist(c, site);
      if (d < min || d > max) continue;
      yield;
      const fromT = pathLength(mapInfo.tSpawn, c);
      if (!Number.isFinite(fromT) || (attackerSide && fromT >= pathLength(mapInfo.ctSpawn, c))) continue;
      const y = floorAt(c.x, c.z) + 1.6, seen: number[] = [];
      for (let i = 0; i < enemy.length; i++) {
        const e = enemy[i];
        if (clearSight(c.x, y, c.z, e.x - c.x, e.eye - y, e.z - c.z)) seen.push(i);
      }
      const value = Math.min(seen.length, 5) - Math.max(0, seen.length - 8) * 0.6 + cover(c) * 4;
      result.push({ ...c, sees: seen, value });
    }
    return result.sort((a, b) => b.value - a.value);
  }

  let outside = yield* spots(6, 15, true);
  if (outside.length < 6) outside = yield* spots(5, 20, false);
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
    routes: yield* attackRoutes(site, pair[0] ?? site),
    entries: pickSpread(outside, 4, 4, [...pair]),
    posts: pickSpread(yield* spots(1, 8, false), 5, 3.5),
  };
}
const plans = new Map<number, AttackPlan>();
const pendingPlans = new Map<number, ReturnType<typeof buildPlan>>();
function preparePlan(index: number, deadline: number) {
  if (plans.has(index)) return true;
  let work = pendingPlans.get(index);
  if (!work) pendingPlans.set(index, (work = buildPlan(mapInfo.sites[index])));
  do {
    const step = work.next();
    if (step.done) {
      plans.set(index, step.value);
      pendingPlans.delete(index);
      return true;
    }
  } while (deadline === Infinity || performance.now() < deadline);
  return false;
}
export function attackPlan(index: number) {
  preparePlan(index, Infinity);
  return plans.get(index)!;
}

// 戦術データはこのマップ内で再利用する。オンラインのBOTはサーバー側で動く。
let patrolIndex = 0, siteIndex = 0;
export function prepareTactics(budgetMs: number, bomb: boolean) {
  const deadline = performance.now() + budgetMs;
  if (!prepareCtAngles(budgetMs)) return 0;
  if (bomb) {
    while (siteIndex < mapInfo.sites.length && performance.now() < deadline) {
      if (!preparePlan(siteIndex, deadline)) break;
      ambushSpots(mapInfo.sites[siteIndex], mapInfo.tSpawn);
      siteIndex++;
    }
    return siteIndex / mapInfo.sites.length;
  }
  const patrol = mapInfo.patrol;
  while (patrolIndex < patrol.length && performance.now() < deadline) {
    const [x, z] = patrol[patrolIndex], [fx, fz] = patrol[(patrolIndex + 3) % patrol.length];
    ambushSpots({ x, z }, { x: fx, z: fz });
    patrolIndex++;
  }
  return patrolIndex / patrol.length;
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
// 今いる場所から見える「敵がいそうな角」のうち、最も警戒すべきもの
export function preaimTarget(from: Pt, heading: number, cleared: (i: number) => boolean) {
  const angles = getCtAngles();
  let best = -1,
    bestValue = -Infinity;
  const eyeY = floorAt(from.x, from.z) + 1.6;
  for (let i = 0; i < angles.length; i++) {
    const c = angles[i],
      d = dist(from, c);
    if (d < 3 || d > 28 || cleared(i)) continue;
    const off = Math.atan2(c.x - from.x, -(c.z - from.z)) - heading,
      turn = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
    if (turn > 1.55) continue; // 横〜後ろ寄りの無理な角は除外
    const targetY = floorAt(c.x, c.z) + 1.5;
    const clearToSpot = clearSight(from.x, eyeY, from.z, c.x - from.x, targetY - eyeY, c.z - from.z);
    if (!clearToSpot) continue;
    // 角のすぐ手前（0.6m手前）にも視線が通るか確認し、壁の縁に吸われにくくする
    const midX = c.x - ((c.x - from.x) / Math.max(0.001, d)) * 0.6;
    const midZ = c.z - ((c.z - from.z) / Math.max(0.001, d)) * 0.6;
    const midY = floorAt(midX, midZ) + 1.5;
    const clearBeforeCorner = clearSight(from.x, eyeY, from.z, midX - from.x, midY - eyeY, midZ - from.z);
    if (!clearBeforeCorner) continue;
    const value = c.score - d * 0.08 - turn * 1.2;
    if (value > bestValue) {
      bestValue = value;
      best = i;
    }
  }
  return best < 0 ? undefined : { index: best, x: angles[best].x, z: angles[best].z };
}

// ---- レベル6のボット用 ----
const ambushCache = new Map<string, Pt[]>();
// focus を撃てるが警戒されにくい場所。from は敵が来る方向
export function ambushSpots(focus: Pt, from: Pt) {
  const key = [focus.x, focus.z, from.x, from.z].map(Math.round).join();
  let found = ambushCache.get(key);
  if (found) return found;
  const common = getCtAngles().slice(0, 40), // よく使われる強ポジは避ける
    forward = Math.atan2(focus.x - from.x, focus.z - from.z);
  const spots = cells
    .filter((c) => dist(c, focus) >= 4 && dist(c, focus) <= 15 && sees(c, focus) &&
      common.every((a) => dist(a, c) >= 2) && Number.isFinite(pathLength(focus, c)))
    .map((c) => {
      const turn = Math.atan2(c.x - from.x, c.z - from.z) - forward,
        side = Math.min(1, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
      // 隠れ場所があり、進行方向の横にあって、遠くからは見えないほど良い
      return { ...c, sees: [], value: cover(c) * 3 + side * 2 + (sees(from, c) ? 0 : 1.5) };
    })
    .sort((a, b) => b.value - a.value);
  ambushCache.set(key, (found = pickSpread(spots, 6, 3)));
  return found;
}
// threat から見えない、近くの逃げ場所
export function retreatSpot(self: Pt, threat: Pt): Pt | undefined {
  const now = dist(self, threat);
  return cells
    .filter((c) => dist(c, self) <= 9 && dist(c, threat) >= now && !sees(threat, c))
    .sort((a, b) => dist(self, a) - dist(a, threat) * 0.3 - (dist(self, b) - dist(b, threat) * 0.3))
    .slice(0, 12)
    .find((c) => pathLength(self, c) <= 14);
}
// target への射線が通る場所(peek)と、そのすぐ横の隠れ場所(hide)
export function peekSpot(self: Pt, target: Pt, avoid?: Pt) {
  const near = cells
    .filter((c) => dist(c, self) <= 6 && dist(c, target) > 3 &&
      (!avoid || dist(c, avoid) >= 1.8) && sees(c, target))
    .sort((a, b) => dist(self, a) - dist(self, b))
    .slice(0, 40);
  for (const peek of near) {
    const hide = cells.find((h) => dist(h, peek) <= 1.5 && !sees(h, target) && pathLength(self, h) <= 9);
    if (hide) return { hide, peek };
  }
  return undefined;
}
// 設置・解除の音がした場所(target)を覗ける、一番近い場所。hide はそのすぐ横の隠れ場所
export function objectiveSpot(self: Pt, target: Pt, taken: Pt[]) {
  const near = cells
    .filter((c) => dist(c, target) > 3 && dist(c, target) <= 18 &&
      taken.every((t) => dist(c, t) >= 1.8))
    .sort((a, b) => dist(self, a) - dist(self, b));
  for (const peek of near) {
    if (!sees(peek, target) || !Number.isFinite(pathLength(self, peek))) continue;
    const hide = cells.find((h) => dist(h, peek) <= 1.5 && !sees(h, target) &&
      Number.isFinite(pathLength(self, h)));
    return { hide: hide ?? peek, peek };
  }
  return undefined;
}
export type CrateSpot = Pt & {
  floorY: number;
  distance: number;
  needsJump: boolean;
};

// 壁・障害物からどれくらい離れているか（最大 2.5m まで計測）
export function wallClearance(pt: Pt, floor = floorAt(pt.x, pt.z)): number {
  const step = 0.25;
  for (let r = 0.5; r <= 2.5; r += step) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      if (blocked(pt.x + Math.sin(a) * r, pt.z + Math.cos(a) * r, floor)) {
        return Math.max(0, r - step);
      }
    }
  }
  return 2.5;
}

// Walkable cells exclude crates. Check their tops and the approach separately.
export function nearbyCrateSpot(
  self: Pt,
  maxDist = 5,
  threat?: Pt,
  preference = 0.5,
  reachable: (x: number, z: number) => boolean = () => true,
): CrateSpot | undefined {
  const base = floorAt(self.x, self.z);
  let best: CrateSpot | undefined, bestScore = 0;
  for (let x = Math.floor(self.x - maxDist) + 0.5; x <= self.x + maxDist; x++) {
    for (let z = Math.floor(self.z - maxDist) + 0.5; z <= self.z + maxDist; z++) {
      const d = Math.hypot(x - self.x, z - self.z);
      if (d < 0.6 || d > maxDist) continue;
      const fy = floorAt(x, z), rise = fy - base, height = fy - groundAt(x, z);
      if (rise <= 0.22 || rise > botMaxRise || height <= 0.22 || blocked(x, z, fy)) continue;
      const score = height * (0.4 + 2.6 * preference) - d * 0.4 +
        (threat && sees({ x, z }, threat) ? 1 : 0);
      if (score <= bestScore || !reachable(x, z)) continue;
      bestScore = score;
      best = { x, z, floorY: fy, distance: d, needsJump: true };
    }
  }
  return best;
}

// 壁際を避けつつ、目標へ向かう中間ウェイポイントを探す
export function openLanePoint(
  self: Pt,
  goal: Pt,
  minClearance = 1.1,
): Pt | undefined {
  const totalD = dist(self, goal);
  if (totalD < 2) return undefined;
  const lookDist = Math.min(6, totalD * 0.6);
  const baseAngle = Math.atan2(goal.x - self.x, -(goal.z - self.z));

  let best: Pt | undefined;
  let bestScore = -Infinity;

  for (let k = -4; k <= 4; k++) {
    const a = baseAngle + k * 0.28;
    const cand: Pt = {
      x: self.x + Math.sin(a) * lookDist,
      z: self.z - Math.cos(a) * lookDist,
    };
    if (blocked(cand.x, cand.z, floorAt(self.x, self.z))) continue;
    const clr = wallClearance(cand);
    if (clr < minClearance) continue;
    const towardGoal = lookDist - dist(cand, goal);
    const score = towardGoal * 1.4 + clr * 1.2;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}
