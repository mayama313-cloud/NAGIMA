import { blocked, clearSight, mapInfo, near } from "./world.ts";
import type { Pt } from "./tactics.ts";

export const syncRadius = 5;
export const slowSpeed = 1.85;
export type Pace = "run" | "walk" | "slow" | "stop";
type Point = Pt & { y: number };
const peekReach = 1.25;
export function newPace() {
  return {
    mode: "stop" as Pace, solo: "run" as Pace, tick: -1,
    contact: -1, urgent: -1, terrain: 0, nextCheck: 0, syncTick: -10,
    quietRestart: false,
    nextPeek: 0, peek: undefined as (Point & { ux: number; uz: number; until: number }) | undefined,
    sound: undefined as (Pt & { tick: number; gun: boolean }) | undefined,
  };
}

// 実際の敵の座標は使わず、一歩先で初めて射線が通る場所を探す。
export function openingAhead(a: Point & { eye: number }, ux: number, uz: number, clue?: Point,
  allowed?: (p: Point) => boolean) {
  const x = a.x + ux * peekReach, z = a.z + uz * peekReach, eye = a.y + a.eye;
  if (!clearSight(a.x, eye, a.z, x - a.x, 0, z - a.z)) return;
  const opens = (p: Point) =>
    !clearSight(a.x, eye, a.z, p.x - a.x, p.y + 1.5 - eye, p.z - a.z) &&
    clearSight(x, eye, z, p.x - x, p.y + 1.5 - eye, p.z - z);
  if (clue) {
    const target = near(a, clue);
    return opens(target) ? target : undefined;
  }
  for (const side of [-1, 1]) {
    // 連続した壁や開けた通路では走り直さない。
    if (clearSight(a.x, eye, a.z, -uz * side * 3, 0, ux * side * 3)) continue;
    for (const distance of [5, 3]) {
      const target = { x: x - uz * side * distance, y: a.y, z: z + ux * side * distance };
      if ((!allowed || allowed(target)) && opens(target)) return target;
    }
  }
}

// Sample both sides now and ahead. A wall ending or beginning beside the route
// is a corner. A continuous wall on just one side is not a choke point.
export function approachRisk(a: Pt & { y: number }, ux: number, uz: number) {
  let risk = 0;
  for (const site of mapInfo.sites) {
    const edge = (d: number) => Math.max(Math.abs(a.x + ux * d - site.x),
      Math.abs(a.z + uz * d - site.z)) - site.half;
    const here = edge(0);
    if (here >= -1 && here < 6 && edge(2) < here)
      risk = Math.max(risk, 0.82 - Math.max(0, here) * 0.052);
  }
  const wall = (d: number, side: number) => blocked(
    a.x + ux * d - uz * side, a.z + uz * d + ux * side, a.y + 0.35, 0.24, 1.1);
  const left = wall(0, -1.45), right = wall(0, 1.45);
  for (const d of [1.4, 3.2]) {
    const l = wall(d, -1.45), r = wall(d, 1.45);
    if (left !== l || right !== r) risk = Math.max(risk, d < 2 ? 0.76 : 0.59);
    if (l && r) risk = Math.max(risk, 0.66);
  }
  return risk;
}

export function clueRisk(a: Pt, ux: number, uz: number, clue: Pt, age: number, lifetime: number) {
  if (age < 0 || age >= lifetime) return 0;
  const dx = clue.x - a.x, dz = clue.z - a.z, d = Math.hypot(dx, dz);
  const forward = (dx * ux + dz * uz) / (d || 1);
  return (1 - age / lifetime) * Math.max(0, 1 - d / 42) * (1 + forward * 0.24);
}
