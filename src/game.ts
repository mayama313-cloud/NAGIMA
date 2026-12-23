import { floorAt, blocked, next, px, pz, ray, trace } from "./world.ts";
export const dt = 1 / 128,
  guns = ["AK", "AWP", "Pistol", "Deagle"],
  cap = [30, 5, 20, 7],
  damage = [39, 145, 27, 68],
  delay = [13, 175, 16, 32],
  kick = [0.016, 0.061, 0.008, 0.044];
export const names = [
  "YOU",
  "Sora",
  "Kite",
  "Nagi",
  "Haku",
  "Isla",
  "Reef",
  "Mina",
  "Rin",
  "Toma",
];
const patrol = [
  [-15, -9],
  [15, -9],
  [-20, 9],
  [20, 9],
  [0, 6],
  [0, -10],
  [-15, -17],
  [15, -17],
  [-13, 16],
  [13, 16],
];
const spawns: { x: number; z: number }[] = [];
for (let x = -20.5; x <= 21; x += 2)
  for (let z = -20.5; z <= 21; z += 2)
    if (!blocked(x, z, 0, 0.48) && !floorAt(x, z)) spawns.push({ x, z });
const pattern = [0, 1, -1, 2, 3, 4, 4, -2, -5, -6, -5, -3, 1, 4, 6];
class Actor {
  id: number;
  team = 0;
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  yaw = 0;
  pitch = 0;
  eye = 1.6;
  hp = 100;
  armor = 50;
  dead = 0;
  kills = 0;
  deaths = 0;
  gun = 0;
  ammo = new Int16Array(cap);
  cool = 0;
  reload = 0;
  bloom = 0;
  burst = 0;
  step = 0;
  target = -1;
  reaction = 0;
  goal = 0;
  path = -1;
  use = 0;
  flash = 0;
  safe = 0;
  tag = 0;
  approach = false;
  constructor(i: number) {
    this.id = i;
  }
}
export const actors = Array.from({ length: 10 }, (_, i) => new Actor(i)),
  p = actors[0];
