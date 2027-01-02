type World = Pick<typeof import("./world.ts"), "walls" | "mapSize" | "mapId" | "canMoveTo" | "floorAt" | "trace" | "clearSight">;
type Point = { x: number; y: number; z: number };
type DuelPosition = { spawn: Point; peek: Point };
export type DuelPair = [DuelPosition, DuelPosition];

// Try both directions around every tall corner. The two points must be
// connected by a short, walkable strafe on the same floor.
function corners(world: World) {
  const points = [];
  for (const wall of world.walls) {
    if ((wall.low ?? wall.h) < 1.9) continue;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = wall.x + sx * wall.w / 2, z = wall.z + sz * wall.d / 2;
      for (const alongX of [false, true]) {
        if ((alongX ? wall.w : wall.d) < 1.2) continue;
        const path = [];
        for (let i = -5; i <= 5; i++) {
          const px = x + sx * (alongX ? i * 0.2 : 0.75);
          const pz = z + sz * (alongX ? 0.75 : i * 0.2);
          if (Math.max(Math.abs(px), Math.abs(pz)) >= world.mapSize / 2 - 1 ||
              !world.canMoveTo(px, pz, 0) || Math.abs(world.floorAt(px, pz)) > 0.01) break;
          path.push({ x: px, y: 0, z: pz });
        }
        if (path.length === 11) points.push({ spawn: path[0], peek: path[10] });
      }
    }
  }
  return points;
}

export function duelPositions(world: World, random = Math.random): DuelPair {
  const points = corners(world);
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [points[i], points[j]] = [points[j], points[i]];
  }
  function covered({spawn}: DuelPosition, target: Point) {
    const dx = target.x - spawn.x, dz = target.z - spawn.z;
    const dist = Math.hypot(dx, dz);
    // The player's own cover must stop the ray, including both shoulders.
    for (const edge of [0, -0.34, 0.34]) {
      const x = spawn.x + dz / dist * edge, z = spawn.z - dx / dist * edge;
      if (world.trace(x, 1.75, z, (target.x - x) / dist, -0.15 / dist, (target.z - z) / dist) > 3)
        return false;
    }
    return true;
  }
  for (const a of points) for (const b of points) {
    const dx = b.peek.x - a.peek.x, dz = b.peek.z - a.peek.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 8 || distance > 24 || !covered(a, b.peek) || !covered(b, a.peek) ||
        !covered(a, b.spawn) || !covered(b, a.spawn)) continue;
    if (world.clearSight(a.peek.x, 1.6, a.peek.z, dx, 0, dz) &&
        world.clearSight(a.peek.x, 1.25, a.peek.z, dx, 0, dz)) return [a, b];
  }
  throw Error("No covered duel positions on " + world.mapId);
}
