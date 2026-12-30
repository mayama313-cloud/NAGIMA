import { FLASH, FRAG, SMOKE, MOLOTOV, makeNade, nadeTuning, predictNade } from "./grenade.ts";
import { attackPlan, wallClearance, type Pt } from "./tactics.ts";
import { floorAt, getCtAngles, mapInfo, next, px, pz } from "./world.ts";

export type GrenadeClue = Pt & {
  kind: "sound" | "objective" | "sighting" | "loss" | "opening";
  tick: number;
};
export type ThrowWatch = Pt & {
  land: Pt; type: number; tick: number; burst: number; until: number;
};
type Thrower = Pt & {
  id: number; team: number; y: number; eye: number; yaw: number;
  vx: number; vz: number; nade: number;
};
export const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
const facing = (a: Thrower, b: Pt) =>
  Math.cos(Math.atan2(b.x - a.x, a.z - b.z) - a.yaw);

// CTには攻撃側が選んだサイトを渡さない。全サイトの入口を候補にする。
export function openingTarget(a: Thrower, tick: number): GrenadeClue | undefined {
  let best: Pt | undefined, score = -Infinity;
  function consider(point: Pt) {
    const d = distance(a, point), forward = facing(a, point);
    if (d < 7 || d > 21 || forward < 0.65) return;
    const value = forward - Math.abs(d - 12) * 0.045 + Math.random() * 0.35;
    if (value > score) { best = point; score = value; }
  }
  for (const [index, site] of mapInfo.sites.entries()) {
    const plan = attackPlan(index);
    if (a.team === 2) {
      plan.entries.forEach(consider);
      for (const route of plan.routes) consider(route.via);
    } else {
      consider(site);
      plan.posts.forEach(consider);
    }
  }
  if (a.team === 1) getCtAngles().slice(0, 32).forEach(consider);
  if (best) return { x: best.x, z: best.z, kind: "opening", tick };
}

// 最終位置から地形に沿って数歩だけ進める。現在の敵座標や速度は参照しない。
function advance(from: Pt, toward: Pt, steps: number) {
  let point = from;
  for (let i = 0; i < steps; i++) {
    const hop = next(point.x, point.z, toward.x, toward.z, "route");
    if (hop < 0) break;
    point = { x: px(hop), z: pz(hop) };
  }
  return point;
}

export function grenadeTarget(a: Thrower, clue: GrenadeClue, age: number, skill: number) {
  const fixed = clue.kind === "objective" || clue.kind === "opening";
  let target: Pt = fixed ? clue : advance(clue, a, Math.min(4, Math.round(age * 1.4)));
  const d = distance(a, target);
  if (d < 5 || d > 24 || facing(a, target) < 0.55) return;
  if (a.nade === FLASH) {
    // 進行方向の曲がり角やサイト入口に到達する少し前に投げる。
    const approach = ((target.x - a.x) * a.vx + (target.z - a.z) * a.vz) / d;
    if (approach < 0.6 || d > 15 - 3 * skill) return;
    const entrance = advance(target, a, 2);
    if (wallClearance(entrance) >= 2.5 && wallClearance(target) >= 2.5 &&
        !mapInfo.sites.some(site => distance(site, target) <= site.half + 3)) return;
    target = entrance;
  } else if (a.nade === SMOKE) {
    // 射線の手前に煙を置き、移動できる空間を残す。
    const fraction = Math.min(0.82, 12 / d);
    target = { x: a.x + (target.x - a.x) * fraction, z: a.z + (target.z - a.z) * fraction };
  } else if (a.nade === MOLOTOV && clue.kind !== "objective") {
    const path = advance(target, a, 2);
    if (wallClearance(path) <= wallClearance(target)) target = path;
  } else if (a.nade === FRAG && clue.kind !== "objective") {
    const corner = getCtAngles().find(c => distance(c, target) < 3);
    if (corner) target = corner;
  }
  const error = 0.75 + (1 - skill) * 3 + age * 0.65;
  const angle = Math.random() * Math.PI * 2, offset = Math.sqrt(Math.random()) * error;
  return { x: target.x + Math.sin(angle) * offset, z: target.z + Math.cos(angle) * offset };
}

export function planThrow(a: Thrower, goal: Pt, dt: number, unsafe: (land: Pt) => boolean) {
  const yaw = Math.atan2(goal.x - a.x, a.z - goal.z);
  let best, miss = a.nade === FLASH ? 4 : 3;
  // 実投と同じ初速（走行分を含む）と衝突判定で、弱投・通常投を比較する。
  const close = distance(a, goal) < 12;
  for (const lob of [close, !close]) {
    for (const pitch of [-0.35, -0.1, 0.15, 0.42, 0.7]) {
      const land = predictNade(makeNade(a.nade, a.id, a.team, a.x, a.y + a.eye - 0.1, a.z,
        yaw, pitch + 0.12, lob ? nadeTuning.lobSpeed : nadeTuning.throwSpeed,
        a.vx * 0.6, a.vz * 0.6, true), dt);
      const delta = distance(land, goal);
      if (delta >= miss || Math.abs(land.y - floorAt(goal.x, goal.z, a.y)) > 2.5 ||
          distance(a, land) < (a.nade === FRAG ? 7 : 4) || unsafe(land)) continue;
      best = { lob, yaw, pitch, land };
      miss = delta;
      if (miss < 1) return best;
    }
  }
  return best;
}