export const input = {
  keys: new Set<string>(),
  mx: 0,
  my: 0,
  held: false,
  shot: false,
  zoom: false,
  slot: 0,
  jump: false,
  reload: false,
  sens: 1,
  mult: 0.75,
};
export function clear() {
  input.keys.clear();
  input.mx = input.my = input.slot = 0;
  input.held = input.shot = input.zoom = input.jump = input.reload = false;
}
export function mouse(x: number, y: number) {
  if (Math.abs(x) <= 300 && Math.abs(y) <= 300) {
    input.mx += x;
    input.my += y;
  }
}
export const state = {
  bomb: false,
  count: 8,
  primary: 0,
  side: 2,
  zoom: 0,
  time: 0,
  t: 0,
  ct: 0,
  carrier: -1,
  bx: 0,
  bz: 0,
  planted: false,
  site: 0,
  end: 0,
  winner: 0,
  tick: 0,
  kills: 0,
  killFx: 0,
  ace: false,
  hit: 0,
  hurt: 0,
  head: false,
  log: ["", "", "", ""],
  expiry: new Int32Array(4),
  sound: (
    _id: number,
    _x: number,
    _y: number,
    _z: number,
    _self: boolean,
    _ally = false,
  ) => {},
};
const s = state;
function sound(a: Actor, id: number) {
  s.sound(
    id,
    a.x,
    a.y + (id === 4 || id === 15 ? 0.08 : a.eye),
    a.z,
    a === p,
    a.team === p.team,
  );
}
export function equip(slot: number) {
  const g = slot === 1 ? s.primary : s.side;
  if (g !== p.gun) {
    p.gun = g;
    sound(p, 9);
    p.cool = Math.max(32, p.cool);
    p.reload = p.bloom = p.burst = s.zoom = 0;
  }
}
function spawn(a: Actor) {
  if (s.bomb) {
    a.x = ((a.id % 5) - 2) * 2.5;
    a.z = a.team === 1 ? 20 : -20;
  } else {
    let best = -1;
    for (const { x, z } of spawns) {
      let min = 60;
      for (let j = 0; j < s.count; j++) {
        const b = actors[j];
        if (a === b || !b.hp) continue;
        const dx = x - b.x,
          dz = z - b.z,
          d = Math.hypot(dx, dz),
          eye = b.y + b.eye;
        // Reject exposed shoulders as well as the centre, regardless of facing.
        if (
          d < 9 ||
          trace(b.x, eye, b.z, dx, 1.6 - eye, dz) >= 1 ||
          trace(b.x, eye, b.z, dx, 1.8 - eye, dz) >= 1 ||
          trace(
            b.x,
            eye,
            b.z,
            dx + (0.32 * dz) / d,
            1.5 - eye,
            dz - (0.32 * dx) / d,
          ) >= 1 ||
          trace(
            b.x,
            eye,
            b.z,
            dx - (0.32 * dz) / d,
            1.5 - eye,
            dz + (0.32 * dx) / d,
          ) >= 1
        ) {
          min = 0;
          break;
        }
        min = Math.min(min, d);
      }
      if (!min) continue;
      const score = min + Math.random() * 4;
      if (score > best) {
        a.x = x;
        a.z = z;
        best = score;
      }
    }
    if (best < 0) {
      a.hp = 0;
      a.dead = 32;
      return;
    }
  }
  a.tag = 0;
  a.approach = s.bomb && a.team === 1 && a !== p;
  a.hp = 100;
  a.armor = 50;
  a.eye = 1.6;
  a.yaw = a.z < 0 ? Math.PI : 0;
  a.y =
    a.vx =
    a.vy =
    a.vz =
    a.pitch =
    a.step =
    a.use =
    a.flash =
    a.reload =
    a.cool =
    a.dead =
    a.bloom =
    a.burst =
      0;
  a.target = a.path = -1;
  a.goal = Math.floor(Math.random() * patrol.length);
  a.safe = s.bomb ? 0 : 128;
  a.gun = a === p ? s.primary : a.id % 4;
  a.ammo.set(cap);
  if (a === p) {
    s.zoom = s.hit = s.hurt = 0;
    clear();
  }
}
function round() {
  s.end = s.winner = s.kills = s.killFx = 0;
  s.ace = false;
  s.time = 105 * 128;
  s.planted = false;
  s.site = Math.random() < 0.5 ? -15 : 15;
  s.carrier = s.bomb ? (p.team === 1 ? 0 : 5) : -1;
  for (let i = 0; i < s.count; i++) spawn(actors[i]);
}
export function start(bomb: boolean, team: number) {
  s.bomb = bomb;
  s.count = bomb ? 10 : 8;
  s.t = s.ct = s.tick = 0;
  s.expiry.fill(0);
  for (let i = 0; i < 10; i++) {
    const a = actors[i];
    a.team = bomb ? (i < 5 ? team : 3 - team) : i + 3;
    a.hp = a.kills = a.deaths = 0;
  }
  round();
}
export function spread(a: Actor) {
  const v = Math.sqrt(a.vx * a.vx + a.vz * a.vz);
  return (
    0.001 +
    (a.gun === 1 && (a !== p || !s.zoom) ? 0.14 : 0) +
    v * (a.gun === 2 ? 0.002 : a.gun === 0 ? 0.009 : 0.006) +
    a.bloom +
    (a.y > floorAt(a.x, a.z) + 0.01 ? 0.09 : 0)
  );
}
function shoot(a: Actor) {
  const g = a.gun,
    r = a === p ? spread(a) : 0.025 + 0.008 * g;
  const yaw = a.yaw + (Math.random() - 0.5) * r * 2,
    pitch = a.pitch + (Math.random() - 0.5) * r * 2;
  const dx = Math.sin(yaw) * Math.cos(pitch),
    dy = Math.sin(pitch),
    dz = -Math.cos(yaw) * Math.cos(pitch),
    y = a.y + a.eye;
  let dist = trace(a.x, y, a.z, dx, dy, dz),
    target = -1,
    head = false;
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (a === b || b.hp <= 0) continue;
    const h = ray(
      a.x,
      y,
      a.z,
      dx,
      dy,
      dz,
      b.x,
      b.y + b.eye,
      b.z,
      0.18,
      0.19,
      0.18,
    );
    const body = ray(
      a.x,
      y,
      a.z,
      dx,
      dy,
      dz,
      b.x,
      b.y + (b.eye - 0.18) / 2,
      b.z,
      0.31,
      (b.eye - 0.18) / 2,
      0.28,
    );
    if (Math.min(h, body) < dist) {
      target = i;
      dist = Math.min(h, body);
      head = h <= body;
    }
  }
  sound(a, g);
  a.ammo[g]--;
  a.cool = delay[g] + (a === p ? 0 : 24);
  a.safe = 0;
  a.flash = 6;
  if (a === p) {
    a.pitch = Math.min(1.53, a.pitch + kick[g]);
    a.yaw += g === 0 ? pattern[a.burst % 15] * 0.004 : 0;
    a.burst++;
    a.bloom = Math.min(
      0.14,
      a.bloom + (g === 3 ? 0.08 : g === 2 ? 0.009 : 0.018),
    );
  }
  if (target < 0) return;
  const b = actors[target];
  if (a.team === b.team || b.safe) return;
  const absorb = head ? 0 : Math.min(b.armor, Math.floor(damage[g] * 0.22));
  b.armor -= absorb;
  b.hp = Math.max(0, b.hp - (head ? damage[g] * 4 : damage[g] - absorb));
  b.tag = 48;
  if (b === p) {
    s.hurt = 32;
    sound(p, 12);
  }
  if (a === p) {
    s.hit = 22;
    s.head = head;
    if (head) sound(a, 5);
  }
  if (b.hp) return;
  b.dead = 320;
  b.deaths++;
  a.kills++;
  // Only living opponents can be hit and bomb rounds have no respawns.
  if (a === p) {
    s.kills++;
    s.ace = s.bomb && s.kills === 5;
    s.killFx = s.ace ? 300 : 130;
    sound(p, s.ace ? 14 : 13);
  }
  if (b === p) s.zoom = 0;
  if (s.carrier === target) {
    s.carrier = -1;
    s.bx = b.x;
    s.bz = b.z;
  }
  for (let j = 3; j > 0; j--) {
    s.log[j] = s.log[j - 1];
    s.expiry[j] = s.expiry[j - 1];
  }
  s.log[0] = logs[((a.id * 10 + target) * 4 + g) * 2 + Number(head)];
  s.expiry[0] = s.tick + 500;
}
const logs = Array.from(
  { length: 800 },
  (_, i) =>
    names[Math.floor(i / 80)] +
    "   " +
    guns[(i >> 1) % 4] +
    (i % 2 ? " ◇ " : "  ›  ") +
    names[(i >> 3) % 10],
);
function accelerate(v: number, target: number, f: number) {
  if (v * target < 0 && f === 0.24)
    return Math.sign(v) * Math.max(0, Math.abs(v) - 1.6);
  return v + (target - v) * f;
}
function move(a: Actor, x: number, z: number, v: number, silent = false) {
  const ground = floorAt(a.x, a.z),
    grounded = a.y <= ground + 0.001 && a.vy <= 0;
  const scale =
    (v * (1 - 0.48 * Math.min(1, a.tag / 28))) / (Math.hypot(x, z) || 1);
  // Brake in camera space so turning does not change diagonal stopping time.
  const c = Math.cos(a.yaw),
    d = Math.sin(a.yaw),
    f = a !== p ? 1 : grounded ? 0.24 : 0.06;
  const lateral = accelerate(a.vx * c + a.vz * d, (x * c + z * d) * scale, f);
  const forward = accelerate(a.vx * d - a.vz * c, (x * d - z * c) * scale, f);
  a.vx = lateral * c + forward * d;
  a.vz = lateral * d - forward * c;
  if (Math.hypot(a.vx, a.vz) < 1e-8) a.vx = a.vz = 0;
  const nx = a.x + a.vx * dt,
    nz = a.z + a.vz * dt;
  if (!blocked(nx, a.z, a.y) && floorAt(nx, a.z) <= a.y + 0.22) a.x = nx;
  else a.vx = 0;
  if (!blocked(a.x, nz, a.y) && floorAt(a.x, nz) <= a.y + 0.22) a.z = nz;
  else a.vz = 0;
  const floor = floorAt(a.x, a.z);
  if (grounded && Math.abs(ground - floor) <= 0.22) a.y = floor;
  else {
    a.vy -= 18 * dt;
    a.y += a.vy * dt;
    if (a.y <= floor) {
      if (a.vy < -3) sound(a, 10);
      a.vy = 0;
      a.y = floor;
    }
  }
  if (a.y === floor && (a.step += Math.hypot(a.vx, a.vz) * dt) > 2.15) {
    if (!silent) sound(a, floor > 0 ? 15 : 4);
    a.step = 0;
  }
}
function player() {
  const k = input.keys,
    speed = input.sens * 0.002 * (s.zoom ? input.mult / (s.zoom * 2) : 1);
  p.yaw += input.mx * speed;
  p.pitch = Math.max(-1.53, Math.min(1.53, p.pitch - input.my * speed));
  input.mx = input.my = 0;
  if (input.slot) equip(input.slot);
  if (input.zoom && p.gun === 1) s.zoom = (s.zoom + 1) % 3;
  const x = +k.has("KeyD") - +k.has("KeyA"),
    z = +k.has("KeyW") - +k.has("KeyS"),
    c = Math.cos(p.yaw),
    d = Math.sin(p.yaw);
  const slow = k.has("ShiftLeft") || k.has("ShiftRight"),
    low = k.has("ControlLeft") || k.has("ControlRight");
  p.eye += ((low ? 1.07 : 1.6) - p.eye) * 0.24;
  if (input.jump && p.y === floorAt(p.x, p.z)) {
    p.vy = 5.8;
    sound(p, 11);
  }
  // Opposing held keys also brake when the first key has not yet been released.
  if (
    p.y === floorAt(p.x, p.z) &&
    ((!x && k.has("KeyD")) || (!z && k.has("KeyW")))
  ) {
    const side = p.vx * c + p.vz * d,
      front = p.vx * d - p.vz * c;
    const cut = (v: number) => Math.sign(v) * Math.min(1.6, Math.abs(v));
    const sx = !x && k.has("KeyD") ? cut(side) : 0,
      sz = !z && k.has("KeyW") ? cut(front) : 0;
    p.vx -= c * sx + d * sz;
    p.vz -= d * sx - c * sz;
  }
  move(
    p,
    x * c + z * d,
    x * d - z * c,
    (low ? 1.85 : slow ? 2.55 : 5.8) * (s.zoom ? 0.46 : 1),
    slow || low,
  );
  if (input.reload && p.ammo[p.gun] < cap[p.gun] && !p.reload) {
    p.reload = 230;
    sound(p, 6);
  }
  if (
    (input.shot || (input.held && p.gun === 0)) &&
    !p.cool &&
    !p.reload &&
    p.ammo[p.gun]
  )
    shoot(p);
  input.slot = 0;
  input.shot = input.jump = input.zoom = input.reload = false;
}
function bot(a: Actor) {
  let nearest = Infinity,
    enemy = -1;
  if ((s.tick + a.id) % 6 === 0) {
    for (let j = 0; j < s.count; j++) {
      const b = actors[j];
      if (b.team === a.team || b.hp <= 0 || b.safe) continue;
      const x = b.x - a.x,
        z = b.z - a.z,
        y = b.eye + b.y - 0.24 - a.eye - a.y,
        d = x * x + z * z;
      if (d < nearest && trace(a.x, a.y + a.eye, a.z, x, y, z) >= 1) {
        enemy = j;
        nearest = d;
      }
    }
    if (enemy !== a.target) {
      a.target = enemy;
      a.reaction = 40 + Math.floor(Math.random() * 50);
    }
  }
  const b = actors[a.target];
  if (b && b.hp > 0) {
    const x = b.x - a.x,
      z = b.z - a.z;
    a.yaw = Math.atan2(x, -z);
    a.pitch = Math.atan2(
      b.eye + b.y - 0.32 - a.eye - a.y,
      Math.sqrt(x * x + z * z),
    );
    if (--a.reaction <= 0 && !a.cool && !a.reload && a.ammo[a.gun]) shoot(a);
    if (!s.planted || a.team === 1) {
      move(a, 0, 0, 0);
      return;
    }
  }
  let [x, z] = patrol[a.goal];
  if (s.bomb) {
    if (s.planted || (s.carrier < 0 && a.team === 1)) {
      x = s.bx;
      z = s.bz;
    } else if (a.team === 1) {
      x = s.site + (s.carrier === a.id ? 0 : (a.id % 3) - 1);
      z = -9;
      if (a.approach) {
        const lane = a.id % 3;
        x = Math.sign(s.site) * [20, 14, 6][lane];
        z = lane === 2 ? -5 : 3;
        if (Math.hypot(a.x - x, a.z - z) < 0.8) a.approach = false;
      }
    } else {
      x = a.id % 2 ? 15 : -15;
      z = a.id % 5 < 2 ? -17 : -9 + (a.id % 3);
    }
  } else if (Math.abs(x - a.x) + Math.abs(z - a.z) < 1) {
    a.goal = Math.floor(Math.random() * patrol.length);
    a.path = -1;
    [x, z] = patrol[a.goal];
  }
  if (
    a.path < 0 ||
    Math.abs(px(a.path) - a.x) + Math.abs(pz(a.path) - a.z) < 0.09
  )
    a.path = next(a.x, a.z, x, z);
  if (a.path >= 0) {
    x = px(a.path);
    z = pz(a.path);
  }
  x -= a.x;
  z -= a.z;
  if (!b) a.yaw = Math.atan2(x, -z);
  move(a, x, z, x * x + z * z < 0.002 ? 0 : 3.5);
}
function win(team: number) {
  s.winner = team;
  s.end = 410;
  if (team === 1) s.t++;
  else s.ct++;
}
function objective() {
  let t = 0,
    ct = 0;
  for (let i = 0; i < 10; i++) {
    const a = actors[i];
    if (!a.hp) continue;
    if (a.team === 1) t++;
    else ct++;
    const close =
      (a.x - s.bx) ** 2 + (a.z - s.bz) ** 2 < 4 &&
      Math.abs(a.y - floorAt(s.bx, s.bz)) < 1 &&
      trace(
        a.x,
        a.y + 0.7,
        a.z,
        s.bx - a.x,
        floorAt(s.bx, s.bz) - a.y - 0.5,
        s.bz - a.z,
      ) >= 1;
    if (!s.planted && s.carrier < 0 && a.team === 1 && close) s.carrier = i;
    const can = s.planted
      ? a.team === 2 && close
      : s.carrier === i &&
        Math.abs(Math.abs(a.x) - 15) < 3 &&
        Math.abs(a.z + 9) < 3;
    if (
      can &&
      a.y === floorAt(a.x, a.z) &&
      (i !== 0 || input.keys.has("KeyE"))
    ) {
      if (++a.use >= (s.planted ? 640 : 384)) {
        if (s.planted) {
          win(2);
          return;
        }
        s.planted = true;
        s.bx = a.x;
        s.bz = a.z;
        s.carrier = -1;
        s.time = 40 * 128;
        a.use = 0;
      }
    } else a.use = 0;
  }
  if (s.planted && s.time % (s.time < 640 ? 32 : 128) === 0)
    s.sound(7, s.bx, 0.2, s.bz, false);
  if (!ct || (s.planted && s.time <= 0)) win(1);
  else if (!s.planted && (!t || s.time <= 0)) win(2);
}
export function tick() {
  s.tick++;
  if (s.killFx) s.killFx--;
  if (s.end) {
    if (--s.end === 0) round();
    return;
  }
  if (s.hit) s.hit--;
  if (s.hurt) s.hurt--;
  if (s.bomb) s.time--;
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (!a.hp) {
      if (!s.bomb && --a.dead === 0) spawn(a);
      continue;
    }
    if (a.tag) a.tag--;
    if (a.cool) a.cool--;
    if (a.safe) a.safe--;
    if (a.flash) a.flash--;
    a.bloom = Math.max(0, a.bloom - (a.gun === 3 ? 0.00085 : 0.0012));
    if (!a.bloom) a.burst = 0;
    if (a.reload && !--a.reload) a.ammo[a.gun] = cap[a.gun];
    if (!a.ammo[a.gun] && !a.reload) {
      a.reload = 230;
      sound(a, 6);
    }
    if (i === 0) player();
    else bot(a);
  }
  if (s.bomb) objective();
}
