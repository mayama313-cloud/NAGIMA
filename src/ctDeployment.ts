import { actorRadius, blocked, canMoveTo, floorAt, groundAt, mapId, mapInfo, next, px, pz } from "./world.ts";
import { pathLength, sees, type Pt } from "./tactics.ts";

export type CtPost = Pt & {
  site: number | "mid" | "push"; arrived: boolean; look: Pt;
  sprintTick?: number;
  waypoint?: Pt & { until: number };
};
type Defender = Pt & { ctPost?: CtPost };
const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

export function insideSite(a: Pt, index: number) {
  const site = mapInfo.sites[index];
  return Math.max(Math.abs(a.x - site.x), Math.abs(a.z - site.z)) < site.half;
}

// The route graph moves one cell on one axis at a time. Cut across open
// ground only when the entire character can walk the segment on this floor.
export function sprintWaypoint(a: Pt & { y: number }, post: CtPost, now: number) {
  if (post.waypoint && now < post.waypoint.until && distance(a, post.waypoint) > 1)
    return post.waypoint;
  const path: Pt[] = [];
  let point: Pt = a;
  for (let i = 0; i < 16; i++) {
    const hop = next(point.x, point.z, post.x, post.z, "route");
    if (hop < 0) break;
    const cell = { x: px(hop), z: pz(hop) };
    if (distance(point, cell) > 2 || Math.abs(floorAt(cell.x, cell.z) - a.y) > 0.2) break;
    point = cell;
    path.push(point);
  }
  function reachable(p: Pt) {
    const steps = Math.ceil(distance(a, p) / 0.2);
    for (let j = 1; j <= steps; j++) {
      const x = a.x + (p.x - a.x) * j / steps, z = a.z + (p.z - a.z) * j / steps;
      if (!canMoveTo(x, z, a.y) || Math.abs(floorAt(x, z, a.y) - a.y) > 0.2) return false;
    }
    return true;
  }
  for (let i = path.length - 1; i > 0; i--) {
    let p = path[i];
    if (!reachable(p)) continue;
    // Approach the inside of the next turn without clipping the corner.
    const turn = path[i + 1], margin = 0.5 - actorRadius - 0.02;
    if (turn) {
      const edge = { x: p.x + (turn.x - p.x) * margin, z: p.z + (turn.z - p.z) * margin };
      if (reachable(edge)) p = edge;
    }
    return post.waypoint = { ...p, until: now + 8 };
  }
  post.waypoint = undefined;
}

// School uses a separate coordinate band for each floor. Egypt's center is a pyramid.
function midCenter(): Pt {
  if (mapId === "school") return { x: -6, z: 12 };
  if (mapId === "egypt") return { x: Math.random() < 0.5 ? -9 : 9, z: 0 };
  return { x: 0, z: 0 };
}

export function reachedPost(a: Pt, post: CtPost) {
  return typeof post.site === "number" ? insideSite(a, post.site) : distance(a, post) < 1.2;
}

function positions(site: Pt & { half: number }) {
  const cells: Pt[] = [];
  for (let x = Math.floor(site.x - site.half) + 0.5; x < site.x + site.half; x++) {
    for (let z = Math.floor(site.z - site.half) + 0.5; z < site.z + site.half; z++) {
      if (Math.max(Math.abs(x - site.x), Math.abs(z - site.z)) < site.half && !blocked(x, z, groundAt(x, z))) cells.push({ x, z });
    }
  }
  return cells;
}

// Watch a visible section of the attackers' approach, including bends near the site.
function sightLine(post: Pt, others: CtPost[]) {
  let look = mapInfo.tSpawn, best = -Infinity;
  const consider = (p: Pt, bonus: number) => {
    const d = distance(post, p);
    if (d < 2 || d > 18 || !sees(post, p)) return;
    const score = bonus + Math.min(d, 12) - others.filter(o => distance(o.look, p) < 4).length * 7;
    if (score > best) { best = score; look = p; }
  };
  let point = mapInfo.tSpawn;
  for (let i = 0; i < 200; i++) {
    const hop = next(point.x, point.z, post.x, post.z, "route");
    if (hop < 0) break;
    point = { x: px(hop), z: pz(hop) };
    consider(point, 9);
  }
  for (const [x, z] of mapInfo.patrol) consider({ x, z }, 3);
  for (let i = 0; i < 16; i++) {
    const angle = Math.PI * i / 8;
    for (const d of [10, 6, 3]) {
      const x = post.x + Math.cos(angle) * d, z = post.z + Math.sin(angle) * d;
      if (!blocked(x, z, groundAt(x, z))) consider({ x, z }, 0);
    }
  }
  return look;
}

// At most five defenders and three sites. Minimize total walking distance among
// balanced assignments instead of letting each defender choose independently.
export function assignCtPosts(bots: Defender[], previous: Pt[] = [], push = false) {
  const sites = mapInfo.sites.map(positions);
  const areas: CtPost["site"][] = sites.map((_, i) => i);
  if (bots.length > sites.length) {
    areas.push("mid");
    sites.push(positions({ ...midCenter(), half: 2 }));
  }
  if (push && bots.length > sites.length) {
    areas.push("push");
    sites.push(positions({ ...mapInfo.tSpawn, half: 3 }));
  }
  const costs = bots.map(a => sites.map(cells => cells.map(p => pathLength(a, p))));
  const nearest = costs.map(row => row.map(ds => Math.min(...ds)));
  const counts = sites.map(() => 0), choices: number[] = [];
  const limit = Math.ceil(bots.length / sites.length);
  let best = Infinity, assignment: number[] = [];
  function assign(i: number, total: number) {
    if (total >= best) return;
    if (i === bots.length) {
      if (Math.max(...counts) - Math.min(...counts) > 1) return;
      best = total;
      assignment = choices.slice();
      return;
    }
    for (let j = 0; j < sites.length; j++) {
      if (counts[j] >= (typeof areas[j] === "number" ? limit : 1)) continue;
      choices[i] = j;
      counts[j]++;
      assign(i + 1, total + nearest[i][j]);
      counts[j]--;
    }
  }
  assign(0, 0);
  for (const [site, cells] of sites.entries()) {
    const posts: CtPost[] = [];
    const ids = bots.map((_, i) => i).filter(i => assignment[i] === site)
      .sort((a, b) => nearest[a][site] - nearest[b][site]);
    for (const id of ids) {
      let value = Infinity, goal = cells[0];
      for (const [k, cell] of cells.entries()) {
        const gap = Math.min(...posts.map(p => distance(p, cell)));
        const travel = costs[id][site][k];
        if (!Number.isFinite(travel)) continue;
        const lastGap = Math.min(...previous.map(p => distance(p, cell)));
        // Keep teammates spread out, then prefer fresh angles over a shorter walk.
        const score = 30 * Math.max(0, 2.5 - gap) + 8 * Math.max(0, 2 - lastGap)
          + 0.35 * (travel - nearest[id][site]) + Math.random() * 9;
        if (score < value) { goal = cell; value = score; }
      }
      const post = { ...goal, site: areas[site], arrived: false, look: sightLine(goal, posts) };
      bots[id].ctPost = post;
      posts.push(post);
    }
  }
}
