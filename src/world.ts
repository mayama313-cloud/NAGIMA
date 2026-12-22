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
for (const s of [-1, 1]) {
  wall(23 * s, 0, 2, 48, 7);
  wall(0, 23 * s, 44, 2, 7);
  wall(7 * s, -13, 6, 6, 6);
  wall(7 * s, -2, 6, 8, 7);
  wall(7 * s, 11, 6, 10, 6);
  wall(18 * s, 4, 8, 3);
  wall(13 * s, 12, 3, 3, 2.6);
  wall(19 * s, -13, 3, 3, 2.5);
  wall(12 * s, -5, 3, 3, 2.5);
  wall(2 * s, 9 * s, 2, 3, 2.2);
  wall(9 * s, 18 * s, 4, 2, 2);
}
wall(0, 0, 2, 2, 1.15);
export function blocked(x: number, z: number, y = 0, r = 0.34) {
  for (let i = 0; i < walls.length; i++) {
    const b = walls[i];
    if (
      y < b.h &&
      Math.abs(x - b.x) < b.w / 2 + r &&
      Math.abs(z - b.z) < b.d / 2 + r
    )
      return true;
  }
  return false;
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
  const a = (cx - w - x) / (dx || 1e-10),
    b = (cx + w - x) / (dx || 1e-10),
    c = (cy - h - y) / (dy || 1e-10),
    e = (cy + h - y) / (dy || 1e-10),
    f = (cz - d - z) / (dz || 1e-10),
    g = (cz + d - z) / (dz || 1e-10);
  const near = Math.max(0, Math.min(a, b), Math.min(c, e), Math.min(f, g));
  return near <= Math.min(Math.max(a, b), Math.max(c, e), Math.max(f, g))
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
      ray(x, y, z, dx, dy, dz, b.x, b.h / 2, b.z, b.w / 2, b.h / 2, b.d / 2),
    );
  }
  return t;
}
// One shared next-hop table for all destinations on a metre grid.
const N = 44,
  L = N * N,
  routes = new Int16Array(L * L).fill(-1),
  queue = new Int16Array(L),
  open = new Uint8Array(L);
export const px = (i: number) => (i % N) - 21.5,
  pz = (i: number) => Math.floor(i / N) - 21.5;
for (let i = 0; i < L; i++) open[i] = +!blocked(px(i), pz(i));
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
      if (!open[b] || routes[base + b] >= 0 || Math.abs(px(a) - px(b)) > 1)
        continue;
      routes[base + b] = a;
      queue[end++] = b;
    }
  }
}
function cell(x: number, z: number) {
  const a = Math.floor(x + 22) + N * Math.floor(z + 22);
  if (open[a]) return a;
  for (let i = 0; i < 4; i++) if (open[a + offsets[i]]) return a + offsets[i];
  return 0;
}
export function next(x: number, z: number, tx: number, tz: number) {
  const a = cell(x, z),
    b = cell(tx, tz);
  return a === b ? -1 : routes[b * L + a];
}
