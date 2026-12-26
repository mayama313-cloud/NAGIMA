import { tickMs } from "./wire.ts";
import { latency } from "./latency.ts";
import {
  floorAt,
  ceilingAt,
  standingHeight,
  blocked,
  canMoveTo,
  actorRadius,
  recoveryStep,
  next,
  px,
  pz,
  ray,
  trace,
  penetrate,
  topAt,
  carve,
  resetWalls,
  isBroken,
  type Surface,
  getCtAngles,
  mapInfo,
  mapSize,
  type CtAngle,
} from "./world.ts";
import {
  attackPlan,
  pathLength,
  postPlantSpots,
  preaimTarget,
  ambushSpots,
  retreatSpot,
  peekSpot,
  objectiveSpot,
  nearbyCrateSpot,
  openLanePoint,
  wallClearance,
  type Pt,
} from "./tactics.ts";
import { legPose } from "./pose.ts";
import {
  nades, zones, nadeNames, nadePrices, nadeTuning, FLASH, FRAG, SMOKE, MOLOTOV,
  makeNade, stepNade, predictNade, smokeBlocks, clearNades, addBlast, type Nade,
} from "./grenade.ts";

export const dt = 1 / 128,
  guns = ["AK", "AWP", "Pistol", "Deagle", "BirdStone", "M4A1", "Quarten"],
  weaponPrices = [3500, 4000, 0, 1000, 2000, 2800, 4500],
  armorPrice = 1000,
  bruteArmorPrice = 4000,
  crackArmorPrice = 5000,
  cap = [30, 5, 9, 7, 6, 20, 25],
  damage = [39, 145, 27, 68, 13, 35, 65], // BirdStoneは1発あたり
  headDamage = [206, 260, 88, 182, 26, 140, 255],
  delay = [13, 175, 16, 32, 110, 11, 24],
  equipTicks = [52, 103, 13, 26, 77, 48, 60],
  kick = [0.026, 0.071, 0.018, 0.044, 0.05, 0.02, 0.028];
// 銃の貫通力（AK, AWP, Pistol, Deagle, BirdStone, M4A1）。壁の材質は world.ts の materials
export const penetrationPower = [0.75, 1.5, 0.25, 1.2, 0.3, 0.6, 1.35];
// BirdStoneが弾を1発込める時間（他の銃の全弾装填は reloadTicks）
export const reloadTicks = 230,
  shellReloadTicks = 64;
// 予備の数。BirdStoneは弾の数、それ以外はマガジンの本数
export const reserveMax = [3, 2, 3, 2, 32, 3, 3];
export const reloadTimeOf = (gun: number) =>
  gun === 4 ? shellReloadTicks : gun === 5 ? 200 : gun === 6 ? 290 : reloadTicks;
const isRifle = (gun: number) => gun === 0 || gun === 5;
// 壁の弾痕。描画は view.ts
export const impacts = Array.from({ length: 192 }, () => ({
  serial: 0, tick: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0,
  kind: 0, chip: 0, wallHeight: 0,
}));
let impactSerial = 0;
// 弾が当たった場所の血しぶき。描画は view.ts
export const bloodHits = Array.from({ length: 64 }, () => ({
  serial: 0, tick: 0, target: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, head: false,
}));
let bloodSerial = 0;
// 弾が壁を削る半径(m)
const carveRadius = [0.38, 0.55, 0.32, 0.5, 0.32, 0.36, 0.44];
// 壊れた部分に残っている弾痕を消す
function removeFloatingMarks() {
  for (const m of impacts)
    if (m.serial && isBroken(m.x - m.nx * 0.05, m.y - m.ny * 0.05, m.z - m.nz * 0.05)) m.serial = 0;
}
function clearImpacts() {
  resetWalls();
  for (const impact of impacts) impact.serial = 0;
  for (const hit of bloodHits) hit.serial = 0;
}
// stillTicks以上止まった後は、quietDistance(m)走るまで足音が鳴らない
export const footstepTuning = { stepDistance: 2.15, quietDistance: 1.1, stillTicks: 32 };
export const shotgunPellets = 10;
export const isPrimary = (gun: number) => gun === 0 || gun === 1 || gun === 4 || gun === 5 || gun === 6;
// BirdStoneの散弾が収まる円の半径（ラジアン）
export const shotgunCone = (a: Actor) => 0.055 + (spread(a) - 0.001) * 0.5;
export type DroppedWeapon = {
  id: number;
  gun: number; // 投げものの場合は -1
  nade: number;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  ammo: number; // 落とした時点の残弾
  reserve: number; // 落とした時点の予備
};
export const droppedWeapons: DroppedWeapon[] = [];
let nextDropId = 1;
export const tracers = Array.from({ length: 96 }, () => ({
  serial: 0,
  tick: 0,
  team: 0,
  shooter: 0,
  gun: 0,
  x: 0,
  y: 0,
  z: 0,
  endX: 0,
  endY: 0,
  endZ: 0,
}));
let tracerSerial = 0;
export const dropPhysicsTuning = {
  throwSpeed: 3.2,
  gravity: 18,
  airDrag: 5,
  groundDrag: 10,
  stopSpeed: 0.12,
  handForward: 0.55,
  handHeight: 0.9,
};
export const movementTuning = {
  groundAccelerationRate: -Math.log(0.05) / 0.5,
  counterBrakeAcceleration: 48,
  counterAccelerationRate: -Math.log(0.05) / 0.2,
  releaseDecelerationRate: 12,
  airControlGain: 0.06,
  knifeSpeedMultiplier: 1.08,
  runSpeed: 4.3,
  walkSpeed: 2.55,
  crouchSpeed: 1.85,
};
export const knifeStats = {
  slashDamage: 50,
  wallRadius: 1.4,
  wallPower: 5,
  backstabDamage: 150,
  range: 2.2,
  attackCos: Math.cos((65 * Math.PI) / 180),
  backstabDot: -0.5,
  cooldownTicks: 48,
  swingTicks: 24,
};
export const visionTuning = { playerRange: 32, playerFov: 85 };
export const botDifficultyProfiles = [
  { reactionSeconds: 0.36, scanTicks: 12, viewRange: 24, viewFov: 70, aimRate: 1.6, initialError: 0.14, tracking: 0.15, prediction: 0.25, aimTolerance: 0.055, headChance: 0.08, hearing: 0.55, noiseError: 1.0, awareness: 0.25, step: 0.05, crouch: 0.10, walk: 0.05 },
  { reactionSeconds: 0.28, scanTicks: 9,  viewRange: 25, viewFov: 73, aimRate: 2.1, initialError: 0.11, tracking: 0.32, prediction: 0.40, aimTolerance: 0.042, headChance: 0.16, hearing: 0.70, noiseError: 0.75, awareness: 0.45, step: 0.15, crouch: 0.18, walk: 0.20 },
  { reactionSeconds: 0.22, scanTicks: 6,  viewRange: 26, viewFov: 75, aimRate: 2.7, initialError: 0.08, tracking: 0.50, prediction: 0.55, aimTolerance: 0.030, headChance: 0.26, hearing: 0.82, noiseError: 0.50, awareness: 0.65, step: 0.35, crouch: 0.28, walk: 0.45 },
  { reactionSeconds: 0.17, scanTicks: 4,  viewRange: 28, viewFov: 80, aimRate: 3.3, initialError: 0.055, tracking: 0.68, prediction: 0.70, aimTolerance: 0.020, headChance: 0.38, hearing: 0.92, noiseError: 0.30, awareness: 0.80, step: 0.60, crouch: 0.38, walk: 0.68 },
  { reactionSeconds: 0.13, scanTicks: 2,  viewRange: 30, viewFov: 85, aimRate: 4.0, initialError: 0.035, tracking: 0.84, prediction: 0.85, aimTolerance: 0.013, headChance: 0.52, hearing: 0.98, noiseError: 0.15, awareness: 0.92, step: 0.82, crouch: 0.55, walk: 0.85 },
  { reactionSeconds: 0.09, scanTicks: 1,  viewRange: 32, viewFov: 85, aimRate: 4.8, initialError: 0.020, tracking: 0.95, prediction: 0.96, aimTolerance: 0.008, headChance: 0.68, hearing: 1.00, noiseError: 0.05, awareness: 1.00, step: 0.95, crouch: 0.72, walk: 0.95 },
];
export let botDifficulty = 3;
export function setBotDifficulty(level: number) {
  botDifficulty = Math.max(1, Math.min(6, Math.round(level)));
}
export function botProfile(level = botDifficulty) {
  return botDifficultyProfiles[Math.max(1, Math.min(6, level)) - 1];
}
export const botJumpTuning = {
  maxRise: 1.15,
  takeoffRadius: 1.55,
  turnTicks: 48,
  probeTicks: 112,
};
export const names = ["YOU", "Sora", "Kite", "Nagi", "Haku", "Isla", "Reef", "Mina", "Rin", "Toma"];
const patrol = mapInfo.patrol;
const spawns: { x: number; z: number }[] = [];
for (let x = 1.5 - mapSize / 2; x <= mapSize / 2 - 1; x += 2)
  for (let z = 1.5 - mapSize / 2; z <= mapSize / 2 - 1; z += 2)
    if (!blocked(x, z, 0, 0.48) && !floorAt(x, z)) spawns.push({ x, z });
// AKの反動（発射順、ラジアン）。4発目までは軽く、5発目から急に跳ね上がり、後半は左右に振れる
const akPitch = [
    0.0035, 0.0045, 0.006, 0.0075, 0.013, 0.017, 0.02, 0.021, 0.019, 0.015,
    0.01, 0.007, 0.005, 0.004, 0.003, 0.003, 0.002, 0.002, 0.002, 0.002,
    0.002, 0.002, 0.002, 0.002, 0.002, 0.002, 0.002, 0.002, 0.002, 0.002,
  ],
  akYaw = [
    0, 0.001, -0.001, 0.001, 0.002, 0.004, 0.006, 0.008, 0.006, -0.006,
    -0.011, -0.013, -0.012, -0.01, -0.006, 0.006, 0.011, 0.013, 0.012, 0.01,
    0.007, 0.003, -0.007, -0.011, -0.012, -0.011, -0.007, 0.007, 0.01, 0.01,
  ];
function applyRecoil(a: Actor, g: number) {
  const n = a.burst,
    // 拳銃は連打すると4発目以降の反動が大きくなる
    ramp = g === 2 || g === 3 ? Math.min(1.8, n < 4 ? 0.7 : 0.7 + (n - 3) * 0.3) : 1,
    up = isRifle(g) ? akPitch[Math.min(n, 29)] * (g === 5 ? 0.8 : 1) : kick[g] * ramp,
    side = isRifle(g) ? akYaw[Math.min(n, 29)] * (g === 5 ? 0.8 : 1) : 0,
    before = a.pitch;
  a.pitch = Math.min(1.53, a.pitch + up);
  a.yaw += side;
  a.recoilPitch += a.pitch - before;
  a.recoilYaw += side;
  // この時間撃たなければ、照準が戻り始める
  a.recoilTicks = isRifle(g) ? 24 : Math.min(delay[g] + 12, 44);
}
// 撃ち終わった後、反動で動いた分だけ照準を戻す
function recoverRecoil(a: Actor) {
  if (a.recoilTicks) {
    a.recoilTicks--;
    return;
  }
  a.burst = 0;
  const up = a.recoilPitch * 0.05,
    side = a.recoilYaw * 0.05;
  a.pitch -= up;
  a.yaw -= side;
  a.recoilPitch -= up;
  a.recoilYaw -= side;
}
type Duo = {
  ids: number[];
  target: Pt;
  hide: Pt[];
  peek: Pt[];
  go: boolean;
  deadline: number;
  until: number;
};
// 設置・解除の音を聞いたボット達の集まり
type RallyPlan = {
  serial: number;
  team: number;
  target: Pt;
  ids: number[];
  created: number;
  deadline: number;
  go: boolean;
  until: number;
};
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
  bufferedJump = 0;
  hp = 100;
  armor = 50;
  armorCost = 0;
  defuseDrop?: DroppedWeapon;
  detourFinished = false;
  cash = 0;
  dead = 0;
  kills = 0;
  deaths = 0;
  damageDealt = 0;
  roundDamage: number[] = [];
  gun = 0;
  primaryGun = -1;
  sideGun = 2;
  ammo = new Int16Array(cap);
  reserve = new Int16Array(reserveMax);
  cool = 0;
  switchTicks = 0;
  knifeOwned = true;
  knifeEquipped = false;
  // 投げもの（-1=なし）
  nade = -1;
  nadeEquipped = false;
  blind = 0;
  nadeCooldown = 0;
  nadeSeen = new Map<number, { ticks: number; roll: number }>();
  dodgeId = -1;
  dodgeSpot?: Pt = undefined;
  // 拾いに行って諦めた武器
  skippedDrops = new Set<number>();
  pickupDeadline = 0;
  knifeCooldown = 0;
  knifeSwing = 0;
  reload = 0;
  bloom = 0;
  burst = 0;
  recoilPitch = 0;
  recoilYaw = 0;
  recoilTicks = 0;
  step = 0;
  target = -1;
  reaction = 0;
  aimYaw = 0;
  aimPitch = 0;
  aimTarget = -1;
  aimHead = false;
  // Bot AWP scope-in state.
  sniperScopeTarget = -1;
  sniperScopeUntil = 0;
  lastNoiseSerial = 0;
  heardX = 0;
  heardZ = 0;
  heardUntil = 0;
  heardTick = -Infinity;
  heardTarget = -1;
  heardError = 0;
  // 照準の予測と、発見直後のブレ
  seenX = 0;
  seenZ = 0;
  seenTick = -Infinity;
  preAim?: Pt = undefined;
  preAimUntil = 0;
  errorYaw = 0;
  errorPitch = 0;
  walkUntil = 0;
  walkDecisionTick = 0;
  strafeUntil = 0;
  strafeSide = 1;
  crouchUntil = 0;
  crouchCooldown = 0;
  goal = 0;
  path = -1;
  recoveredBomb = false;
  navGoalX = NaN;
  navGoalZ = NaN;
  navStuckTicks = 0;
  navDetourUntil = 0;
  navDetourX = 0;
  navDetourZ = 0;
  botJumpUntil = 0;
  botJumpCooldown = 0;
  botJumpBlocked = 0;
  botJumpTargetX = 0;
  botJumpTargetZ = 0;
  crateGoalX = NaN;
  crateGoalZ = NaN;
  crateUntil = 0;
  crateCooldown = 0;
  overpeekUntil = 0;
  overpeekCooldown = 0;
  overpeekTarget = -1;
  overpeekX = 0;
  overpeekZ = 0;
  overpeekBlocked = 0;
  jumpPeekUntil = 0;
  jumpPeekCooldown = 0;
  jumpPeekTurnTick = 0;
  jumpPeekOriginX = 0;
  jumpPeekOriginZ = 0;
  jumpPeekDirX = 0;
  jumpPeekDirZ = 0;
  jumpPeekBlocked = 0;
  jumpPeekState = 0; // 0=inactive, 1=jumping out, 2=returning to cover
  jumpPeekConfidence = 0;
  jumpPeekDecisionTick = 0;
  diedLastRound = false;
  nadeBought = false; // このラウンドに投げものを買ったか
  finisher = 0;
  finisherTarget = -1;
  heldBy = -1;
  use = 0;
  flash = 0;
  safe = 0;
  tag = 0;
  approach = false;
  pickupTarget = -1;
  apexCrouch = false;
  apexCrouchUsed = false;
  ctAngleIdx = -1;
  ctHoldUntil = 0;
  ctRoamCooldown = 0;
  movedTick = -Infinity;
  // レベル6: 1=追う, -1=引く, 0=通常
  stance = 0;
  stanceUntil = 0;
  stanceTarget = -1;
  stanceSpot?: Pt = undefined;
  duo?: Duo = undefined;
  duoCooldown = 0;
  ambush?: Pt = undefined;
  ambushUntil = 0;
  ambushLook?: Pt = undefined;
  rally?: { plan: RallyPlan; hide: Pt; peek: Pt } = undefined;
  constructor(i: number) {
    this.id = i;
  }
}
export const actors = Array.from({ length: 10 }, (_, i) => new Actor(i));
export let p = actors[0];
export const network = {
  active: false,
  moveThisStep: true,
  cameraOffset: { x: 0, y: 0, z: 0 },
  pose: (shooter: Actor, target: Actor) => target,
  launch: (_a: Actor, _n: Nade) => false,
};
const human = (a: Actor) => a === p || (network.active && (a.id === 0 || a.id === 5));
export function adr(a: Actor) {
  if (!s.bomb) {
    const minutes = Math.max(1, (s.tick * dt) / 60);
    return a.damageDealt / minutes;
  }
  const rounds = Math.max(1, s.round);
  let total = a.damageDealt;
  for (let r = 1; r <= rounds; r++) total += a.roundDamage[r] ?? 0;
  return total / rounds;
}
function recordDamage(attacker: Actor, victim: Actor, amount: number) {
  if (attacker.team === victim.team || victim.safe || amount <= 0) return;
  const maxDamage = victim.hp + victim.armor;
  const actual = Math.max(0, Math.min(amount, maxDamage));
  if (!actual) return;
  attacker.damageDealt += actual;
  if (s.bomb && s.round > 0) {
    attacker.roundDamage[s.round] = (attacker.roundDamage[s.round] ?? 0) + actual;
  }
}
type NoiseEvent = { serial: number; actor: number; team: number; id: number; x: number; z: number; tick: number };
export const botNoiseEvents: NoiseEvent[] = [];
let noiseSerial = 0;
export let input = {
  keys: new Set<string>(),
  taps: new Set<string>(),
  mx: 0,
  my: 0,
  held: false,
  shot: false,
  pickup: false,
  drop: false,
  zoom: false,
  slot: 0,
  jump: false,
  reload: false,
  sens: 1,
  mult: 0.75,
};
export const jumpBufferTicks = 12;
const jumpSpeed = 6.2,
  apexCrouchImpulse = 1.05;
let jumpUntil = -1, jumpDeadline = Infinity;
// Seat state is switched synchronously inside the room's simulation.
const controls = [input, { ...input, keys: new Set<string>(), taps: new Set<string>() }];
const hud = () => ({zoom:0, spectate:-1, hit:0, hurt:0, head:false, kills:0, killFx:0, ace:false, jumpUntil:-1, jumpDeadline:Infinity});
export const screens = [hud(), hud()];
export function selectSeat(id: number) {
  const prev = screens[p.id / 5];
  for (const k of ['zoom','spectate','hit','hurt','kills','killFx'] as const) prev[k] = state[k];
  Object.assign(prev, {head:state.head, ace:state.ace, jumpUntil, jumpDeadline});
  p = actors[id];
  input = controls[id / 5];
  const {jumpUntil:u, jumpDeadline:d, ...ui} = screens[id / 5];
  jumpUntil = u;
  jumpDeadline = d;
  Object.assign(state, ui);
}
function usingBomb(a: Actor) {
  return !human(a) || controls[a.id / 5].keys.has("KeyE");
}
export function requestJump(now: number) {
  input.jump = true;
  jumpDeadline = now + jumpBufferTicks * dt * 1000;
}
function discardJump() {
  input.jump = false;
  jumpUntil = -1;
  jumpDeadline = Infinity;
}
export function clear() {
  discardJump();
  latency?.cancel();
  input.keys.clear();
  input.taps.clear();
  input.mx = input.my = input.slot = 0;
  input.held = input.shot = input.zoom = input.jump = input.reload = input.pickup = input.drop = false;
}
export function mouse(x: number, y: number) {
  if (Math.abs(x) <= 300 && Math.abs(y) <= 300) {
    input.mx += x;
    input.my += y;
  }
}
export const state = {
  spectate: -1,
  bomb: false,
  count: 8,
  primary: 0,
  side: 2,
  nade: 1, // DMで持つ投げもの
  zoom: 0,
  time: 0,
  round: 0,
  buyTicks: 0,
  t: 0,
  ct: 0,
  carrier: -1,
  bx: 0,
  bz: 0,
  planted: false,
  site: 0,
  end: 0,
  winner: 0,
  matchWinner: 0,
  lastAllyKiller: 0,
  challenge: undefined as
    | { id: number; x: number; z: number; round: number; until: number }
    | undefined,
  tick: 0,
  kills: 0,
  killFx: 0,
  ace: false,
  hit: 0,
  hurt: 0,
  head: false,
  log: [] as {
    killer: string;
    weapon: string;
    victim: string;
    head: boolean;
    ally: boolean;
    expiry: number;
  }[],
  sound: (
    _id: number,
    _x: number,
    _y: number,
    _z: number,
    _self: boolean,
    _ally = false,
    _actorId?: number,
  ) => {},
  stopReloadSound: (_actorId?: number) => {},
};
const s = state;
export type EnemySighting = {
  visible: boolean;
  x: number;
  z: number;
  lostAt: number;
};
export const enemySightings: EnemySighting[][] = Array.from(
  { length: 16 },
  () => Array.from({ length: 10 }, () => ({
    visible: false,
    x: 0,
    z: 0,
    lostAt: -Infinity,
  })),
);
const seenThisTick = new Uint8Array(10),
  wasVisible = new Uint8Array(10);
export function clearEnemySightings() {
  for (const team of enemySightings)
    for (const sighting of team) {
      sighting.visible = false;
      sighting.x = sighting.z = 0;
      sighting.lostAt = -Infinity;
    }
}
function bodyPoints(target: Actor): [number, number][] {
  const eye = target.eye,
    chest = eye - 0.32,
    waist = eye * 0.55;
  return [
    [0, eye - 0.08], [0, chest],
    [0, eye + 0.12], [-0.15, eye], [0.15, eye],
    [-0.27, chest], [0.27, chest],
    [-0.24, waist], [0.24, waist],
    [-0.12, 0.2], [0.12, 0.2],
  ];
}
function visiblePoint(observer: Actor, target: Actor, preferred?: [number, number]) {
  const ox = observer.x, oy = observer.y + observer.eye, oz = observer.z,
    length = Math.hypot(target.x - ox, target.z - oz) || 1,
    sideX = -(target.z - oz) / length,
    sideZ = (target.x - ox) / length,
    points = bodyPoints(target);
  if (preferred) points.unshift(preferred);
  for (const [side, height] of points) {
    const x = target.x + sideX * side,
      y = target.y + height,
      z = target.z + sideZ * side;
    if (trace(ox, oy, oz, x - ox, y - oy, z - oz) >= 1 && !smokeBlocks(ox, oy, oz, x, y, z))
      return { x, y, z };
  }
  return undefined;
}
function canSee(observer: Actor, target: Actor) {
  const dx = target.x - observer.x,
    dz = target.z - observer.z,
    dy = target.y + target.eye - (observer.y + observer.eye),
    distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-8) return true;
  if (observer.blind > 0) return false;
  if (human(observer)) {
    if (distance > visionTuning.playerRange) return false;
    const zoom = observer === p ? s.zoom : screens[observer.id / 5].zoom;
    const fov = zoom === 3 ? 34 : zoom === 1 ? 32 : zoom ? 14 : visionTuning.playerFov,
      yaw = observer.yaw,
      pitch = observer.pitch,
      dot = (dx * Math.sin(yaw) * Math.cos(pitch) +
        dy * Math.sin(pitch) -
        dz * Math.cos(yaw) * Math.cos(pitch)) / distance;
    if (dot < Math.cos((fov * Math.PI) / 360)) return false;
  } else {
    const profile = botProfile(),
      fov = (profile.viewFov * Math.PI) / 180,
      facing = Math.sin(observer.yaw) * dx - Math.cos(observer.yaw) * dz;
    if (distance > profile.viewRange || facing / Math.hypot(dx, dz) < Math.cos(fov / 2))
      return false;
  }
  return !!visiblePoint(observer, target);
}
function updateTeamSightings(team: number) {
  const records = enemySightings[team],
    now = s.tick * dt;
  seenThisTick.fill(0);
  wasVisible.fill(0);
  for (let j = 0; j < s.count; j++) {
    const target = actors[j];
    if (target.team === team) continue;
    wasVisible[j] = +records[j].visible;
    records[j].visible = false;
  }
  for (let i = 0; i < s.count; i++) {
    const observer = actors[i];
    if (observer.hp <= 0 || observer.team !== team) continue;
    for (let j = 0; j < s.count; j++) {
      const target = actors[j];
      if (
        target.team === team ||
        target.hp <= 0 ||
        target.safe ||
        seenThisTick[j] ||
        !canSee(observer, target)
      )
        continue;
      seenThisTick[j] = 1;
      const sighting = records[j];
      sighting.visible = true;
      sighting.x = target.x;
      sighting.z = target.z;
    }
  }
  for (let j = 0; j < s.count; j++) {
    const target = actors[j],
      sighting = records[j];
    if (target.team !== team && wasVisible[j] && !sighting.visible)
      sighting.lostAt = now;
  }
}
const teamCounts = new Uint8Array(enemySightings.length);
export function updateEnemySightings() {
  teamCounts.fill(0);
  for (let i = 0; i < s.count; i++) {
    const actor = actors[i];
    if (actor.hp > 0 && actor.team >= 0 && actor.team < teamCounts.length)
      teamCounts[actor.team]++;
  }
  for (let team = 0; team < teamCounts.length; team++)
    if (team === p.team || teamCounts[team] > 1) updateTeamSightings(team);
}
export function sightingOpacity(lostAt: number, now: number) {
  const age = now - lostAt;
  if (age < 0 || age >= 2) return 0;
  return age <= 1 ? 1 : 2 - age;
}
const m4Sound = 22,
  m4HearingRange = 18;
const isGunshot = (id: number) => id < 4 || id === m4Sound;
function sound(a: Actor, id: number, quiet = false) {
  if (predicting) return;
  if (!quiet) botNoiseEvents.push({
    serial: ++noiseSerial,
    actor: a.id,
    team: a.team,
    id,
    x: a.x,
    z: a.z,
    tick: s.tick,
  });
  if (botNoiseEvents.length > 64) botNoiseEvents.shift();
  s.sound(
    id,
    a.x,
    a.y + (id === 4 || id === 15 ? 0.08 : a.eye),
    a.z,
    a === p,
    a.team === p.team,
    a.id,
  );
}
export function equip(slot: number) {
  if (slot === 4) {
    if (p.nade < 0 || p.nadeEquipped) return;
    cancelReload(p);
    p.nadeEquipped = true;
    p.knifeEquipped = false;
    p.switchTicks = 40;
    s.zoom = 0;
    sound(p, 9);
    return;
  }
  if (slot === 3) {
    if (!p.knifeOwned || p.knifeEquipped) return;
    cancelReload(p);
    p.knifeEquipped = true;
    p.nadeEquipped = false;
    p.switchTicks = 0;
    s.zoom = 0;
    sound(p, 9);
    return;
  }
  const g = slot === 1 ? p.primaryGun : p.sideGun;
  if (g < 0 || g >= guns.length) return;
  const changedGun = g !== p.gun;
  const wasKnife = p.knifeEquipped || p.nadeEquipped;
  if (!changedGun && !wasKnife) return;
  if (wasKnife) p.knifeEquipped = p.nadeEquipped = false;
  if (wasKnife) {
    const speed = playerSpeed(),
      current = Math.hypot(p.vx, p.vz);
    if (current > speed) {
      p.vx *= speed / current;
      p.vz *= speed / current;
    }
  }
  if (changedGun) {
    cancelReload(p);
    p.bloom = p.burst = 0;
    sound(p, 9, true);
  }
  if (changedGun || wasKnife) {
    p.gun = g;
    sound(p, 9);
    p.cool = 0;
    p.switchTicks = equipTicks[g];
    if (changedGun) p.reload = p.bloom = p.burst = 0;
  } else {
    sound(p, 9);
  }
  if (wasKnife || changedGun)
    s.zoom = 0;
}
function dropWeapon(
  gun: number,
  ammo: number,
  reserve: number,
  x: number,
  y: number,
  z: number,
  vx = 0,
  vy = 0,
  vz = 0,
) {
  droppedWeapons.push({ id: nextDropId++, gun, nade: -1, ammo, reserve, x, y, z, vx, vy, vz });
}
function dropNade(a: Actor) {
  let { x, y, z } = a;
  // 銃と照準判定が重ならないよう、足元の空いている場所を探す。
  if (s.bomb && (a.primaryGun >= 0 || a.sideGun === 3)) {
    for (const [dx, dz] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) {
      if (!canMoveTo(x + dx, z + dz, y) || floorAt(x + dx, z + dz, y) < y - 0.5) continue;
      x += dx;
      z += dz;
      break;
    }
  }
  droppedWeapons.push({ id: nextDropId++, gun: -1, nade: a.nade, ammo: 0, reserve: 0, x, y, z });
}
function dropHeldWeapon(a: Actor, gun: number) {
  const dx = Math.sin(a.yaw) * Math.cos(a.pitch),
    dy = Math.sin(a.pitch),
    dz = -Math.cos(a.yaw) * Math.cos(a.pitch),
    speed = dropPhysicsTuning.throwSpeed;
  dropWeapon(
    gun,
    a.ammo[gun],
    a.reserve[gun],
    a.x + dx * dropPhysicsTuning.handForward,
    a.y + dropPhysicsTuning.handHeight,
    a.z + dz * dropPhysicsTuning.handForward,
    dx * speed,
    dy * speed,
    dz * speed,
  );
}
export function dropCurrentWeapon(a: Actor = p) {
  if (!a.hp) return false;
  const gun = a.gun,
    primary = isPrimary(gun) && a.primaryGun === gun,
    side = !isPrimary(gun) && a.sideGun === gun,
    fallback = primary ? a.sideGun : side ? a.primaryGun : -1;
  if ((!primary && !side) || fallback < 0) return false;
  dropHeldWeapon(a, gun);
  if (primary) a.primaryGun = -1;
  else a.sideGun = gun === 2 ? -1 : 2;
  a.gun = fallback;
  a.knifeEquipped = a.nadeEquipped = false;
  a.cool = 0;
  a.switchTicks = equipTicks[fallback];
  a.reload = a.bloom = a.burst = 0;
  if (a === p) {
    if (primary) s.primary = -1;
    else s.side = a.sideGun;
    s.zoom = 0;
  }
  cancelReload(a);
  a.bloom = a.burst = 0;
  return true;
}
function updateDroppedWeapons() {
  const drag = Math.exp(-dropPhysicsTuning.airDrag * dt),
    groundedDrag = Math.exp(-dropPhysicsTuning.groundDrag * dt);
  for (const drop of droppedWeapons) {
    let vx = drop.vx ?? 0,
      vy = drop.vy ?? 0,
      vz = drop.vz ?? 0;
    const ground = floorAt(drop.x, drop.z, drop.y),
      grounded = drop.y <= ground + 0.001 && vy <= 0,
      nx = drop.x + vx * dt,
      nz = drop.z + vz * dt;
    if (canMoveTo(nx, drop.z, drop.y)) drop.x = nx;
    else vx = 0;
    if (canMoveTo(drop.x, nz, drop.y)) drop.z = nz;
    else vz = 0;
    const floor = floorAt(drop.x, drop.z, drop.y);
    if (grounded) {
      drop.y = floor;
      vy = 0;
    } else {
      vy -= dropPhysicsTuning.gravity * dt;
      drop.y += vy * dt;
      if (drop.y <= floor) {
        drop.y = floor;
        vy = 0;
      }
    }
    const friction = drop.y === floor ? groundedDrag : drag;
    vx *= friction;
    vz *= friction;
    if (Math.hypot(vx, vz) < dropPhysicsTuning.stopSpeed) vx = vz = 0;
    drop.vx = vx;
    drop.vy = vy;
    drop.vz = vz;
  }
}
export function canPickUpDroppedWeapon(a: Actor, drop: DroppedWeapon) {
  if (drop.gun === -1) return a.nade < 0 && drop.nade >= 0 && drop.nade < nadeNames.length;
  return drop.gun >= 0 && drop.gun < guns.length;
}
const pickupRange = 2.5;
const isEmpty = (a: Actor, gun: number) => !a.ammo[gun] && !a.reserve[gun];
function switchFromEmpty(a: Actor) {
  const other = [a.primaryGun, a.sideGun].find((gun) => gun >= 0 && !isEmpty(a, gun));
  if (other === undefined) return;
  a.gun = other;
  a.switchTicks = equipTicks[other];
  a.reload = a.bloom = a.burst = 0;
}
function botCanPickUp(a: Actor, drop: DroppedWeapon) {
  if (!canPickUpDroppedWeapon(a, drop) || (!drop.ammo && !drop.reserve)) return false;
  if (isEmpty(a, a.gun)) return true;
  const current = isPrimary(drop.gun) ? a.primaryGun : a.sideGun;
  return current < 0 || weaponPrices[drop.gun] > weaponPrices[current];
}
export function aimedDroppedWeapon(a: Actor, range = pickupRange) {
  const originY = a.y + a.eye,
    dx = Math.sin(a.yaw) * Math.cos(a.pitch),
    dy = Math.sin(a.pitch),
    dz = -Math.cos(a.yaw) * Math.cos(a.pitch),
    obstruction = trace(a.x, originY, a.z, dx, dy, dz);
  let best: DroppedWeapon | undefined,
    nearest = Math.min(range, obstruction);
  for (const drop of droppedWeapons) {
    if (!canPickUpDroppedWeapon(a, drop)) continue;
    const horizontal = Math.hypot(a.x - drop.x, a.z - drop.z);
    if (horizontal > range || Math.abs(a.y - drop.y) > 1) continue;
    const hit = ray(
      a.x, originY, a.z, dx, dy, dz,
      drop.x, drop.y + 0.22, drop.z, 0.42, 0.34, 0.42,
    );
    if (hit < nearest) {
      best = drop;
      nearest = hit;
    }
  }
  return best;
}
export function tryPickup(a: Actor, targetId?: number) {
  if (!a.hp) return false;
  const drop = aimedDroppedWeapon(a);
  if (!drop || (targetId !== undefined && drop.id !== targetId) ||
      !canPickUpDroppedWeapon(a, drop)) return false;
  return takeDrop(a, drop);
}
function botTake(a: Actor, drop: DroppedWeapon) {
  const dx = drop.x - a.x, dz = drop.z - a.z, eye = a.y + a.eye;
  if (Math.hypot(dx, dz) > pickupRange || Math.abs(a.y - drop.y) > 1 ||
      trace(a.x, eye, a.z, dx, drop.y + 0.22 - eye, dz) < 1) return false;
  return takeDrop(a, drop);
}
function takeDrop(a: Actor, drop: DroppedWeapon) {
  const index = droppedWeapons.findIndex((candidate) => candidate.id === drop.id);
  if (index < 0 || !canPickUpDroppedWeapon(a, drop)) return false;
  droppedWeapons.splice(index, 1);
  if (drop.gun === -1) {
    a.nade = drop.nade;
    return true;
  }
  const current = isPrimary(drop.gun) ? a.primaryGun : a.sideGun;
  if (current >= 0) dropHeldWeapon(a, current);
  if (isPrimary(drop.gun)) a.primaryGun = drop.gun;
  else a.sideGun = drop.gun;
  a.ammo[drop.gun] = drop.ammo;
  a.reserve[drop.gun] = drop.reserve;
  a.gun = a !== p && a.primaryGun >= 0 ? a.primaryGun : drop.gun;
  a.knifeEquipped = a.nadeEquipped = false;
  a.cool = 0;
  a.switchTicks = equipTicks[drop.gun];
  a.reload = a.bloom = a.burst = 0;
  if (a === p) {
    if (isPrimary(drop.gun)) s.primary = drop.gun;
    else s.side = drop.gun;
    s.zoom = 0;
  }
  cancelReload(a);
  a.bloom = a.burst = 0;
  return true;
}
function updateBotPickup(a: Actor) {
  let target = droppedWeapons.find((drop) => drop.id === a.pickupTarget);
  if (!target || !botCanPickUp(a, target) || a.skippedDrops.has(target.id)) {
    a.pickupTarget = -1;
    target = undefined;
  }
  if (!target) {
    let nearest = 16;
    for (const drop of droppedWeapons) {
      if (!botCanPickUp(a, drop) || a.skippedDrops.has(drop.id)) continue;
      const distance = Math.hypot(a.x - drop.x, a.z - drop.z);
      if (distance < nearest) {
        target = drop;
        nearest = distance;
      }
    }
    if (!target) return false;
    a.pickupTarget = target.id;
    a.pickupDeadline = s.tick + 768;
  }
  const dx = target.x - a.x,
    dz = target.z - a.z,
    distance = Math.hypot(dx, dz);
  if (distance <= 2.2 && botTake(a, target)) {
    a.pickupTarget = -1;
    return true;
  }
  if (s.tick < a.pickupDeadline && distance > 0.8 &&
      moveBotTo(a, target.x, target.z, 3.1)) return true;
  a.skippedDrops.add(target.id);
  a.pickupTarget = -1;
  return false;
}
function purchaseWeapon(a: Actor, gun: number) {
  if (!Number.isInteger(gun) || gun < 0 || gun >= guns.length) return false;
  const current = isPrimary(gun) ? a.primaryGun : a.sideGun,
    price = weaponPrices[gun];
  if (current === gun || a.cash < price) return false;
  if (current >= 0) dropHeldWeapon(a, current);
  a.cash -= price;
  a.ammo[gun] = cap[gun];
  a.reserve[gun] = reserveMax[gun];
  if (isPrimary(gun)) a.primaryGun = gun;
  else a.sideGun = gun;
  a.gun = gun;
  a.knifeEquipped = a.nadeEquipped = false;
  a.cool = 0;
  a.switchTicks = equipTicks[gun];
  a.reload = a.bloom = a.burst = 0;
  if (a === p) {
    if (isPrimary(gun)) s.primary = gun;
    else s.side = gun;
    s.zoom = 0;
  }
  return true;
}
export const buyZoneRadius = 15;
export function inBuyZone(a: Actor) {
  const spawnPoint = a.team === 1 ? mapInfo.tSpawn : mapInfo.ctSpawn;
  return Math.hypot(a.x - spawnPoint.x, a.z - spawnPoint.z) <= buyZoneRadius;
}
const canShop = () => s.bomb && s.buyTicks > 0 && p.hp > 0 && inBuyZone(p);
function purchaseCrackArmor(a: Actor) {
  if (a.armor >= 125 || a.cash < crackArmorPrice) return false;
  a.cash -= crackArmorPrice;
  a.armor = 125;
  a.armorCost = crackArmorPrice;
  return true;
}
export function buyCrackArmor() {
  return canShop() && purchaseCrackArmor(p);
}
function purchaseArmor(a: Actor) {
  if (a.armor >= 50 || a.cash < armorPrice) return false;
  a.cash -= armorPrice;
  a.armor = 50;
  a.armorCost = armorPrice;
  return true;
}
function purchaseBruteArmor(a: Actor) {
  if (a.armor >= 100 || a.cash < bruteArmorPrice) return false;
  a.cash -= bruteArmorPrice;
  a.armor = 100;
  a.armorCost = bruteArmorPrice;
  return true;
}
export function buyBruteArmor() {
  return canShop() && purchaseBruteArmor(p);
}
export function buyWeapon(gun: number) {
  return canShop() && purchaseWeapon(p, gun);
}
function purchaseNade(a: Actor, type: number) {
  if (a.nadeBought || a.nade >= 0 || a.cash < nadePrices[type]) return false;
  a.cash -= nadePrices[type];
  a.nade = type;
  a.nadeBought = true;
  return true;
}
export function buyNade(type: number) {
  return canShop() && purchaseNade(p, type);
}
export function buyArmor() {
  return canShop() && purchaseArmor(p);
}
export const botBuyChance = {
  awp: { t: 0.1, ct: 0.15 },
  shotgun: { t: 0.03, ct: 0.1 },
};
export function botBuy(a: Actor) {
  if (a.primaryGun < 0) {
    const teamHasAwp = actors.some(
      (b) => b.id < s.count && b.team === a.team && b.primaryGun === 1,
    );
    const side = a.team === 1 ? "t" : "ct",
      awp = !teamHasAwp && a.cash >= weaponPrices[1] ? botBuyChance.awp[side] : 0,
      shotgun = a.cash >= weaponPrices[4] ? botBuyChance.shotgun[side] : 0,
      roll = Math.random();
    if (roll < awp) purchaseWeapon(a, 1);
    else if (roll < awp + shotgun) purchaseWeapon(a, 4);
    else if (a.cash >= weaponPrices[6] && Math.random() < 0.25) purchaseWeapon(a, 6);
    else {
      const m4 = a.cash >= weaponPrices[5] &&
        (a.cash < weaponPrices[0] || Math.random() < (a.team === 2 ? 0.65 : 0.15));
      if (m4) purchaseWeapon(a, 5);
      else if (a.cash >= weaponPrices[0]) purchaseWeapon(a, 0);
    }
  }
  if (a.armor < 125 && !purchaseCrackArmor(a) && a.armor < 100 && !purchaseBruteArmor(a))
    purchaseArmor(a);
  if (a.sideGun !== 3) purchaseWeapon(a, 3);
  purchaseNade(a, Math.floor(Math.random() * nadeNames.length));
  a.gun = a.primaryGun >= 0 ? a.primaryGun : a.sideGun;
}
function spawn(a: Actor) {
  a.nadeBought = false;
  if (s.bomb && a.diedLastRound) {
    a.nade = -1;
    a.primaryGun = -1;
    a.sideGun = 2;
  }
  a.ctAngleIdx = -1;
  a.ctHoldUntil = 0;
  a.ctRoamCooldown = 0;
  if (s.bomb) {
    a.x = ((a.id % 5) - 2) * 2.5;
    a.z = (a.team === 1 ? mapInfo.tSpawn : mapInfo.ctSpawn).z;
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
  a.bufferedJump = 0;
  a.tag = 0;
  a.approach = s.bomb && a.team === 1 && !human(a);
  a.hp = 100;
  if (!s.bomb) {
    a.armor = 50;
    a.primaryGun = s.primary != undefined ? s.primary : 0;
    a.sideGun = s.side != undefined ? s.side : 2;
  }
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
    a.switchTicks =
    a.dead =
    a.bloom =
    a.burst =
      0;
  a.recoilPitch = a.recoilYaw = a.recoilTicks = 0;
  a.target = a.path = -1;
  a.aimTarget = -1;
  a.aimHead = false;
  a.sniperScopeTarget = -1;
  a.sniperScopeUntil = 0;
  a.lastNoiseSerial = noiseSerial;
  a.heardUntil = 0;
  a.heardTick = a.seenTick = -Infinity;
  a.preAim = undefined;
  a.preAimUntil = a.errorYaw = a.errorPitch = 0;
  a.walkUntil = a.walkDecisionTick = 0;
  a.strafeUntil = a.crouchUntil = a.crouchCooldown = 0;
  a.strafeSide = a.id % 2 ? 1 : -1;
  a.botJumpUntil = a.botJumpCooldown = a.botJumpBlocked = 0;
  a.crateGoalX = a.crateGoalZ = NaN;
  a.crateUntil = a.crateCooldown = 0;
  a.overpeekUntil = a.overpeekCooldown = a.overpeekBlocked = 0;
  a.overpeekTarget = -1;
  a.jumpPeekUntil = a.jumpPeekCooldown = a.jumpPeekBlocked = 0;
  a.jumpPeekState = a.jumpPeekConfidence = a.jumpPeekDecisionTick = 0;
  a.apexCrouch = a.apexCrouchUsed = false;
  a.movedTick = -Infinity;
  a.stance = a.stanceUntil = a.duoCooldown = a.ambushUntil = 0;
  a.stanceTarget = -1;
  a.stanceSpot = a.duo = a.ambush = a.rally = undefined;
  a.recoveredBomb = false;
  a.navGoalX = a.navGoalZ = NaN;
  a.navStuckTicks = a.navDetourUntil = 0;
  a.goal = Math.floor(Math.random() * patrol.length);
  a.safe = s.bomb ? 0 : 128;
  a.gun = s.bomb
    ? a.primaryGun >= 0 ? a.primaryGun : a.sideGun
    : a === p ? a.primaryGun >= 0 ? a.primaryGun : a.sideGun : a.id % guns.length;
  if (!s.bomb)
    a.nade = a === p ? s.nade : Math.floor(Math.random() * nadeNames.length);
  a.nadeEquipped = false;
  a.blind = a.nadeCooldown = 0;
  a.nadeSeen.clear();
  a.skippedDrops.clear();
  a.pickupTarget = -1;
  a.defuseDrop = undefined;
  a.detourFinished = false;
  a.dodgeId = -1;
  a.ammo.set(cap);
  a.reserve.set(reserveMax);
  a.diedLastRound = false;
  a.finisher = 0;
  a.finisherTarget = a.heldBy = -1;
  a.knifeEquipped = a.nadeEquipped = false;
  a.knifeCooldown = a.knifeSwing = 0;
  if (a === p) {
    s.zoom = s.hit = s.hurt = 0;
    s.spectate = -1;
    clear();
  }
}
const winRounds = 13,
  swapRound = 13;
function roundIncome(round: number) {
  return (round >= swapRound ? round - swapRound + 1 : round) * 1000;
}
function swapSides() {
  [s.t, s.ct] = [s.ct, s.t];
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    a.team = 3 - a.team;
    a.cash = 500;
    a.armorCost = 0;
    a.armor = 0;
    a.primaryGun = -1;
    a.sideGun = 2;
    a.nade = -1;
    a.diedLastRound = false;
  }
}
function round() {
  clearEnemySightings();
  botNoiseEvents.length = 0;
  noiseSerial = 0;
  if (network.active) {
    selectSeat(5);
    clear();
    Object.assign(s, {zoom:0,hit:0,hurt:0,kills:0,killFx:0,ace:false,spectate:-1});
    selectSeat(0);
  }
  s.end = s.winner = s.kills = s.killFx = 0;
  s.ace = false;
  droppedWeapons.length = 0;
  clearImpacts();
  clearNades();
  rallyPlan = undefined;
  if (s.bomb) {
    s.round++;
    s.buyTicks = 15 * 128;
    if (s.round === swapRound) swapSides();
    const income = roundIncome(s.round);
    for (let i = 0; i < s.count; i++) {
      actors[i].cash += income;
      actors[i].roundDamage[s.round] = 0;
    }
  } else {
    s.buyTicks = 0;
  }
  s.time = 105 * 128;
  s.planted = false;
  s.site = Math.floor(Math.random() * mapInfo.sites.length);
  tRound = newTRound();
  s.carrier = s.bomb
    ? actors.find((a) => a.team === 1)?.id ?? -1
    : -1;
  for (let i = 0; i < s.count; i++) spawn(actors[i]);
  if (s.bomb)
    for (let i = 1; i < s.count; i++) if (!human(actors[i])) botBuy(actors[i]);
}
export function start(bomb: boolean, team: number) {
  s.bomb = bomb;
  s.count = bomb ? 10 : 8;
  s.t = s.ct = s.tick = 0;
  s.round = s.buyTicks = s.matchWinner = 0;
  blindPlans.clear();
  s.lastAllyKiller = 0;
  s.challenge = undefined;
  s.log.length = 0;
  droppedWeapons.length = 0;
  clearNades();
  for (let i = 0; i < 10; i++) {
    const a = actors[i];
    a.team = bomb ? (i < 5 ? team : 3 - team) : i + 3;
    a.hp = a.kills = a.deaths = a.damageDealt = 0;
    a.roundDamage = [];
    a.diedLastRound = false;
    a.cash = bomb ? 500 : 0;
    a.armorCost = 0;
    a.armor = bomb ? 0 : 50;
    a.primaryGun = bomb ? -1 : s.primary;
    a.sideGun = bomb ? 2 : s.side;
    a.nade = -1;
  }
  round();
}
const baseSpread = [0.002, 0.0, 0.02, 0.0045, 0.023, 0.001, 0.0006];

export function isBotScoped(a: Actor, now = s.tick) {
  return (
    a !== p &&
    a.hp > 0 &&
    !a.knifeEquipped &&
    !a.nadeEquipped &&
    !a.switchTicks &&
    !a.reload &&
    !a.blind &&
    a.gun === 1 &&
    a.sniperScopeTarget >= 0 &&
    now >= a.sniperScopeUntil
  );
}

export function viewZoom(now = s.tick) {
  const va = viewActor();
  if (va === p) return s.zoom;
  return isBotScoped(va, now) ? 1 : 0;
}

export function spread(a: Actor) {
  const v = Math.hypot(a.vx, a.vz);
  if (a.knifeEquipped) return 0;
  const scoped = a === p
    ? !!s.zoom
    : isBotScoped(a, s.tick);
  return (
    (baseSpread[a.gun] ?? 0.001) +
    (a.gun === 1 && !scoped ? 0.14 : 0) +
    v * (a.gun === 2 ? 0.055 : a.gun === 0 ? 0.052 : a.gun === 5 ? 0.049 : a.gun === 6 ? 0.065 : 0.059) +
    a.bloom +
    (a.y > floorAt(a.x, a.z, a.y) + 0.01 ? 0.085 : 0)
  );
}

function maxSpreadForBotShot(a: Actor) {
  const levelScale = 1 + (6 - botDifficulty) * 0.2;
  if (a.gun === 1) return 0.0022 * levelScale; // AWPはスコープ覗き込み＆停止後のみ
  if (a.gun === 4) return 0.038 * levelScale;  // BirdStone
  if (a.gun === 2) return 0.028 * levelScale;  // Pistol
  return 0.013 * levelScale;                   // AK / Deagle / M4A1
}

function playerSpeed() {
  const k = input.keys,
    slow = k.has("ShiftLeft") || k.has("ShiftRight"),
    low = k.has("ControlLeft") || k.has("ControlRight"),
    speed = low
      ? movementTuning.crouchSpeed
      : slow
        ? movementTuning.walkSpeed
        : movementTuning.runSpeed;
  return speed * (s.zoom === 3 ? 0.76 : s.zoom ? 0.46 : 1) *
    (1 - 0.48 * Math.min(1, p.tag / 28)) *
    (p.knifeEquipped ? movementTuning.knifeSpeedMultiplier : 1);
}
function damageTarget(
  a: Actor,
  b: Actor,
  amount: number,
  head: boolean,
  killWeapon?: string,
  headAmount = amount * 4,
  quiet = false,
  explosive = false,
) {
  if ((a.team === b.team && !(explosive && a === b)) || b.safe) return;
  if (!b.hp) return;
  const raw = head ? headAmount : amount;
  recordDamage(a, b, raw);
  const absorb = Math.min(b.armor, raw);
  b.armor -= absorb;
  b.hp = Math.max(0, b.hp - (raw - absorb));
  b.tag = 48;
  a.stanceUntil = b.stanceUntil = 0;
  if (network.active && human(b) && b !== p) {
    const ui = screens[b.id / 5];
    ui.hurt = 32;
    if (!b.hp) ui.zoom = 0;
    sound(b, 12, true);
  }
  if (network.active && human(a) && a !== p && b !== a) {
    const ui = screens[a.id / 5];
    ui.hit = 22;
    ui.head = head;
    if (!b.hp) {
      ui.ace = ++ui.kills === 5;
      ui.killFx = ui.ace ? 300 : 130;
      sound(a, ui.ace ? 14 : 13, true);
    }
  }
  if (b === p) {
    s.hurt = 32;
    sound(p, 12, true);
  }
  if (a === p && b !== p) {
    s.hit = 22;
    s.head = head;
  }
  if (b.hp) return;
  if (b === p) {
    b.reload = 0;
    s.zoom = 0;
  }
  cancelReload(b);
  cancelFinisher(b);
  if (b.heldBy >= 0) cancelFinisher(actors[b.heldBy]);
  b.heldBy = -1;
  b.dead = 320;
  b.deaths++;
  if (a !== b) a.kills++;
  if (b.nade >= 0) dropNade(b);
  b.nade = -1;
  b.nadeEquipped = false;
  if (s.bomb) {
    b.diedLastRound = true;
    if (a !== b) a.cash += 1000;
    const lostPrimary = b.primaryGun >= 0,
      lostDeagle = b.sideGun === 3;
    if (lostPrimary) {
      dropWeapon(b.primaryGun, b.ammo[b.primaryGun], b.reserve[b.primaryGun], b.x, b.y, b.z);
      b.primaryGun = -1;
    }
    if (lostDeagle) dropWeapon(b.sideGun, b.ammo[b.sideGun], b.reserve[b.sideGun], b.x, b.y, b.z);
    if (lostDeagle) b.sideGun = 2;
    if (lostPrimary || lostDeagle) {
      b.gun = b.sideGun;
      b.knifeEquipped = false;
      b.reload = 0;
    }
    b.armorCost = 0;
    b.armor = 0;
  }
  if (a !== p && a !== b && a.team === p.team) s.lastAllyKiller = a.id;
  if (a === p && b !== p) {
    s.kills++;
    s.ace = s.bomb && s.kills === 5;
    s.killFx = s.ace ? 300 : 130;
    sound(p, s.ace ? 14 : 13, true);
  }
  if (b === p) s.zoom = 0;
  if (s.carrier === b.id) {
    s.carrier = -1;
    s.bx = b.x;
    s.bz = b.z;
  }
  if (s.log.length === 4) s.log.shift();
  s.log.push({
    killer: names[a.id],
    weapon: killWeapon ?? guns[a.gun],
    victim: names[b.id],
    head,
    ally: a.team === p.team,
    expiry: s.tick + 500,
  });
}
function hitActor(x: number, y: number, z: number, dx: number, dy: number, dz: number, b: Actor) {
  const head = ray(x, y, z, dx, dy, dz, b.x, b.y + b.eye, b.z, 0.18, 0.19, 0.18);
  const drop = Math.max(0, Math.min(0.53, 1.6 - b.eye)),
    bottom = drop > 0.05 ? 0.84 - drop : 0,
    top = b.eye - 0.18;
  let body = ray(x, y, z, dx, dy, dz,
    b.x, b.y + (bottom + top) / 2, b.z, 0.31, (top - bottom) / 2, 0.28);
  if (bottom) {
    const c = Math.cos(b.yaw), n = Math.sin(b.yaw), ox = x - b.x, oz = z - b.z;
    legPose(drop, b.step, Math.hypot(b.vx, b.vz)).forEach((leg, side) => {
      for (const [u, v] of [[leg.hip, leg.knee], [leg.knee, leg.foot]])
        body = Math.min(body, ray(
          ox * c + oz * n, y - b.y, oz * c - ox * n,
          dx * c + dz * n, dy, dz * c - dx * n,
          side ? 0.1 : -0.1, (u[0] + v[0]) / 2, (u[1] + v[1]) / 2,
          0.1, Math.abs(u[0] - v[0]) / 2 + 0.08, Math.abs(u[1] - v[1]) / 2 + 0.1,
        ));
    });
  }
  return { dist: Math.min(head, body), head: head <= body };
}
function castShot(a: Actor, dx: number, dy: number, dz: number) {
  const y = a.y + a.eye,
    power = penetrationPower[a.gun];
  let dist = Infinity,
    target = -1,
    head = false;
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (a === b || b.hp <= 0) continue;
    const hit = hitActor(a.x, y, a.z, dx, dy, dz, network.active && human(a) ? network.pose(a, b) : b);
    if (hit.dist < dist) {
      target = i;
      dist = hit.dist;
      head = hit.head;
    }
  }
  if (target >= 0) {
    const { scale, surfaces, through } = penetrate(a.x, y, a.z, dx, dy, dz, power, dist);
    if (scale > 0) return { dist, target, head, scale, surfaces, through };
  }
  const { end, surfaces } = penetrate(a.x, y, a.z, dx, dy, dz, power);
  return { dist: end, target: -1, head: false, scale: 0, surfaces, through: false };
}
function addBlood(a: Actor, dx: number, dy: number, dz: number, dist: number,
  target: number, head: boolean) {
  const serial = ++bloodSerial;
  Object.assign(bloodHits[serial % bloodHits.length], {
    serial, tick: s.tick, target, head, dx, dy, dz,
    x: a.x + dx * dist, y: a.y + a.eye + dy * dist, z: a.z + dz * dist,
  });
}
function addImpacts(a: Actor, dx: number, dy: number, dz: number, surfaces: Surface[]) {
  for (const { dist, ...surface } of surfaces) {
    const serial = ++impactSerial,
      x = a.x + dx * dist,
      y = a.y + a.eye + dy * dist,
      z = a.z + dz * dist;
    Object.assign(impacts[serial % impacts.length], surface, { serial, tick: s.tick, x, y, z });
    // 面の少し内側を削る。貫通力の高い銃ほど速く削れる
    const inward = surface.kind === 2 ? -0.08 : 0.08;
    if (carve(x + dx * inward, y + dy * inward, z + dz * inward,
        carveRadius[a.gun], penetrationPower[a.gun])) removeFloatingMarks();
  }
}
function addTracer(a: Actor, dx: number, dy: number, dz: number, dist: number) {
  const serial = ++tracerSerial,
    slot = tracers[serial % tracers.length],
    length = Math.min(Number.isFinite(dist) ? dist : 32, 32),
    y = a.y + a.eye;
  slot.serial = serial;
  slot.tick = s.tick;
  slot.team = a.team;
  slot.shooter = a.id;
  slot.gun = a.gun;
  slot.x = a.x;
  slot.y = y;
  slot.z = a.z;
  slot.endX = a.x + dx * length;
  slot.endY = y + dy * length;
  slot.endZ = a.z + dz * length;
}
function shoot(a: Actor) {
  if (a.switchTicks) return;
  const g = a.gun,
    shotgun = g === 4,
    r = spread(a),
    cone = shotgun ? shotgunCone(a) : 0,
    totals = new Map<number, { amount: number; heads: number; hits: number; direct: boolean }>(),
    shot = new Set<Nade>();
  for (let k = 0; k < (shotgun ? shotgunPellets : 1); k++) {
    let yaw = a.yaw,
      pitch = a.pitch;
    if (shotgun) {
      const radius = cone * Math.sqrt(Math.random()),
        angle = Math.random() * Math.PI * 2;
      yaw += (radius * Math.cos(angle)) / Math.max(0.2, Math.cos(pitch));
      pitch += radius * Math.sin(angle);
    } else {
      yaw += (Math.random() - 0.5) * r * 2;
      pitch += (Math.random() - 0.5) * r * 2;
    }
    const dx = Math.sin(yaw) * Math.cos(pitch),
      dy = Math.sin(pitch),
      dz = -Math.cos(yaw) * Math.cos(pitch),
      hit = castShot(a, dx, dy, dz);
    addTracer(a, dx, dy, dz, hit.dist);
    for (const n of nades) {
      if (n.dud) continue;
      const nx = n.x - a.x, ny = n.y - a.y - a.eye, nz = n.z - a.z,
        along = nx * dx + ny * dy + nz * dz;
      if (along > 0 && along < hit.dist &&
          Math.hypot(nx - dx * along, ny - dy * along, nz - dz * along) < 0.2) shot.add(n);
    }
    addImpacts(a, dx, dy, dz, hit.surfaces);
    if (hit.target < 0) continue;
    const total = totals.get(hit.target) ?? { amount: 0, heads: 0, hits: 0, direct: false };
    const victim = actors[hit.target];
    if (victim.team !== a.team && !victim.safe) {
      addBlood(a, dx, dy, dz, hit.dist, hit.target, hit.head);
      if (!hit.through) total.direct = true;
    }
    total.amount += (hit.head ? headDamage[g] : damage[g]) * hit.scale;
    total.heads += Number(hit.head);
    total.hits++;
    totals.set(hit.target, total);
  }
  sound(a, shotgun || g === 6 ? 3 : g === 5 ? m4Sound : g); // QuartenはDeagleの発射音
  a.ammo[g]--;
  a.reload = 0;
  a.cool = delay[g];
  a.safe = 0;
  a.flash = 6;
  applyRecoil(a, g);
  const early = a.burst < 4;
  a.burst++;
  a.bloom = Math.min(
    0.14,
    a.bloom + (g === 3 ? 0.08 : g === 2 ? 0.009 : isRifle(g) && early ? 0.004 : 0.016),
  );
  for (const [target, total] of totals) {
    const amount = Math.round(total.amount);
    const victim = actors[target];
    const hitY = a.y + a.eye;
    const blockedBySmoke =
      smokeBlocks(a.x, hitY, a.z, victim.x, victim.y + victim.eye * 0.6, victim.z);
    if (amount && a === p && total.direct && !blockedBySmoke) {
      sound(a, 5, true);
    }
    if (amount) {
      damageTarget(
        a,
        victim,
        amount,
        total.heads * 2 >= total.hits,
        undefined,
        amount,
      );
    }
  }
  for (const n of shot) {
    if (n.type === FLASH) {
      n.dud = true;
      const idx = nades.indexOf(n);
      if (idx >= 0) nades.splice(idx, 1);
    } else {
      detonate(n);
    }
  }
}
function throwNade(a: Actor, lob: boolean, yaw = a.yaw, pitch = a.pitch) {
  nades.push(makeNade(a.nade, a.id, a.team, a.x, a.y + a.eye - 0.1, a.z, yaw, pitch + 0.12,
    lob ? nadeTuning.lobSpeed : nadeTuning.throwSpeed, a.vx * 0.6, a.vz * 0.6));
  if (network.active && human(a)) {
    const thrown = nades[nades.length - 1];
    if (network.launch(a, thrown)) detonate(thrown);
  }
  a.nade = -1;
  a.nadeEquipped = false;
  a.switchTicks = equipTicks[a.gun];
  a.safe = 0;
  sound(a, 11);
}
function flashActor(b: Actor, n: Nade) {
  const ex = b.x - n.x, ey = b.y + b.eye - n.y, ez = b.z - n.z,
    d = Math.hypot(ex, ey, ez) || 0.01;
  if (d > 25 || trace(n.x, n.y + 0.1, n.z, ex, ey - 0.1, ez) < 1 ||
      smokeBlocks(n.x, n.y, n.z, b.x, b.y + b.eye, b.z)) return;
  const dot = -(Math.sin(b.yaw) * Math.cos(b.pitch) * ex + Math.sin(b.pitch) * ey -
      Math.cos(b.yaw) * Math.cos(b.pitch) * ez) / d,
    seconds = (dot > 0.5 ? 3.2 : dot > -0.2 ? 1.6 : 0.3) * (1 - Math.max(0, d - 10) / 20);
  b.blind = Math.max(b.blind, Math.round(seconds * 128));
  if (b !== p) b.target = b.aimTarget = -1;
}
function detonate(n: Nade) {
  if (n.dud) return;
  const index = nades.indexOf(n);
  if (index < 0) return;
  nades.splice(index, 1);
  addBlast(n, s.tick);
  s.sound(18 + n.type, n.x, n.y, n.z, false);
  const owner = actors[n.owner],
    alive = actors.filter((b) => b.id < s.count && b.hp > 0 && !b.safe);
  if (n.type === FLASH) for (const b of alive) flashActor(b, n);
  else if (n.type === FRAG) {
    const blastClearTicks = 320;
    for (const zone of zones) {
      if (zone.type !== SMOKE) continue;
      const zDist = Math.hypot(zone.x - n.x, zone.y + 1 - n.y, zone.z - n.z);
      if (zDist < 8) {
        const z = zone as typeof zone & { clearedUntil?: number };
        z.clearedUntil = Math.max(z.clearedUntil ?? 0, z.age + blastClearTicks);
        z.life = Math.max(z.life, z.clearedUntil + 120);
      }
    }
    for (const b of alive) {
      const dx = b.x - n.x, dy = b.y + 0.9 - n.y, dz = b.z - n.z,
        d = Math.hypot(dx, dy, dz);
      if (d >= 8 || (trace(n.x, n.y + 0.1, n.z, dx, dy - 0.1, dz) < 1 &&
          trace(n.x, n.y + 0.1, n.z, dx, b.y + b.eye - n.y - 0.1, dz) < 1)) continue;
      const amount = Math.round(d <= 1 ? 100 : (100 * (8 - d)) / 7);
      if (amount) damageTarget(owner, b, amount, false, nadeNames[FRAG], amount, false, true);
    }
    // ダメージを与えた後で、壁を大きく吹き飛ばす
    if (carve(n.x, n.y, n.z, 0)) removeFloatingMarks();
  } else {
    const y = topAt(n.x, n.z, 0.08, n.y),
      near = (zone: { x: number; z: number }) => Math.hypot(zone.x - n.x, zone.z - n.z) < 3.5;
    if (n.type === SMOKE) {
      for (let i = zones.length - 1; i >= 0; i--)
        if (zones[i].type === MOLOTOV && near(zones[i])) zones.splice(i, 1);
      zones.push({ type: SMOKE, owner: n.owner, x: n.x, y, z: n.z, age: 0,
        life: nadeTuning.smokeTicks, r: nadeTuning.smokeRadius });
    } else if (!zones.some((zone) => zone.type === SMOKE && near(zone)))
      zones.push({ type: MOLOTOV, owner: n.owner, x: n.x, y, z: n.z, age: 0,
        life: nadeTuning.fireTicks, r: nadeTuning.fireRadius });
  }
}
function updateNades() {
  for (let i = nades.length - 1; i >= 0; i--) {
    if (i >= nades.length) continue;
    if (nades[i].dud) {
      nades.splice(i, 1);
      continue;
    }
    if (stepNade(nades[i], dt)) detonate(nades[i]);
  }
  for (let i = zones.length - 1; i >= 0; i--) {
    const zone = zones[i];
    if (++zone.age >= zone.life) zones.splice(i, 1);
    else if (zone.type === MOLOTOV && zone.age % 32 === 0)
      for (let j = 0; j < s.count; j++) {
        const b = actors[j];
        if (b.hp > 0 && Math.hypot(b.x - zone.x, b.z - zone.z) < zone.r && Math.abs(b.y - zone.y) < 1)
          damageTarget(actors[zone.owner], b, 10, false, nadeNames[MOLOTOV], 10, false, true);
      }
  }
}
const dodgeChance = [0.05, 0.15, 0.3, 0.5, 0.75, 0.95];
function seesPoint(a: Actor, x: number, y: number, z: number) {
  const profile = botProfile(),
    dx = x - a.x, dy = y - a.y - a.eye, dz = z - a.z,
    flat = Math.hypot(dx, dz) || 0.01;
  return flat <= profile.viewRange &&
    (Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz) / flat >= Math.cos((profile.viewFov * Math.PI) / 360) &&
    trace(a.x, a.y + a.eye, a.z, dx, dy, dz) >= 1 &&
    !smokeBlocks(a.x, a.y + a.eye, a.z, x, y, z);
}
function runFrom(a: Actor, x: number, z: number) {
  const away = Math.atan2(a.z - z, a.x - x),
    side = a.id % 2 ? 1 : -1;
  for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.7, -1.7]) {
    const angle = away + turn * side,
      dx = Math.cos(angle), dz = Math.sin(angle);
    if ([0.4, 0.9].every((d) => actorCanMoveTo(a, a.x + dx * d, a.z + dz * d))) {
      move(a, dx, dz, movementTuning.runSpeed);
      return;
    }
  }
  move(a, 0, 0, 0);
}
function dodgeNade(a: Actor) {
  const fire = zones.find((zone) => zone.type === MOLOTOV &&
    Math.hypot(a.x - zone.x, a.z - zone.z) < zone.r + 0.3 && Math.abs(a.y - zone.y) < 1);
  if (fire) {
    runFrom(a, fire.x, fire.z);
    return true;
  }
  if (a.blind) return false;
  for (const n of nades) {
    if (n.type === SMOKE || n.dud) continue;
    let seen = a.nadeSeen.get(n.id);
    if (seesPoint(a, n.x, n.y, n.z)) {
      if (!seen) a.nadeSeen.set(n.id, (seen = { ticks: 0, roll: Math.random() }));
      seen.ticks++;
    }
    if (!seen) continue;
    const chance = Math.min(0.98, dodgeChance[botDifficulty - 1] *
      (n.team === a.team ? 1.5 : 1) * Math.min(1.15, 0.7 + seen.ticks / 256));
    if (seen.roll >= chance) continue;
    if (!n.land || s.tick - n.landTick! >= 16) {
      n.land = predictNade(n, dt);
      n.landTick = s.tick;
    }
    const land = n.land,
      distance = Math.hypot(land.x - a.x, land.z - a.z);
    if (n.type === FLASH) {
      if (land.ticks - (s.tick - n.landTick!) > 80 || distance > 25) continue;
      a.yaw = a.aimYaw = approachAngle(a.yaw, Math.atan2(a.x - land.x, -(a.z - land.z)), 12 * dt);
      move(a, 0, 0, 0);
      return true;
    }
    if (distance > (n.type === FRAG ? 8 : nadeTuning.fireRadius + 1.2)) continue;
    if (a.dodgeId !== n.id) {
      a.dodgeId = n.id;
      const spot = n.type === FRAG ? retreatSpot(a, land) : undefined;
      a.dodgeSpot = spot && Math.hypot(spot.x - a.x, spot.z - a.z) < 5 &&
        (spot.x - a.x) * (a.x - land.x) + (spot.z - a.z) * (a.z - land.z) > 0 ? spot : undefined;
    }
    if (n.type === FRAG &&
        trace(land.x, land.y + 0.1, land.z, a.x - land.x, a.y + 0.9 - land.y - 0.1, a.z - land.z) < 1 &&
        trace(land.x, land.y + 0.1, land.z, a.x - land.x, a.y + a.eye - land.y - 0.1, a.z - land.z) < 1)
      move(a, 0, 0, 0);
    else if (!a.dodgeSpot || !moveBotTo(a, a.dodgeSpot.x, a.dodgeSpot.z, movementTuning.runSpeed))
      runFrom(a, land.x, land.z);
    return true;
  }
  return false;
}
function botThrow(a: Actor) {
  if (a.nade < 0 || a.switchTicks || a.blind || s.tick < a.nadeCooldown ||
      (s.tick + a.id) % 32 || (a.target >= 0 && canSee(a, actors[a.target]))) return;
  const goal = guessEnemy(a, s.tick);
  if (!goal) return;
  const distance = Math.hypot(goal.x - a.x, goal.z - a.z),
    yaw = Math.atan2(goal.x - a.x, -(goal.z - a.z));
  if (distance < 7 || distance > 22 || Math.abs(angleDelta(a.yaw, yaw)) > 0.7) return;
  a.nadeCooldown = s.tick + 384;
  if (Math.random() > 0.45) return;
  for (const pitch of [-0.1, 0.1, 0.3, 0.55]) {
    const land = predictNade(makeNade(a.nade, a.id, a.team, a.x, a.y + a.eye - 0.1, a.z,
      yaw, pitch + 0.12, nadeTuning.throwSpeed), dt);
    if (Math.hypot(land.x - goal.x, land.z - goal.z) > 3.5) continue;
    if (actors.some((b) => b.id < s.count && b.team === a.team && b.hp > 0 &&
        Math.hypot(land.x - b.x, land.z - b.z) < 5)) continue;
    throwNade(a, false, yaw, pitch);
    return;
  }
}
export const finisherTicks = 102,
  finisherCutAt = 38;
function startFinisher(a: Actor, b: Actor) {
  const yaw = Math.atan2(b.x - a.x, -(b.z - a.z));
  a.yaw = b.yaw = yaw;
  a.pitch = b.pitch = 0;
  a.eye = b.eye = 1.6;
  a.y = floorAt(a.x, a.z, a.y);
  b.y = floorAt(b.x, b.z, b.y);
  const x = b.x - Math.sin(yaw) * 0.75,
    z = b.z + Math.cos(yaw) * 0.75;
  if (canMoveTo(x, z, a.y, bodyHeight(a))) {
    a.x = x;
    a.z = z;
    a.y = floorAt(x, z, a.y);
  }
  a.vx = a.vy = a.vz = b.vx = b.vy = b.vz = 0;
  a.use = b.use = 0;
  a.finisher = finisherTicks;
  a.finisherTarget = b.id;
  b.heldBy = a.id;
}
function cancelFinisher(a: Actor) {
  if (a.finisher && actors[a.finisherTarget].heldBy === a.id)
    actors[a.finisherTarget].heldBy = -1;
  a.finisher = 0;
}
function updateFinisher(a: Actor) {
  if (--a.finisher !== finisherCutAt) return;
  const b = actors[a.finisherTarget];
  if (b.heldBy !== a.id) return;
  b.heldBy = -1;
  damageTarget(a, b, knifeStats.backstabDamage, false,
    "KNIFE", 0, true);
}
function cutWall(a: Actor, x: number, y: number, z: number) {
  if (!carve(x, y, z, knifeStats.wallRadius, knifeStats.wallPower)) return;
  removeFloatingMarks();
  sound(a, 15);
}

function slashWall(a: Actor, fx: number, fz: number) {
  const flat = Math.cos(a.pitch), dx = fx * flat, dz = fz * flat, dy = Math.sin(a.pitch);
  // Sweep down from the crosshair so low cover can also catch the blade.
  for (const height of [a.eye, a.eye * 0.55, 0.3]) {
    const y = a.y + height;
    const hit = trace(a.x, y, a.z, dx, dy, dz);
    if (hit > knifeStats.range || y + dy * hit < 0) continue;
    const x = a.x + dx * hit, z = a.z + dz * hit;
    if (Math.max(Math.abs(x), Math.abs(z)) >= mapSize / 2 - 1e-5) return;
    const centerY = y + dy * hit;
    cutWall(a, x + dx * 0.45, centerY - (height === a.eye ? 0.65 : 0), z + dz * 0.45);
    return;
  }
}
function knifeAttack(a: Actor) {
  a.knifeCooldown = knifeStats.cooldownTicks;
  a.knifeSwing = knifeStats.swingTicks;
  a.safe = 0;
  const fx = Math.sin(a.yaw), fz = -Math.cos(a.yaw),
    originY = a.y + a.eye * 0.68;
  let target: Actor | undefined,
    nearest = knifeStats.range;
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (a === b || b.hp <= 0 || b.team === a.team || b.safe || b.heldBy >= 0) continue;
    const dx = b.x - a.x,
      dz = b.z - a.z,
      distance = Math.hypot(dx, dz);
    if (distance > nearest || distance < 1e-8) continue;
    const forward = (dx * fx + dz * fz) / distance;
    if (forward < knifeStats.attackCos) continue;
    const dy = b.y + b.eye * 0.55 - originY,
      rayLength = Math.hypot(distance, dy);
    if (Math.abs(dy) > 1.15) continue;
    const obstruction = trace(
      a.x,
      originY,
      a.z,
      dx / rayLength,
      dy / rayLength,
      dz / rayLength,
    );
    if (obstruction < rayLength - 0.35) continue;
    nearest = distance;
    target = b;
  }
  if (!target) return slashWall(a, fx, fz);
  const dx = a.x - target.x,
    dz = a.z - target.z,
    distance = Math.hypot(dx, dz),
    victimForward = (dx * Math.sin(target.yaw) - dz * Math.cos(target.yaw)) / distance,
    backstab = victimForward <= knifeStats.backstabDot;
  if (backstab) {
    startFinisher(a, target);
    return;
  }
  damageTarget(
    a,
    target,
    knifeStats.slashDamage,
    false,
    "KNIFE",
  );
}
function axis(
  v: number,
  positive: string,
  negative: string,
) {
  const pos = input.keys.has(positive) || input.taps.has(positive),
    neg = input.keys.has(negative) || input.taps.has(negative),
    dir = +pos - +neg;
  return { v, dir };
}
const physicsDt = dt;
function playerVelocity(yaw: number, ground: boolean, commit: boolean, dt = physicsDt) {
  const k = input.keys,
    slow = k.has("ShiftLeft") || k.has("ShiftRight"),
    low = k.has("ControlLeft") || k.has("ControlRight"),
    c = Math.cos(yaw), d = Math.sin(yaw),
    side = axis(p.vx * c + p.vz * d, "KeyD", "KeyA"),
    front = axis(p.vx * d - p.vz * c, "KeyW", "KeyS");
  if (commit) input.taps.clear();
  const speed = playerSpeed(),
    scale = speed / (Math.hypot(side.dir, front.dir) || 1);
  function accelerate({ v, dir }: typeof side) {
    const target = dir * scale;
    if (!ground)
      return v + (target - v) * movementTuning.airControlGain;
    if (!dir)
      return v * Math.exp(-movementTuning.releaseDecelerationRate * dt);
    if (v * dir < 0) {
      const brakeTime = Math.abs(v) / movementTuning.counterBrakeAcceleration;
      if (brakeTime >= dt)
        return v - Math.sign(v) * movementTuning.counterBrakeAcceleration * dt;
      const accelerateTime = dt - brakeTime;
      return target * (1 - Math.exp(
        -movementTuning.counterAccelerationRate * accelerateTime,
      ));
    }
    return target + (v - target) * Math.exp(
      -movementTuning.groundAccelerationRate * dt,
    );
  }
  const x = accelerate(side), z = accelerate(front),
    limit = Math.max(speed, Math.hypot(p.vx, p.vz)),
    factor = Math.min(1, limit / (Math.hypot(x, z) || 1));
  return {
    vx: (x * c + z * d) * factor,
    vz: (x * d - z * c) * factor,
    silent: slow || low,
  };
}

const bodyHeight = (a: Actor) => Math.min(standingHeight, a.eye + 0.15);
function updateEye(a: Actor, low: boolean, rate: number) {
  const next = a.eye + ((low ? 1.07 : 1.6) - a.eye) * rate;
  const ceiling = next > a.eye ? ceilingAt(a.x, a.z, actorRadius, a.y + bodyHeight(a)) : Infinity;
  a.eye = Math.min(next, ceiling - a.y - 0.15);
}

function actorCanMoveTo(a: Actor, x: number, z: number) {
  if (!canMoveTo(x, z, a.y, bodyHeight(a))) return false;
  const minimum = actorRadius * 2;
  for (const other of actors) {
    if (other === a || other.id >= s.count || other.hp <= 0 ||
        Math.abs(other.y - a.y) > 1.4) continue;
    const current = Math.hypot(a.x - other.x, a.z - other.z),
      candidate = Math.hypot(x - other.x, z - other.z);
    if (candidate < minimum &&
        (current >= minimum || candidate <= current + 1e-5)) return false;
  }
  return true;
}

export function cameraPosition(seconds: number, yaw: number) {
  if (!seconds || !p.hp || (s.end && !escapingC4()) || planting(p) || defusing(p) || p.finisher || p.heldBy >= 0)
    return p;
  const floor = floorAt(p.x, p.z, p.y);
  const launching = input.jump && p.y === floor && p.vy === 0 &&
    (jumpDeadline === Infinity || performance.now() <= jumpDeadline);
  const grounded = !launching && p.y <= floor + 0.001 && p.vy <= 0;
  const dt = network.active ? tickMs / 2000 : physicsDt;
  const { vx, vz } = playerVelocity(yaw, grounded, false, dt);
  let x = p.x, z = p.z;
  if (actorCanMoveTo(p, x + vx * dt, z)) x += vx * seconds;
  if (actorCanMoveTo(p, x, z + vz * dt)) z += vz * seconds;
  const vy = launching ? jumpSpeed : p.vy;
  const headroom = vy > 0 ? ceilingAt(x, z, actorRadius, p.y + bodyHeight(p)) - bodyHeight(p) : Infinity;
  const y = grounded ? p.y : clamp(p.y + (vy - 18 * dt) * seconds, floor, headroom);
  return { x, y, z };
}
function move(a: Actor, x = 0, z = 0, v = 0, dt = physicsDt) {
  const ground = floorAt(a.x, a.z, a.y),
    grounded = a.y <= ground + 0.001 && a.vy <= 0;
  let silent = false;
  if (a === p) {
    ({ vx: a.vx, vz: a.vz, silent } = playerVelocity(a.yaw, grounded, true, dt));
  } else {
    const scale = (v * (1 - 0.48 * Math.min(1, a.tag / 28))) / (Math.hypot(x, z) || 1);
    a.vx = x * scale;
    a.vz = z * scale;
  }
  if (Math.hypot(a.vx, a.vz) < 1e-8) a.vx = a.vz = 0;
  const nx = a.x + a.vx * dt,
    nz = a.z + a.vz * dt;
  // A combat step must stop at an obstacle instead of sliding toward the enemy.
  const canMoveX = actorCanMoveTo(a, nx, a.z),
    canMoveZ = actorCanMoveTo(a, canMoveX ? nx : a.x, nz);
  if (a !== p && s.tick < a.strafeUntil && (!canMoveX || !canMoveZ)) {
    a.vx = a.vz = 0;
    a.strafeUntil = s.tick;
  } else {
    if (canMoveX) a.x = nx;
    else a.vx = 0;
    if (canMoveZ) a.z = nz;
    else a.vz = 0;
  }
  const floor = floorAt(a.x, a.z, a.y);
  if (grounded && Math.abs(ground - floor) <= 0.22) {
    a.y = floor;
    a.vy = 0;
    a.apexCrouch = false;
    a.apexCrouchUsed = false;
  }
  else {
    const crouching = a === p
      ? input.keys.has("ControlLeft") || input.keys.has("ControlRight")
      : a.apexCrouch;
    if (crouching && !a.apexCrouchUsed && a.vy >= 0.8 && a.vy <= 1.55) {
      a.vy += apexCrouchImpulse;
      a.apexCrouch = false;
      a.apexCrouchUsed = true;
    }
    a.vy -= 18 * dt;
    const ceiling = a.vy > 0 ? ceilingAt(a.x, a.z, actorRadius, a.y + bodyHeight(a)) : Infinity;
    a.y += a.vy * dt;
    if (a.y + bodyHeight(a) > ceiling) {
      a.y = ceiling - bodyHeight(a);
      a.vy = 0;
    }
    if (a.y <= floor) {
      if (a.vy < -3) sound(a, 10);
      a.vy = 0;
      a.y = floor;
      a.apexCrouch = false;
      a.apexCrouchUsed = false;
    }
  }
  const pace = Math.hypot(a.vx, a.vz);
  if (pace > 0.3) {
    if (s.tick - a.movedTick >= footstepTuning.stillTicks)
      a.step = footstepTuning.stepDistance - footstepTuning.quietDistance;
    a.movedTick = s.tick;
  }
  if (a.y === floor && (a.step += pace * dt) > footstepTuning.stepDistance) {
    if (!silent) sound(a, floor > 0 ? 15 : 4);
    a.step = 0;
  }
}
function resolveActorCollisions() {
  const minimum = actorRadius * 2 + 0.002;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < s.count; i++) {
      const a = actors[i];
      if (a.hp <= 0) continue;
      for (let j = i + 1; j < s.count; j++) {
        const b = actors[j];
        if (b.hp <= 0 || Math.abs(a.y - b.y) > 1.4) continue;
        let dx = a.x - b.x,
          dz = a.z - b.z,
          distance = Math.hypot(dx, dz);
        if (distance >= minimum) continue;
        if (distance < 1e-5) {
          dx = a.id % 2 ? 1 : -1;
          dz = 0;
          distance = 1;
        }
        const push = minimum - distance,
          nx = dx / distance,
          nz = dz / distance,
          halfX = nx * push * 0.5,
          halfZ = nz * push * 0.5,
          canA = canMoveTo(a.x + halfX, a.z + halfZ, a.y, bodyHeight(a)),
          canB = canMoveTo(b.x - halfX, b.z - halfZ, b.y, bodyHeight(b));
        if (canA && canB) {
          a.x += halfX;
          a.z += halfZ;
          b.x -= halfX;
          b.z -= halfZ;
        } else if (canA && canMoveTo(a.x + nx * push, a.z + nz * push, a.y, bodyHeight(a))) {
          a.x += nx * push;
          a.z += nz * push;
        } else if (canB && canMoveTo(b.x - nx * push, b.z - nz * push, b.y, bodyHeight(b))) {
          b.x -= nx * push;
          b.z -= nz * push;
        }
      }
    }
  }
}
function findBotTakeoff(a: Actor, goalX: number, goalZ: number) {
  const ground = floorAt(a.x, a.z, a.y),
    targetFloor = floorAt(goalX, goalZ),
    rise = targetFloor - ground;
  if (rise < 0.22 || rise > botJumpTuning.maxRise) return undefined;
  let best = Infinity,
    takeoff: { x: number; z: number } | undefined;
  for (const radius of [0.8, 1.15, botJumpTuning.takeoffRadius]) {
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8,
        x = goalX + Math.cos(angle) * radius,
        z = goalZ + Math.sin(angle) * radius,
        candidateFloor = floorAt(x, z),
        route = next(a.x, a.z, x, z);
      if (
        route === -2 ||
        Math.abs(candidateFloor - ground) > 0.22 ||
        !actorCanMoveTo(a, x, z)
      ) continue;
      const score = Math.hypot(x - a.x, z - a.z) +
        Math.hypot(goalX - x, goalZ - z) * 0.2;
      if (score < best) {
        best = score;
        takeoff = { x, z };
      }
    }
  }
  return takeoff;
}
function moveBotJump(a: Actor, speed: number) {
  const x = a.botJumpTargetX - a.x,
    z = a.botJumpTargetZ - a.z,
    beforeX = a.x,
    beforeZ = a.z;
  move(a, x, z, speed);
  if (Math.hypot(a.x - beforeX, a.z - beforeZ) < 0.001 &&
      a.y === floorAt(a.x, a.z, a.y) && a.vy === 0) a.botJumpBlocked++;
  else a.botJumpBlocked = 0;
  if (a.botJumpBlocked >= 3 || s.tick >= a.botJumpUntil ||
      (s.tick > a.botJumpCooldown - 200 + 8 && a.vy === 0)) {
    a.botJumpUntil = 0;
    a.botJumpBlocked = 0;
    a.apexCrouch = false;
    return false;
  }
  return true;
}
function moveBotTo(a: Actor, goalX: number, goalZ: number, speed: number) {
  const retrievingBomb = s.bomb && !s.planted && a.team === 1 && s.carrier < 0 &&
    Math.hypot(goalX - s.bx, goalZ - s.bz) < 0.6;
  const approachingPlantedBomb = s.bomb && s.planted && a.team === 2 &&
    Math.hypot(goalX - s.bx, goalZ - s.bz) < 0.6;
  const directBombTarget = retrievingBomb || approachingPlantedBomb;
  const distToBomb = s.bomb ? Math.hypot(s.bx - a.x, s.bz - a.z) : Infinity;

  if (!Number.isFinite(a.navGoalX) ||
      Math.hypot(goalX - a.navGoalX, goalZ - a.navGoalZ) > 0.75) {
    a.navGoalX = goalX;
    a.navGoalZ = goalZ;
    a.navStuckTicks = a.navDetourUntil = 0;
  }

  // ① 近くの乗れる木箱へ寄り道してジャンプで乗る判定（スパイク回収・解除接近中は寄り道しない）
  if (!directBombTarget && s.tick < a.crateUntil && Number.isFinite(a.crateGoalX)) {
    const distCrate = Math.hypot(a.crateGoalX - a.x, a.crateGoalZ - a.z);
    if (distCrate < 0.45 && floorAt(a.x, a.z, a.y) > 0.15) {
      a.crateUntil = 0;
    } else {
      goalX = a.crateGoalX;
      goalZ = a.crateGoalZ;
    }
  } else if (
    !directBombTarget &&
    s.tick >= a.crateCooldown &&
    a.botJumpUntil <= s.tick &&
    a.y <= floorAt(a.x, a.z, a.y) + 0.02
  ) {
    const threat = a.target >= 0 ? actors[a.target] : undefined;
    const crate = nearbyCrateSpot(
      a,
      5.0,
      threat && threat.hp > 0 ? threat : undefined,
    );
    if (crate && crate.needsJump) {
      a.crateGoalX = crate.x;
      a.crateGoalZ = crate.z;
      a.crateUntil = s.tick + 220;
      a.crateCooldown = s.tick + 520 + (a.id % 5) * 40;
      goalX = crate.x;
      goalZ = crate.z;
    } else {
      a.crateCooldown = s.tick + 96;
    }
  }

  const remaining = Math.hypot(goalX - a.x, goalZ - a.z);
  const arriveRadius = retrievingBomb ? 0.85 : approachingPlantedBomb ? 0.7 : 0.12;
  if (remaining < arriveRadius) {
    a.botJumpUntil = 0;
    a.navStuckTicks = a.navDetourUntil = 0;
    move(a, 0, 0, 0);
    return true;
  }

  let targetX = goalX,
    targetZ = goalZ;
  if (s.tick < a.navDetourUntil &&
      Math.hypot(a.navDetourX - a.x, a.navDetourZ - a.z) > 0.25) {
    targetX = a.navDetourX;
    targetZ = a.navDetourZ;
  } else {
    a.navDetourUntil = 0;
  }

  const rise = floorAt(goalX, goalZ) - a.y,
    needsJump = !directBombTarget && (a.botJumpUntil > s.tick ||
      (rise > 0.22 && rise <= botJumpTuning.maxRise && remaining < 3.5 &&
        blocked(goalX, goalZ, a.y + 0.22)));
  let route = needsJump ? -2 : next(a.x, a.z, targetX, targetZ);
  if (route === -2 && !needsJump && targetX !== goalX) {
    a.navDetourUntil = 0;
    targetX = goalX;
    targetZ = goalZ;
    route = next(a.x, a.z, targetX, targetZ);
  }
  if (route === -2) {
    if (a.botJumpUntil > s.tick) return moveBotJump(a, speed);
    if (s.tick >= a.botJumpCooldown) {
      const takeoff = findBotTakeoff(a, goalX, goalZ);
      if (takeoff) {
        if (Math.hypot(takeoff.x - a.x, takeoff.z - a.z) > 0.42) {
          targetX = takeoff.x;
          targetZ = takeoff.z;
          route = next(a.x, a.z, targetX, targetZ);
          if (route >= 0) {
            targetX = px(route);
            targetZ = pz(route);
          }
        } else if (a.y === floorAt(a.x, a.z, a.y) && a.vy === 0) {
          a.botJumpTargetX = goalX;
          a.botJumpTargetZ = goalZ;
          a.botJumpUntil = s.tick + botJumpTuning.probeTicks;
          a.botJumpCooldown = s.tick + 200;
          a.botJumpBlocked = 0;
          a.vy = jumpSpeed;
          a.apexCrouch = true;
          a.apexCrouchUsed = false;
          sound(a, 11);
          return moveBotJump(a, speed);
        }
      }
      if (route === -2) {
        a.navStuckTicks = 0;
        move(a, 0, 0, 0);
        return false;
      }
    } else {
      a.navStuckTicks = 0;
      move(a, 0, 0, 0);
      return false;
    }
  }
  if (route >= 0) {
    targetX = px(route);
    targetZ = pz(route);
  }

  // ② 壁から離れた位置を通るようにウェイポイントを補正（スパイク回収・解除接近中・木箱登り中は補正しない）
  if (!directBombTarget && !needsJump && s.tick >= a.crateUntil && remaining > 1.8) {
    const open = openLanePoint(a, { x: targetX, z: targetZ }, 1.0);
    if (open && wallClearance(a) < 1.2) {
      targetX = open.x;
      targetZ = open.z;
    }
  }

  // ③ 進行方向が壁に近すぎる場合、壁と逆側へ軽く押し離すベクトルを足す（スパイク近くでは押し離さない）
  let moveX = targetX - a.x,
    moveZ = targetZ - a.z;
  if (!directBombTarget && !needsJump && s.tick >= a.crateUntil && distToBomb > 2.2) {
    const floor = floorAt(a.x, a.z, a.y);
    let pushX = 0,
      pushZ = 0;
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4;
      const sx = Math.sin(ang),
        sz = Math.cos(ang);
      if (blocked(a.x + sx * 0.95, a.z + sz * 0.95, floor)) {
        pushX -= sx;
        pushZ -= sz;
      }
    }
    const pushLen = Math.hypot(pushX, pushZ);
    if (pushLen > 0.01) {
      const moveLen = Math.hypot(moveX, moveZ) || 1;
      moveX = moveX / moveLen + (pushX / pushLen) * 0.45;
      moveZ = moveZ / moveLen + (pushZ / pushLen) * 0.45;
    }
  }

  const stepLength = Math.hypot(moveX, moveZ) || 1,
    probeX = a.x + (moveX / stepLength) * 0.05,
    probeZ = a.z + (moveZ / stepLength) * 0.05;
  if (!actorCanMoveTo(a, a.x, probeZ) && Math.abs(moveX) > 0.02)
    moveZ = 0;
  else if (!actorCanMoveTo(a, probeX, a.z) && Math.abs(moveZ) > 0.02)
    moveX = 0;
  const beforeDistance = Math.hypot(targetX - a.x, targetZ - a.z);
  move(a, moveX, moveZ, speed);
  if (beforeDistance - Math.hypot(targetX - a.x, targetZ - a.z) < 0.002) {
    if (++a.navStuckTicks >= 24) {
      const dx = goalX - a.x,
        dz = goalZ - a.z,
        length = Math.hypot(dx, dz) || 1;
      let best = Infinity;
      for (let choice = 0; choice < 4; choice++) {
        const side = choice % 2 ? -1 : 1,
          x = choice < 2
            ? a.x - (dz / length) * side * 1.15
            : a.x + (dx / length) * side * 1.15,
          z = choice < 2
            ? a.z + (dx / length) * side * 1.15
            : a.z + (dz / length) * side * 1.15;
        if (!actorCanMoveTo(a, x, z) || next(x, z, goalX, goalZ) === -2)
          continue;
        const score = Math.hypot(goalX - x, goalZ - z) +
          (choice === a.id % 4 ? 0 : 0.5);
        if (score < best) {
          best = score;
          a.navDetourX = x;
          a.navDetourZ = z;
        }
      }
      a.navDetourUntil = Number.isFinite(best) ? s.tick + 80 : 0;
      a.navStuckTicks = 0;
    }
  } else {
    a.navStuckTicks = 0;
  }
  return true;
}
function planting(a: Actor) {
  return (
    s.bomb && !s.planted && s.carrier === a.id &&
    usingBomb(a) && !shouldSave(a) &&
    mapInfo.sites.some(
      (p) => Math.abs(a.x - p.x) < p.half && Math.abs(a.z - p.z) < p.half,
    ) &&
    a.y === floorAt(a.x, a.z, a.y) && a.vy === 0
  );
}
function takeOff() {
  if (jumpUntil < s.tick || p.vy !== 0 || p.y !== floorAt(p.x, p.z, p.y)) return;
  discardJump();
  p.vy = jumpSpeed;
  p.apexCrouch = false;
  p.apexCrouchUsed = false;
  latency?.jump(s.tick);
  sound(p, 11);
}
function startReload(a: Actor) {
  a.reload = reloadTimeOf(a.gun);
  sound(a, 6);
}
const canShootNow = (a: Actor) => !a.reload || a.gun === 4;
// Two equal collision steps per command preserve the original small step
// size. Authoritative play, prediction and replay all enter here.
function onlineMovement() {
  if (input.jump) p.bufferedJump = Math.ceil(jumpBufferTicks * dt * 60);
  for (let i = 0; i < 2; i++) {
    updateEye(p, input.keys.has("ControlLeft") || input.keys.has("ControlRight"), 0.24);
    if (p.bufferedJump) {
      jumpUntil = s.tick;
      takeOff();
      if (jumpUntil < 0) p.bufferedJump = 0;
    }
    move(p, 0, 0, 0, tickMs / 2000);
  }
  if (p.bufferedJump) p.bufferedJump--;
}
let predicting = false;
export function predictMovement() {
  if (!p.hp || ((s.end || s.matchWinner) && !escapingC4()) || p.finisher || p.heldBy >= 0 || planting(p) || defusing(p)) return;
  predicting = true;
  try {
    onlineMovement();
  } finally { predicting = false; }
}
export function look() {
  const speed = input.sens * 0.002 * (s.zoom === 3 ? input.mult * 0.55 : s.zoom ? input.mult / (s.zoom * 2) : 1);
  if (input.my > 0)
    p.recoilPitch = Math.max(0, p.recoilPitch - input.my * speed);
  if (input.mx * p.recoilYaw < 0)
    p.recoilYaw = Math.sign(p.recoilYaw) *
      Math.max(0, Math.abs(p.recoilYaw) - Math.abs(input.mx * speed));
  p.yaw += input.mx * speed;
  p.pitch = Math.max(-1.53, Math.min(1.53, p.pitch - input.my * speed));
  input.mx = input.my = 0;
}
function player(locked: boolean, now?: number) {
  const k = input.keys;
  look();
  if (locked) {
    discardJump();
    latency?.cancel();
    input.taps.clear();
    return;
  }
  if (input.slot) equip(input.slot);
  if ((p.gun === 1 || p.gun === 6) && (p.switchTicks || p.reload)) s.zoom = 0;
  else if (!p.knifeEquipped && !p.nadeEquipped && input.zoom && p.gun === 1)
    s.zoom = (s.zoom + 1) % 3;
  // Quartenは右クリックで2.5倍のスコープ（zoom = 3）
  else if (!p.knifeEquipped && !p.nadeEquipped && input.zoom && p.gun === 6)
    s.zoom = s.zoom ? 0 : 3;
  if (network.active) {
    if (network.moveThisStep) onlineMovement();
  } else localMovement(k, now);
  if (!locked && !p.knifeEquipped && !p.nadeEquipped && input.reload && p.ammo[p.gun] < cap[p.gun] && p.reserve[p.gun] && !p.reload) {
    s.zoom = 0;
    startReload(p);
  }
  playerAttack();
}
function localMovement(k: Set<string>, now?: number) {
  const low = k.has("ControlLeft") || k.has("ControlRight");
  updateEye(p, low, 0.24);
  latency?.read(s.tick);
  if (input.jump) jumpUntil = s.tick + jumpBufferTicks - 1;
  if (jumpUntil >= 0) {
    if (s.tick > jumpUntil || (jumpDeadline !== Infinity && (now ?? performance.now()) > jumpDeadline)) {
      discardJump();
      latency?.jump(s.tick, true);
    } else takeOff();
  }
  const oldX = p.vx, oldZ = p.vz;
  move(p);
  latency?.motion(s.tick, p.yaw, p.vx - oldX, p.vz - oldZ);
  if (jumpUntil >= s.tick) takeOff();
}
function playerAttack() {
  if (p.nadeEquipped) {
    if (!p.switchTicks && (input.shot || input.zoom)) throwNade(p, !input.shot);
  } else if (p.knifeEquipped) {
    if (input.shot && !p.knifeCooldown) knifeAttack(p);
  } else if (
    (input.shot || (input.held && isRifle(p.gun))) &&
    !p.cool &&
    canShootNow(p) &&
    p.ammo[p.gun]
  )
    shoot(p);
  if (input.pickup) tryPickup(p);
  if (input.drop && !p.nadeEquipped) dropCurrentWeapon(p);
}
function botEnemyConfidence(
  a: Actor,
  personallyVisible: boolean,
  shared: EnemySighting | undefined,
  now: number,
) {
  if (personallyVisible) return 1;
  let confidence = 0;
  if (shared) {
    const ageSeconds = shared.visible ? 0 : Math.max(0, now * dt - shared.lostAt);
    const teammateVisualConfidence = Math.min(1, 0.55 + ((botDifficulty - 1) / 4) * 0.45);
    confidence = Math.max(
      confidence,
      teammateVisualConfidence * Math.exp(-ageSeconds / 3.8),
    );
  }
  if (Number.isFinite(a.heardTick) && a.heardTick >= 0) {
    const ageSeconds = Math.max(0, (now - a.heardTick) * dt);
    confidence = Math.max(
      confidence,
      0.66 * Math.exp(-ageSeconds / 12),
    );
  }
  return confidence;
}

function startBotJumpPeek(a: Actor, targetX: number, targetZ: number, confidence: number, now: number) {
  const ground = floorAt(a.x, a.z, a.y);
  if (a.jumpPeekState !== 0 || now < a.jumpPeekCooldown ||
      a.y > ground + 0.025 || a.vy > 0.05) return false;
  const dx = targetX - a.x,
    dz = targetZ - a.z,
    distance = Math.hypot(dx, dz);
  if (distance < 2.5 || distance > 28) return false;
  a.jumpPeekOriginX = a.x;
  a.jumpPeekOriginZ = a.z;
  a.jumpPeekDirX = dx / distance;
  a.jumpPeekDirZ = dz / distance;
  a.jumpPeekConfidence = confidence;
  a.jumpPeekState = 1;
  a.jumpPeekTurnTick = now + 44;
  a.jumpPeekUntil = now + 112;
  a.jumpPeekBlocked = 0;
  a.jumpPeekCooldown = now + 1024 + Math.round((1 - botProfile().awareness) * 512);

  a.y = ground;
  a.vy = jumpSpeed;
  a.apexCrouch = false;
  a.apexCrouchUsed = false;
  sound(a, 11);
  return true;
}

function updateBotJumpPeek(a: Actor, now: number, speed: number) {
  if (a.jumpPeekState === 0) return false;
  if (now >= a.jumpPeekUntil) {
    a.jumpPeekState = 0;
    a.jumpPeekBlocked = 0;
    a.apexCrouch = false;
    return false;
  }
  if (a.jumpPeekState === 1 && (a.vy <= 0 || now >= a.jumpPeekTurnTick))
    a.jumpPeekState = 2;
  let dx: number, dz: number;
  if (a.jumpPeekState === 1) {
    dx = a.jumpPeekDirX;
    dz = a.jumpPeekDirZ;
  } else {
    dx = a.jumpPeekOriginX - a.x;
    dz = a.jumpPeekOriginZ - a.z;
    const remaining = Math.hypot(dx, dz);
    if (remaining < 0.14 && a.y === floorAt(a.x, a.z, a.y) && a.vy === 0) {
      a.jumpPeekState = 0;
      a.jumpPeekBlocked = 0;
      return true;
    }
    if (remaining > 1e-6) { dx /= remaining; dz /= remaining; }
  }
  const beforeX = a.x, beforeZ = a.z;
  move(a, dx, dz, speed);
  if (Math.hypot(a.x - beforeX, a.z - beforeZ) < 0.001)
    a.jumpPeekBlocked++;
  else
    a.jumpPeekBlocked = 0;
  if (a.jumpPeekBlocked >= 4) {
    a.jumpPeekState = 0;
    a.jumpPeekBlocked = 0;
    a.apexCrouch = false;
    return false;
  }
  return true;
}

const elite = () => botDifficulty === 6;
type Known = { id: number; x: number; z: number };
const vitality = (a: Actor) => a.hp + a.armor;
function aimToward(a: Actor, x: number, z: number) {
  const rate = botProfile().aimRate * dt,
    pitch = Math.atan2(floorAt(x, z) + 1.5 - a.y - a.eye, Math.max(0.5, Math.hypot(x - a.x, z - a.z)));
  a.aimYaw = approachAngle(a.aimYaw, Math.atan2(x - a.x, -(z - a.z)), rate);
  a.aimPitch += clamp(pitch - a.aimPitch, -rate, rate);
  a.yaw = a.aimYaw;
  a.pitch = a.aimPitch;
}
function updateStance(a: Actor, known: Known, now: number) {
  if (now < a.stanceUntil && a.stanceTarget === known.id) return;
  const diff = vitality(a) - vitality(actors[known.id]),
    want = diff >= 51 ? 1 : diff <= -51 ? -1 : 0;
  a.stance = Math.random() < 0.85 ? want : 0;
  a.stanceTarget = known.id;
  a.stanceUntil = now + 128;
  a.stanceSpot = a.stance < 0 ? retreatSpot(a, known) : undefined;
}
function startDuo(a: Actor, target: Pt, now: number) {
  a.duoCooldown = now + 384;
  const mate = actors.find((b) => b !== a && !human(b) && b.id < s.count && b.team === a.team &&
    b.hp > 0 && !b.duo && b.stance >= 0 && now >= b.duoCooldown && s.carrier !== b.id &&
    Math.hypot(a.x - b.x, a.z - b.z) < 9);
  if (!mate) return false;
  const first = peekSpot(a, target),
    second = first && peekSpot(mate, target, first.peek);
  if (!first || !second) return false;
  a.duo = mate.duo = {
    ids: [a.id, mate.id],
    target: { x: target.x, z: target.z },
    hide: [first.hide, second.hide],
    peek: [first.peek, second.peek],
    go: false,
    deadline: now + 192,
    until: now + 512,
  };
  mate.duoCooldown = a.duoCooldown = now + 512;
  return true;
}
function updateDuo(a: Actor, now: number) {
  const duo = a.duo!,
    i = duo.ids.indexOf(a.id),
    mate = actors[duo.ids[1 - i]];
  if (now >= duo.until || mate.hp <= 0) {
    a.duo = undefined;
    return false;
  }
  const at = (b: Actor, spot: Pt) => Math.hypot(b.x - spot.x, b.z - spot.z) < 0.5;
  if (!duo.go && (now >= duo.deadline || (at(a, duo.hide[i]) && at(mate, duo.hide[1 - i])))) {
    duo.go = true;
    duo.until = now + 256;
  }
  const goal = duo.go ? duo.peek[i] : duo.hide[i];
  aimToward(a, duo.target.x, duo.target.z);
  if (at(a, goal)) move(a, 0, 0, 0);
  else if (!moveBotTo(a, goal.x, goal.z, movementTuning.runSpeed)) a.duo = undefined;
  return true;
}
function eliteMove(a: Actor, known: Known | undefined, now: number) {
  if (known) updateStance(a, known, now);
  else a.stance = 0;
  if (known && a.stance < 0 && a.stanceSpot) {
    a.duo = undefined;
    aimToward(a, known.x, known.z);
    if (Math.hypot(a.x - a.stanceSpot.x, a.z - a.stanceSpot.z) < 0.4) move(a, 0, 0, 0);
    else moveBotTo(a, a.stanceSpot.x, a.stanceSpot.z, movementTuning.runSpeed);
    return true;
  }
  if (s.bomb && (s.planted ? a.team === 2 : s.carrier === a.id || s.carrier < 0)) return false;
  if (a.duo) return updateDuo(a, now);
  if (!known) return false;
  const distance = Math.hypot(known.x - a.x, known.z - a.z);
  if (now >= a.duoCooldown && distance < 22 && startDuo(a, known, now))
    return updateDuo(a, now);
  if (a.stance > 0 && a.gun !== 1) {
    aimToward(a, known.x, known.z);
    return moveBotTo(a, known.x, known.z, movementTuning.runSpeed);
  }
  return false;
}
function updateAmbush(a: Actor, now: number) {
  if (s.bomb && (s.planted ? a.team !== 1 : a.team !== 2)) return false;
  if (!a.ambush || now >= a.ambushUntil) {
    let focus: Pt, from: Pt;
    if (s.bomb) {
      focus = s.planted ? { x: s.bx, z: s.bz } : mapInfo.sites[a.id % mapInfo.sites.length];
      from = s.planted ? mapInfo.ctSpawn : mapInfo.tSpawn;
    } else {
      a.goal = Math.floor(Math.random() * patrol.length);
      const [x, z] = patrol[a.goal], [fx, fz] = patrol[(a.goal + 3) % patrol.length];
      focus = { x, z };
      from = { x: fx, z: fz };
    }
    const spots = ambushSpots(focus, from).filter((c) => !actors.some((b) =>
      b !== a && b.team === a.team && b.hp > 0 && b.ambush && Math.hypot(b.ambush.x - c.x, b.ambush.z - c.z) < 3));
    a.ambush = spots[Math.floor(Math.random() * spots.length)];
    a.ambushUntil = now + Math.round((4 + Math.random() * 5) * 128);
    if (!a.ambush) return false;
    a.ambushLook = focus;
  }
  const spot = a.ambush;
  if (Math.hypot(a.x - spot.x, a.z - spot.z) < 0.55) {
    aimToward(a, a.ambushLook!.x, a.ambushLook!.z);
    a.crouchUntil = now + 2;
    move(a, 0, 0, 0);
  } else {
    const look = a.ambushLook!;
    const canSeeFocus = hasLineOfSight(a, look.x, floorAt(look.x, look.z) + 1.5, look.z);
    aimToward(a, canSeeFocus ? look.x : spot.x, canSeeFocus ? look.z : spot.z);
    if (!moveBotTo(a, spot.x, spot.z, 3.9)) a.ambush = undefined;
  }
  return true;
}
let rallyPlan: RallyPlan | undefined;
const atSpot = (a: Actor, spot: Pt) => Math.hypot(a.x - spot.x, a.z - spot.z) < 0.5;
function joinRally(a: Actor, noise: NoiseEvent, now: number) {
  if (a.rally && now < a.rally.plan.until) return;
  if (!rallyPlan || rallyPlan.serial !== noise.serial || rallyPlan.team !== a.team) {
    const deadline = noise.tick + (noise.id === 16 ? 256 : 192);
    rallyPlan = {
      serial: noise.serial,
      team: a.team,
      target: { x: noise.x, z: noise.z },
      ids: [],
      created: now,
      deadline,
      go: !elite(),
      until: deadline + 384,
    };
  }
  const plan = rallyPlan,
    taken = plan.ids.flatMap((id) => actors[id].rally?.peek ?? []),
    spot = objectiveSpot(a, plan.target, taken);
  if (!spot) return;
  plan.ids.push(a.id);
  a.rally = { plan, ...spot };
  a.duo = undefined;
}
function updateRally(a: Actor, now: number) {
  const rally = a.rally;
  if (!rally) return false;
  const { plan } = rally;
  if (now >= plan.until) {
    a.rally = undefined;
    return false;
  }
  if (!plan.go && now > plan.created && (now >= plan.deadline || plan.ids.every((id) => {
    const other = actors[id];
    return other.hp <= 0 || other.rally?.plan !== plan || atSpot(other, other.rally.hide);
  }))) plan.go = true;
  const goal = plan.go ? rally.peek : rally.hide;
  const targetY = floorAt(plan.target.x, plan.target.z) + 1.5;
  if (plan.go || hasLineOfSight(a, plan.target.x, targetY, plan.target.z))
    aimToward(a, plan.target.x, plan.target.z);
  else aimToward(a, goal.x, goal.z);
  if (atSpot(a, goal)) move(a, 0, 0, 0);
  else if (!moveBotTo(a, goal.x, goal.z, movementTuning.runSpeed)) a.rally = undefined;
  return true;
}
function updateQuickSwap(a: Actor) {
  if (!elite() || !s.bomb || !a.reload) return false;
  let best: DroppedWeapon | undefined,
    bestTicks: number = a.reload;
  for (const drop of droppedWeapons) {
    if (a.skippedDrops.has(drop.id) || !drop.ammo || weaponPrices[drop.gun] < weaponPrices[a.gun] ||
        (isPrimary(a.gun) && !isPrimary(drop.gun)) || Math.abs(a.y - drop.y) > 1) continue;
    const distance = Math.hypot(drop.x - a.x, drop.z - a.z),
      ticks = (Math.max(0, distance - 2) / movementTuning.runSpeed) * 128 + equipTicks[drop.gun] + 8;
    if (ticks < bestTicks && (distance <= 2.2 || next(a.x, a.z, drop.x, drop.z) !== -2)) {
      best = drop;
      bestTicks = ticks;
    }
  }
  if (!best) return false;
  const distance = Math.hypot(best.x - a.x, best.z - a.z);
  if (distance <= 2.2 && botTake(a, best)) return true;
  if (distance > 0.8 && moveBotTo(a, best.x, best.z, movementTuning.runSpeed)) return true;
  a.skippedDrops.add(best.id);
  return false;
}
function guessEnemy(a: Actor, now: number): Pt | undefined {
  if (now - a.seenTick < 192) return { x: a.seenX, z: a.seenZ };
  let best: Pt | undefined,
    nearest = Infinity;
  const sightings = enemySightings[a.team];
  for (let j = 0; sightings && j < s.count; j++) {
    const enemy = actors[j], seen = sightings[j];
    if (enemy.team === a.team || enemy.hp <= 0 || (!seen.visible && now * dt - seen.lostAt > 3)) continue;
    const distance = Math.hypot(seen.x - a.x, seen.z - a.z);
    if (distance < nearest) {
      nearest = distance;
      best = seen;
    }
  }
  return best ?? (now < a.heardUntil ? { x: a.heardX, z: a.heardZ } : undefined);
}
function emergence(a: Actor, enemy: Pt): Pt | undefined {
  let { x, z } = enemy;
  for (let i = 0; i < 120; i++) {
    if (Math.hypot(x - a.x, z - a.z) >= 1.5 && hasLineOfSight(a, x, floorAt(x, z) + 1.52, z))
      return { x, z };
    const hop = next(x, z, a.x, a.z);
    if (hop < 0) break;
    x = px(hop);
    z = pz(hop);
  }
  return undefined;
}
function predictAim(a: Actor, now: number): Pt | undefined {
  const clue = guessEnemy(a, now);
  if (clue) return emergence(a, clue);
  if (a.ambush) return undefined;
  if (s.bomb && s.planted)
    return emergence(a, a.team === 1 ? mapInfo.ctSpawn : { x: s.bx, z: s.bz });
  if (s.bomb && a.team === 2) return emergence(a, mapInfo.tSpawn);
  const heading = Math.hypot(a.vx, a.vz) > 0.3 ? Math.atan2(a.vx, -a.vz) : a.yaw;
  return preaimTarget(a, heading, () => false);
}
function steerAim(a: Actor, yaw: number, pitch: number) {
  const now = s.tick,
    enemy = actors[a.target];
  a.errorYaw *= 0.93;
  a.errorPitch *= 0.93;
  if (enemy && enemy.hp > 0 && canSee(a, enemy)) {
    a.seenX = enemy.x;
    a.seenZ = enemy.z;
    a.seenTick = now;
    a.preAimUntil = 0;
    return;
  }
  if (now >= a.preAimUntil) {
    a.preAim = predictAim(a, now);
    a.preAimUntil = now + 16;
  }
  let wantYaw = a.yaw,
    wantPitch = a.pitch;
  const point = a.preAim;
  if (point) {
    const height = floorAt(point.x, point.z) + (botDifficulty >= 4 ? 1.52 : 1.3);
    wantYaw = Math.atan2(point.x - a.x, -(point.z - a.z));
    wantPitch = Math.atan2(height - a.y - a.eye,
      Math.max(0.5, Math.hypot(point.x - a.x, point.z - a.z)));
  }
  const rate = botProfile().aimRate * dt;
  a.yaw = a.aimYaw = approachAngle(yaw, wantYaw, rate);
  a.pitch = a.aimPitch = pitch + clamp(wantPitch - pitch, -rate, rate);
}
function knifeRush(a: Actor) {
  if (!isEmpty(a, a.gun) || a.blind) return false;
  const enemy = actors.find((b) => b.id < s.count && b.team !== a.team && b.hp > 0 && canSee(a, b));
  if (!enemy) return false;
  const dx = enemy.x - a.x, dz = enemy.z - a.z,
    rate = botProfile().aimRate * dt;
  a.yaw = a.aimYaw = approachAngle(a.yaw, Math.atan2(dx, -dz), rate);
  if (Math.hypot(dx, dz) > knifeStats.range * 0.7) moveBotTo(a, enemy.x, enemy.z, movementTuning.runSpeed);
  else {
    move(a, 0, 0, 0);
    if (!a.knifeCooldown) knifeAttack(a);
  }
  return true;
}
const blindPlans = new Map<number, { until: number; next: number; x: number; z: number }>();
function blindFire(a: Actor) {
  if (botDifficulty < 5 || !a.hp || a.switchTicks || a.reload || a.knifeEquipped ||
      a.nadeEquipped || a.blind || !a.ammo[a.gun] || a.gun === 4) return;
  const enemies = actors.filter((b, i) => i < s.count && b.team !== a.team && b.hp > 0);
  if (enemies.some((b) => canSee(a, b))) return;
  let plan = blindPlans.get(a.id);
  const eyeY = a.y + a.eye,
    now = s.tick * dt;
  if (!plan || s.tick >= plan.next || plan.next - s.tick > 384) {
    const seen = enemies
      .map((b) => enemySightings[a.team][b.id])
      .find((v) => !v.visible && now - v.lostAt >= 0 && now - v.lostAt < 1.5);
    const guess = seen ? { x: seen.x, z: seen.z }
      : s.tick < a.heardUntil ? { x: a.heardX, z: a.heardZ } : undefined;
    if (!guess) return;
    const x = guess.x + (Math.random() - 0.5) * 1.2,
      z = guess.z + (Math.random() - 0.5) * 1.2,
      distance = Math.hypot(x - a.x, z - a.z),
      yaw = Math.atan2(x - a.x, -(z - a.z)),
      dy = 1.2 - eyeY,
      length = Math.hypot(distance, dy) || 1;
    const smoke = smokeBlocks(a.x, eyeY, a.z, x, 1.2, z),
      wall = trace(a.x, eyeY, a.z, x - a.x, dy, z - a.z) < 1;
    if ((!smoke && !wall) || distance > 28 || Math.abs(angleDelta(a.yaw, yaw)) > 1) return;
    if (wall && penetrate(a.x, eyeY, a.z, (x - a.x) / length, dy / length, (z - a.z) / length,
      penetrationPower[a.gun], length).scale < 0.2) return;
    const shoots = Math.random() < (botDifficulty === 6 ? 0.6 : 0.35);
    plan = { until: shoots ? s.tick + 64 : 0, next: s.tick + 384, x, z };
    blindPlans.set(a.id, plan);
  }
  if (s.tick >= plan.until || a.cool) return;
  a.yaw = Math.atan2(plan.x - a.x, -(plan.z - a.z)) + (Math.random() - 0.5) * 0.06;
  a.pitch = Math.atan2(1.2 - eyeY, Math.hypot(plan.x - a.x, plan.z - a.z));
  shoot(a);
}
// Check the whole body, not just the eye ray: a narrow bullet hole or a
// remaining sill can still block a bot. Only cut obstacles within knife reach.
function followRecoveryRoute(a: Actor, goal: Pt) {
  const hop = recoveryStep(a.x, a.z, goal.x, goal.z);
  const x = hop < 0 ? goal.x : px(hop), z = hop < 0 ? goal.z : pz(hop);
  const dx = x - a.x, dz = z - a.z, distance = Math.hypot(dx, dz);
  if (!distance) return;
  const ux = dx / distance, uz = dz / distance;
  const step = Math.min(distance, 0.12);
  if (canMoveTo(a.x + ux * step, a.z + uz * step, a.y)) {
    aimToward(a, x, z);
    move(a, dx, dz, movementTuning.runSpeed);
    return;
  }
  // Prefer realigning with the lane to cutting the inside of a corner.
  if (canMoveTo(x, z, a.y)) {
    const sideX = Math.abs(dx) < Math.abs(dz) ? dx : 0;
    const sideZ = sideX ? 0 : dz;
    if (Math.hypot(sideX, sideZ) > 0.08 &&
        canMoveTo(a.x + Math.sign(sideX) * step, a.z + Math.sign(sideZ) * step, a.y)) {
      move(a, sideX, sideZ, movementTuning.runSpeed);
      return;
    }
  }
  move(a, 0, 0, 0);
  a.yaw = a.aimYaw = Math.atan2(dx, -dz);
  a.pitch = a.aimPitch = -0.4;
  if (a.knifeCooldown) return;
  if (a.reload) cancelReload(a);
  a.knifeEquipped = true;
  a.nadeEquipped = false;
  a.knifeCooldown = knifeStats.cooldownTicks;
  a.knifeSwing = knifeStats.swingTicks;
  const reach = Math.min(distance + 0.35, actorRadius + 0.55, knifeStats.range);
  cutWall(a, a.x + ux * reach, a.y + 0.9, a.z + uz * reach);
}

function pursueObjective(a: Actor) {
  if (!s.bomb || a.team !== (s.planted ? 2 : 1)) return false;
  if (shouldSave(a)) {
    // Leave the bomb for teammates who are still trying to plant.
    if (s.carrier === a.id) {
      s.carrier = -1;
      s.bx = a.x;
      s.bz = a.z;
    }
    const home = a.team === 1 ? mapInfo.tSpawn : mapInfo.ctSpawn;
    moveBotTo(a, home.x, home.z, movementTuning.runSpeed);
    return true;
  }
  if (!s.planted && s.carrier >= 0 && s.carrier !== a.id) return false;
  if (defusing(a)) {
    move(a, 0, 0, 0);
    return true;
  }
  const carrying = !s.planted && s.carrier === a.id;
  const site = mapInfo.sites[s.site];
  let goal = carrying ? site : { x: s.bx, z: s.bz };
  const travel = pathLength(a, goal) +
    (!s.planted && !carrying ? pathLength(goal, site) : 0);
  const actionTicks = s.planted ? defuseTicks : plantTicks;
  const urgent = (s.time - actionTicks) * dt <= objectiveBuffer + travel / objectiveSpeed;
  if (!urgent && seesThreat(a)) return false;
  if (urgent && carrying) {
    for (const other of mapInfo.sites) {
      if (pathLength(a, other) < pathLength(a, goal)) goal = other;
    }
  }

  a.crateUntil = a.jumpPeekState = 0;
  a.crateCooldown = s.tick + 1;
  const drop = a.defuseDrop;
  if (s.planted && drop) {
    const taken = botTake(a, drop);
    if (!taken && Math.hypot(drop.x - a.x, drop.z - a.z) > 0.8 &&
        moveBotTo(a, drop.x, drop.z, movementTuning.runSpeed)) return true;
    a.detourFinished = true;
    a.defuseDrop = undefined;
    if (taken) return true;
  }
  if (!s.planted && a.y < 0.22 && (!carrying || a.recoveredBomb || next(a.x, a.z, goal.x, goal.z) === -2)) {
    followRecoveryRoute(a, goal);
    return true;
  }
  if (carrying && !urgent) return updateTAttack(a, s.tick, undefined, undefined);
  const hop = next(a.x, a.z, goal.x, goal.z);
  aimToward(a, hop >= 0 ? px(hop) : goal.x, hop >= 0 ? pz(hop) : goal.z);
  moveBotTo(a, goal.x, goal.z, movementTuning.runSpeed);
  return true;
}
export function updateBot(a: Actor) {
  if (a.knifeEquipped && !a.knifeSwing) a.knifeEquipped = false;
  if (pursueObjective(a)) return;
  if (knifeRush(a)) return;
  if (a.blind) {
    move(a, 0, 0, 0);
    return;
  }
  const yaw = a.yaw,
    pitch = a.pitch;
  a.aimYaw = yaw;
  a.aimPitch = pitch;
  thinkBot(a);
  steerAim(a, yaw, pitch);
  const rate = botProfile().aimRate * dt;
  a.yaw = a.aimYaw = approachAngle(yaw, a.yaw, rate);
  a.pitch = a.aimPitch = pitch + clamp(a.pitch - pitch, -rate, rate);
}
function thinkBot(a: Actor) {
  const profile = botProfile(),
    now = s.tick;
  let crouching = now < a.crouchUntil;
  updateEye(a, crouching, 0.22);
  let nearest = Infinity,
    enemy = -1;
  if ((now + a.id) % profile.scanTicks === 0) {
    for (let j = 0; j < s.count; j++) {
      const b = actors[j];
      if (b.team === a.team || b.hp <= 0 || b.safe) continue;
      const x = b.x - a.x,
        z = b.z - a.z,
        d = x * x + z * z;
      if (d < nearest && canSee(a, b)) {
        enemy = j;
        nearest = d;
      }
    }
    if (enemy !== a.target) {
      a.strafeUntil = 0;
      a.target = enemy;
      a.aimTarget = enemy;
      a.aimHead = enemy >= 0 && Math.random() < profile.headChance;
      a.reaction = Math.round(
        profile.reactionSeconds * 128 * (0.82 + Math.random() * 0.36),
      );
      if (enemy >= 0) {
        a.errorYaw = (Math.random() * 2 - 1) * profile.initialError;
        a.errorPitch = (Math.random() * 2 - 1) * profile.initialError * 0.42;
      }
    }
  }
  const b = actors[a.target],
    personallyVisible = !!b && b.hp > 0 && canSee(a, b);
  if (personallyVisible) {
    a.jumpPeekState = a.botJumpUntil = 0;
    a.duo = a.rally = undefined;
  } else {
    a.strafeUntil = 0;
    if (dodgeNade(a)) return;
    botThrow(a);
    if (updateQuickSwap(a)) return;
  }
  if (a.lastNoiseSerial < noiseSerial) {
    for (const noise of botNoiseEvents) {
      if (
        noise.serial <= a.lastNoiseSerial ||
        noise.actor === a.id ||
        noise.team === a.team
      )
        continue;
      const dx = noise.x - a.x,
        dz = noise.z - a.z,
        distance = Math.hypot(dx, dz),
        radius = noise.id === m4Sound ? m4HearingRange
          : noise.id < 4 || noise.id >= 16 ? 100 : 24 * Math.max(1, profile.hearing);
      if (distance > radius) continue;
      a.heardTarget = noise.actor;
      a.heardError = profile.noiseError * (0.72 + Math.random() * 0.56);
      a.heardX = noise.x + (Math.random() * 2 - 1) * a.heardError;
      a.heardZ = noise.z + (Math.random() * 2 - 1) * a.heardError;
      a.heardTick = noise.tick;
      a.heardUntil = now + Math.round((1.2 + profile.awareness * 2.4) * 128);
      if (s.bomb && (noise.id === 16 || noise.id === 17)) joinRally(a, noise, now);
    }
    a.lastNoiseSerial = noiseSerial;
  }
  let shared: EnemySighting | undefined,
    sharedId = -1;
  const teamSightings = enemySightings[a.team];
  if (!personallyVisible && teamSightings) {
    let best = Infinity;
    for (let j = 0; j < s.count; j++) {
      if (actors[j].team === a.team) continue;
      const sighting = teamSightings[j];
      if (!sighting.visible && now * dt - sighting.lostAt > 2.5) continue;
      const distance = (sighting.x - a.x) ** 2 + (sighting.z - a.z) ** 2;
      if (distance < best) {
        best = distance;
        shared = sighting;
        sharedId = j;
      }
    }
  }

  // AWPスコープ判定：交戦圏・索敵・プリエイム中からスコープを覗き始める
  const wantsSniperScope =
    a.gun === 1 &&
    !a.switchTicks &&
    !a.reload &&
    !a.knifeEquipped &&
    !a.nadeEquipped &&
    !a.blind &&
    (personallyVisible || shared !== undefined || now < a.heardUntil ||
      (s.bomb && (s.planted || a.team === 2)));

  if (wantsSniperScope) {
    if (a.sniperScopeTarget < 0) {
      a.sniperScopeTarget = personallyVisible && b ? b.id : 100;
      const scopeDelay = Math.max(24, Math.round(52 - botDifficulty * 4));
      a.sniperScopeUntil = now + scopeDelay;
    } else if (personallyVisible && b && a.sniperScopeTarget !== b.id && a.sniperScopeTarget < 10) {
      a.sniperScopeTarget = b.id;
    }
  } else {
    a.sniperScopeTarget = -1;
    a.sniperScopeUntil = 0;
  }

  const sniperScoped = isBotScoped(a, now);

  const enemyConfidence = botEnemyConfidence(a, personallyVisible, shared, now);
  const retrieving = s.bomb && !s.planted && a.team === 1 && s.carrier < 0;
  if (a.jumpPeekState === 0 && now >= a.jumpPeekDecisionTick &&
      now >= a.jumpPeekCooldown && !personallyVisible && !a.safe && !retrieving &&
      !(s.bomb && s.planted && a.team === 2)) {
    a.jumpPeekDecisionTick = now + 32;
    const hasLocationClue = shared !== undefined ||
      (Number.isFinite(a.heardTick) && a.heardTick >= 0);
    if (hasLocationClue && enemyConfidence >= 0.22 && enemyConfidence <= 1) {
      const clueX = shared?.x ?? a.heardX;
      const clueZ = shared?.z ?? a.heardZ;
      const confidenceFit = 0.45 + 0.55 *
        (1 - Math.min(1, Math.abs(enemyConfidence - 0.55) / 0.55));
      const chance = 0.055 * profile.awareness * confidenceFit;
      if (Math.random() < chance)
        startBotJumpPeek(a, clueX, clueZ, enemyConfidence, now);
    } else if (!hasLocationClue && Math.random() < 0.0015 * profile.awareness) {
      const directionX = Math.sin(a.yaw),
        directionZ = -Math.cos(a.yaw);
      startBotJumpPeek(
        a,
        a.x + directionX * 8,
        a.z + directionZ * 8,
        0,
        now,
      );
    }
  }
  const knownId = personallyVisible ? b!.id : shared ? sharedId : now < a.heardUntil ? a.heardTarget : -1,
    known: Known | undefined = knownId < 0 || actors[knownId].hp <= 0 ? undefined : {
      id: knownId,
      x: personallyVisible ? b!.x : shared?.x ?? a.heardX,
      z: personallyVisible ? b!.z : shared?.z ?? a.heardZ,
    };
  const investigateX = personallyVisible ? b!.x : shared?.x ??
    (now < a.heardUntil ? a.heardX : undefined),
    investigateZ = personallyVisible ? b!.z : shared?.z ??
      (now < a.heardUntil ? a.heardZ : undefined),
    bombObjective = s.bomb && !s.planted,
    investigating = investigateX !== undefined && investigateZ !== undefined &&
      !(bombObjective && !personallyVisible && !shared) &&
      !(retrieving && !personallyVisible) &&
      !(s.bomb && a.team === 1 && !personallyVisible);
  if (investigating) {
    const part = personallyVisible && b
        ? visiblePoint(a, b, [0, b.eye - (a.aimHead ? 0.08 : 0.32)])
        : undefined,
      dx = investigateX! - a.x,
      dz = investigateZ! - a.z,
      distance = Math.hypot(dx, dz),
      lead = personallyVisible ? (0.025 + profile.prediction * 0.17) : 0,
      aimX = personallyVisible ? (part?.x ?? b!.x) + b!.vx * lead : investigateX!,
      aimZ = personallyVisible ? (part?.z ?? b!.z) + b!.vz * lead : investigateZ!,
      aimDx = aimX - a.x,
      aimDz = aimZ - a.z,
      targetHeight = personallyVisible && b
        ? part?.y ?? b.y + b.eye - (a.aimHead ? 0.08 : 0.32)
        : a.y + 1.28,
      movingError = personallyVisible && b
        ? Math.hypot(b.vx, b.vz) * (1 - profile.tracking) * 0.014
        : a.heardError * 0.008,
      crouchError = personallyVisible && b && b.eye < 1.3
        ? (1 - profile.awareness) * 0.075
        : 0,
      trueYaw = Math.atan2(aimDx, -aimDz),
      desiredYaw = trueYaw + a.errorYaw,
      desiredPitch = Math.atan2(
        targetHeight - a.y - a.eye,
        Math.hypot(aimDx, aimDz),
      ) + movingError * (Math.random() * 2 - 1) + crouchError + a.errorPitch;
    a.aimYaw = approachAngle(
      a.aimYaw,
      desiredYaw,
      profile.aimRate * dt,
    );
    a.aimPitch += clamp(
      desiredPitch - a.aimPitch,
      -profile.aimRate * dt * 0.72,
      profile.aimRate * dt * 0.72,
    );
    a.yaw = a.aimYaw;
    a.pitch = a.aimPitch;
    if (a.reaction > 0) a.reaction--;

    const recentShot = !personallyVisible && botNoiseEvents.some((noise) =>
      noise.team !== a.team && isGunshot(noise.id) && now - noise.tick <= 20 &&
      Math.hypot(noise.x - a.x, noise.z - a.z) <
        (noise.id === m4Sound ? m4HearingRange : 100),
    );
    const crouchOpportunity = personallyVisible || recentShot ||
        (shared !== undefined && distance < 15) ||
        (now < a.heardUntil && distance < 12),
      wantsCrouch = crouchOpportunity && now >= a.crouchCooldown &&
        (now + a.id * 7) % 24 === 0 &&
        Math.random() < 0.18 + profile.crouch * 0.25;
    if (wantsCrouch) {
      a.crouchUntil = now + 42 + Math.round(profile.crouch * 20);
      a.crouchCooldown = a.crouchUntil + 220 + Math.round((1 - profile.crouch) * 80);
    }
    crouching = now < a.crouchUntil;
    const combatMoveSpeed = crouching
      ? movementTuning.crouchSpeed
      : movementTuning.walkSpeed;

    if (personallyVisible) {
      if (now < a.strafeUntil) {
        // Use the actual sight line, independent of aim lag and target prediction.
        move(a, -dz * a.strafeSide, dx * a.strafeSide, combatMoveSpeed);
        return;
      }

      // Stop before measuring spread. Only a shot can start the next step.
      move(a, 0, 0, 0);
      const aimReady = Math.abs(angleDelta(a.yaw, trueYaw)) <= profile.aimTolerance &&
        Math.abs(a.pitch - (desiredPitch - a.errorPitch)) <= profile.aimTolerance;
      const sniperStable = a.gun !== 1 || (sniperScoped &&
        a.y <= floorAt(a.x, a.z, a.y) + 0.02 && Math.abs(a.vy) <= 0.08);
      const settled = !a.strafeUntil || now >= a.strafeUntil + 10;
      if (settled && aimReady && sniperStable &&
          !a.reaction && !a.cool && !a.switchTicks &&
          canShootNow(a) && a.ammo[a.gun] && spread(a) <= maxSpreadForBotShot(a)) {
        shoot(a);
        a.strafeSide *= -1;
        const stepTicks = 18 + Math.round(profile.step * 18);
        a.strafeUntil = now + 1 + stepTicks;
      }
      return;
    }

    const nearEnemy = (shared !== undefined && distance < 15) ||
      (now < a.heardUntil && distance < 12);
    if (nearEnemy && profile.walk > 0 && now >= a.walkDecisionTick) {
      a.walkDecisionTick = now + 20;
      if (Math.random() < profile.walk * (recentShot ? 0.68 : 0.42))
        a.walkUntil = now + 32 + Math.round(profile.walk * 40);
      else a.walkUntil = now;
    }
    if (!sniperScoped && updateRally(a, now)) return;
    if (elite() && (!sniperScoped || a.stance < 0) && eliteMove(a, known, now)) return;
    if (sniperScoped) move(a, 0, 0, 0);
    else if (updateBotJumpPeek(a, now, 3.25)) return;
    else if (s.planted && a.team !== 1) moveBotTo(a, s.bx, s.bz, combatMoveSpeed);
    else moveBotTo(a, investigateX!, investigateZ!,
      now < a.walkUntil ? movementTuning.walkSpeed : combatMoveSpeed);
    return;
  }
  const clueX = shared?.x ?? (now < a.heardUntil ? a.heardX : undefined);
  const clueZ = shared?.z ?? (now < a.heardUntil ? a.heardZ : undefined);
  const hasClue = clueX !== undefined && clueZ !== undefined;
  if (updateRally(a, now)) return;
  if (updateChallenge(a)) return;
  if (!retrieving && elite() && eliteMove(a, known, now)) return;
  if (!retrieving && elite() && !hasClue && updateAmbush(a, now)) return;
  if (updateCtHold(a, now, hasClue, clueX, clueZ)) return;
  if (a.aimTarget !== -1) {
    a.aimTarget = -1;
    a.target = -1;
  }
  if (updateBotJumpPeek(a, now, 3.25)) return;
  if (s.bomb && !retrieving && !(s.planted && a.team === 2) &&
      s.carrier !== a.id && updateBotPickup(a)) return;
  if (updateTAttack(a, now, clueX, clueZ)) return;

  let [x, z] = patrol[a.goal];
  if (s.bomb) {
    if (s.planted || retrieving) {
      x = s.bx;
      z = s.bz;
    } else {
      const site = mapInfo.sites[a.id % mapInfo.sites.length];
      x = site.x;
      z = site.z + (a.id % 3) - 1;
    }
  } else if (Math.abs(x - a.x) + Math.abs(z - a.z) < 1) {
    a.goal = Math.floor(Math.random() * patrol.length);
    a.path = -1;
    [x, z] = patrol[a.goal];
  }

  const distToGoal = Math.hypot(x - a.x, z - a.z);
  if (!b) {
    // 目標地点に極端に近づいたときの反転・ぐるぐる回転を防ぐ
    if ((!retrieving && !(s.bomb && s.planted && a.team === 2)) || distToGoal > 0.65) {
      const hop = next(a.x, a.z, x, z);
      const lookX = hop >= 0 ? px(hop) : x;
      const lookZ = hop >= 0 ? pz(hop) : z;
      if (Math.hypot(lookX - a.x, lookZ - a.z) > 0.25) {
        a.yaw = approachAngle(a.yaw, Math.atan2(lookX - a.x, -(lookZ - a.z)), 10 * dt);
      }
    }
  }

  const heardNearby = now < a.heardUntil &&
    Math.hypot(a.heardX - a.x, a.heardZ - a.z) < 12,
    patrolSpeed = crouching
      ? movementTuning.crouchSpeed
      : !retrieving && !(s.bomb && a.team === 1) && (heardNearby || shared !== undefined)
        ? movementTuning.walkSpeed
        : s.bomb && s.planted && a.team === 2
          ? movementTuning.runSpeed
          : 3.5;

  if ((retrieving || (s.bomb && s.planted && a.team === 2)) && distToGoal < 1.35) {
    // スパイク回収・解除圏内に入ったら、余計な回り込みを止めてまっすぐ近づく
    const dx = s.bx - a.x,
      dz = s.bz - a.z;
    if (Math.hypot(dx, dz) > 0.2) {
      move(a, dx, dz, patrolSpeed);
    } else {
      move(a, 0, 0, 0);
    }
    return;
  }

  if (!moveBotTo(a, x, z, patrolSpeed) &&
      !(s.bomb && s.planted && a.team !== 1)) {
    let alternative = -1,
      nearest = Infinity;
    for (let i = 0; i < patrol.length; i++) {
      const [goalX, goalZ] = patrol[i];
      if (next(a.x, a.z, goalX, goalZ) === -2) continue;
      const distance = Math.hypot(goalX - a.x, goalZ - a.z);
      if (distance < nearest) {
        nearest = distance;
        alternative = i;
      }
    }
    if (alternative >= 0) {
      a.goal = alternative;
      const [goalX, goalZ] = patrol[alternative];
      moveBotTo(a, goalX, goalZ, patrolSpeed);
    }
  }
}
type TRound = {
  go: boolean;
  lurked: Set<number>;
  cleared: Map<string, number>;
  posts?: Pt[];
  look: Map<number, { index: number; x: number; z: number; until: number }>;
};
function newTRound(): TRound {
  return { go: false, lurked: new Set(), cleared: new Map(), look: new Map() };
}
let tRound = newTRound();
function updateChallenge(a: Actor) {
  const c = s.challenge;
  if (!c || c.id !== a.id || c.round !== s.round || !s.bomb) return false;
  if (s.planted || (s.carrier < 0 && a.team === 1) || (c.until && s.tick > c.until))
    return false;
  if (!c.until && Math.hypot(a.x - c.x, a.z - c.z) < 2) c.until = s.tick + 10 * 128;
  const hop = next(a.x, a.z, c.x, c.z);
  if (hop >= 0) a.yaw = Math.atan2(px(hop) - a.x, -(pz(hop) - a.z));
  if (c.until) move(a, 0, 0, 0);
  else moveBotTo(a, c.x, c.z, 3.5);
  return true;
}
function updateTAttack(a: Actor, now: number, clueX?: number, clueZ?: number) {
  if (!s.bomb || a.team !== 1 || (!s.planted && s.carrier < 0)) return false;
  const squad = actors.filter(
    (b, i) => !human(b) && i < s.count && b.team === 1 && b.hp > 0,
  );
  const plan = attackPlan(s.site),
    mates = squad.filter((b) => b.id !== s.carrier),
    order = a.id === s.carrier ? 0 : mates.indexOf(a) + 1,
    lurker = !s.planted && order === 3;
  let goal: Pt;
  if (s.planted) {
    tRound.posts ??= postPlantSpots({ x: s.bx, z: s.bz });
    goal = tRound.posts[order % Math.max(1, tRound.posts.length)] ?? { x: s.bx, z: s.bz };
  } else if (lurker && !tRound.lurked.has(a.id)) {
    goal = mapInfo.ctSpawn;
    if (Math.hypot(a.x - goal.x, a.z - goal.z) < 4) tRound.lurked.add(a.id);
  } else if (!tRound.go) {
    goal = plan.entries[order % Math.max(1, plan.entries.length)] ?? plan.site;
    const ready = squad.every((b) => {
      const n = b.id === s.carrier ? 0 : mates.indexOf(b) + 1,
        spot = plan.entries[n % Math.max(1, plan.entries.length)];
      return n === 3 || !spot || Math.hypot(b.x - spot.x, b.z - spot.z) < 1.5;
    });
    if (ready || s.time < (105 - 20) * 128) tRound.go = true;
  } else {
    goal = a.id === s.carrier
      ? plan.site
      : plan.posts[order % Math.max(1, plan.posts.length)] ?? plan.site;
  }

  const arrived = Math.hypot(goal.x - a.x, goal.z - a.z) < 0.55;
  const hop = arrived ? -1 : next(a.x, a.z, goal.x, goal.z),
    ahead = arrived ? plan.site : hop >= 0 ? { x: px(hop), z: pz(hop) } : goal,
    heading = Math.atan2(ahead.x - a.x, -(ahead.z - a.z));

  let look = tRound.look.get(a.id);
  const lookVisible = look
    ? hasLineOfSight(a, look.x, floorAt(look.x, look.z) + 1.5, look.z)
    : false;
  if (!look || !lookVisible || now >= look.until) {
    const found = preaimTarget(a, heading,
      (i) => (tRound.cleared.get(a.id + ":" + i) ?? 0) > now);
    look = found && { ...found, until: now + 32 };
    if (look) tRound.look.set(a.id, look);
    else tRound.look.delete(a.id);
  }
  if (look && Math.abs(angleDelta(a.yaw, Math.atan2(look.x - a.x, -(look.z - a.z)))) < 0.12 &&
      now % 128 === 0 && !arrived)
    tRound.cleared.set(a.id + ":" + look.index, now + 640);

  const clueVisible = clueX !== undefined && clueZ !== undefined &&
    Math.hypot(clueX - a.x, clueZ - a.z) < 18 &&
    hasLineOfSight(a, clueX, floorAt(clueX, clueZ) + 1.48, clueZ);
  const aimX = clueVisible ? clueX! : look?.x ?? goal.x,
    aimZ = clueVisible ? clueZ! : look?.z ?? goal.z,
    rate = profileAimRateForHold() * dt;
  a.aimYaw = approachAngle(a.aimYaw, Math.atan2(aimX - a.x, -(aimZ - a.z)), rate);
  const height = floorAt(aimX, aimZ) + 1.5 - (a.y + a.eye),
    pitch = Math.atan2(height, Math.max(0.5, Math.hypot(aimX - a.x, aimZ - a.z)));
  a.aimPitch += clamp(pitch - a.aimPitch, -rate * 0.75, rate * 0.75);
  a.yaw = a.aimYaw;
  a.pitch = a.aimPitch;

  if (arrived) move(a, 0, 0, 0);
  else if (!moveBotTo(a, goal.x, goal.z, 3.5)) moveBotTo(a, plan.site.x, plan.site.z, 3.5);
  return true;
}

function pickCtAngle(a: Actor, now: number): CtAngle | undefined {
  const angles = getCtAngles();
  if (!angles.length) return undefined;

  const focusX = s.bomb && s.planted ? s.bx : a.x;
  const focusZ = s.bomb && s.planted ? s.bz : a.z;

  let best: CtAngle | undefined;
  let bestValue = -Infinity;

  for (let i = 0; i < angles.length; i++) {
    if (i === a.ctAngleIdx) continue;
    const cand = angles[i];
    if (next(a.x, a.z, cand.x, cand.z) === -2) continue;

    let crowded = false;
    for (let j = 1; j < s.count; j++) {
      const other = actors[j];
      if (other === a || other.hp <= 0 || other.team !== a.team) continue;
      if (Math.hypot(other.x - cand.x, other.z - cand.z) < 3.0) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;

    const travelDist = Math.hypot(cand.x - a.x, cand.z - a.z);
    const siteRelevance = s.bomb && s.planted
      ? Math.max(0, 14 - Math.hypot(cand.lookX - focusX, cand.lookZ - focusZ)) * 0.25
      : Math.max(0, 18 - travelDist) * 0.08;

    const weight = 0.5 + (botDifficulty / 5) * 0.8;
    const value =
      cand.score * weight +
      siteRelevance -
      travelDist * 0.06 +
      Math.random() * 0.85;

    if (value > bestValue) {
      bestValue = value;
      a.ctAngleIdx = i;
      best = cand;
    }
  }

  if (!best) {
    a.ctAngleIdx = Math.floor(Math.random() * angles.length);
    best = angles[a.ctAngleIdx];
  }
  a.ctHoldUntil = now + Math.round((2.5 + Math.random() * 2.5) * 128);
  return best;
}

function updateCtHold(a: Actor, now: number, hasClue: boolean, clueX?: number, clueZ?: number) {
  if (a.team !== 2) return false;
  if (s.bomb && s.planted) return false;

  const angles = getCtAngles();
  let current = a.ctAngleIdx >= 0 ? angles[a.ctAngleIdx] : undefined;

  if (!current || now >= a.ctHoldUntil) {
    current = pickCtAngle(a, now);
  }
  if (!current) return false;

  const distToSpot = Math.hypot(current.x - a.x, current.z - a.z);
  const arrived = distToSpot < 0.55;

  let lookTargetX = current.lookX;
  let lookTargetY = current.lookY;
  let lookTargetZ = current.lookZ;
  const clueVisible = hasClue && clueX !== undefined && clueZ !== undefined &&
    hasLineOfSight(a, clueX, floorAt(clueX, clueZ) + 1.48, clueZ);
  if (clueVisible) {
    lookTargetX = clueX!;
    lookTargetY = floorAt(clueX!, clueZ!) + 1.48;
    lookTargetZ = clueZ!;
  } else if (!hasLineOfSight(a, current.lookX, current.lookY, current.lookZ)) {
    if (!arrived) {
      lookTargetX = current.x;
      lookTargetY = floorAt(current.x, current.z) + 1.5;
      lookTargetZ = current.z;
    } else {
      lookTargetX = a.x + Math.sin(a.yaw) * 6;
      lookTargetY = a.y + a.eye;
      lookTargetZ = a.z - Math.cos(a.yaw) * 6;
    }
  }
  const desiredYaw = Math.atan2(lookTargetX - a.x, -(lookTargetZ - a.z));
  const horiz = Math.max(0.05, Math.hypot(lookTargetX - a.x, lookTargetZ - a.z));
  const desiredPitch = Math.atan2(lookTargetY - (a.y + a.eye), horiz);

  const preAimRate = profileAimRateForHold();
  a.aimYaw = approachAngle(a.aimYaw, desiredYaw, preAimRate * dt);
  a.aimPitch += clamp(
    desiredPitch - a.aimPitch,
    -preAimRate * dt * 0.75,
    preAimRate * dt * 0.75,
  );
  a.yaw = a.aimYaw;
  a.pitch = a.aimPitch;

  if (arrived) {
    move(a, 0, 0, 0);
    return true;
  }

  const walkWhenClose = distToSpot < 3.5 && botProfile().walk > 0.3;
  const speed = walkWhenClose ? movementTuning.walkSpeed : 3.5;
  if (!moveBotTo(a, current.x, current.z, speed)) {
    a.ctHoldUntil = 0;
  }
  return true;
}

function profileAimRateForHold() {
  const base = botProfile().aimRate;
  return base * (0.65 + (botDifficulty / 5) * 0.55);
}
function angleDelta(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
function approachAngle(from: number, to: number, amount: number) {
  return from + clamp(angleDelta(from, to), -amount, amount);
}
function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
const roundEndTicks = 410;
export const c4ExpansionTicks = 208;
export const c4MaxRadius = 18;

// The round result and countdown are already replicated in each snapshot.
export function c4Age() {
  return s.bomb && s.planted && s.winner === 1 && s.time <= 0
    ? roundEndTicks - s.end : -1;
}
export function c4Radius(age: number) {
  return c4MaxRadius * clamp(age / c4ExpansionTicks, 0, 1);
}
export function escapingC4() {
  const age = c4Age();
  return age >= 0 && age < c4ExpansionTicks;
}

function hitByC4(age: number) {
  const radius = c4Radius(age), y = floorAt(s.bx, s.bz) + 0.2;
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (!a.hp) continue;
    // Distance from the expanding sphere's center to the player's cylinder.
    const horizontal = Math.max(0, Math.hypot(a.x - s.bx, a.z - s.bz) - actorRadius);
    const vertical = y - clamp(y, a.y, a.y + bodyHeight(a));
    if (horizontal ** 2 + vertical ** 2 > radius ** 2) continue;
    a.safe = 0;
    damageTarget(a, a, a.hp + a.armor, false, "C4", undefined, false, true);
  }
}

// Keep movement available until the wave passes, without reopening combat.
function escapeC4(now?: number) {
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (!a.hp) continue;
    if (a.tag) a.tag--;
    if (human(a)) {
      if (network.active) selectSeat(i);
      look();
      if (!network.active) localMovement(input.keys, now);
      else if (network.moveThisStep) onlineMovement();
      input.jump = input.shot = input.zoom = input.reload = input.pickup = input.drop = false;
      input.slot = 0;
    } else {
      move(a, a.x - s.bx, a.z - s.bz, movementTuning.runSpeed);
    }
  }
  if (network.active) selectSeat(0);
  resolveActorCollisions();
}

function win(team: number) {
  if (!s.bomb || s.winner || s.matchWinner) return;
  s.winner = team;
  actors.forEach(cancelFinisher);
  s.end = roundEndTicks;
  if (team === 1) {
    s.t++;
    if (s.t >= winRounds) s.matchWinner = 1;
  } else {
    s.ct++;
    if (s.ct >= winRounds) s.matchWinner = 2;
  }
  s.buyTicks = 0;
}
// Estimate travel below full run speed to allow for turns and collisions.
const objectiveSpeed = 3.5;
const objectiveBuffer = 2;
const defuseTicks = 5 * 128;
const plantTicks = 3 * 128;

function shouldSave(a: Actor) {
  // Only abandon an attack or retake when the gear can carry over.
  if (!s.bomb || human(a) || a.use || a.team !== (s.planted ? 2 : 1) ||
      s.round + 1 === swapRound || roundIncome(s.round + 1) >= 4000 ||
      (a.team === 1 ? s.ct : s.t) >= winRounds - 1) return false;
  const gear = (weaponPrices[a.primaryGun] ?? 0) + (weaponPrices[a.sideGun] ?? 0) +
    (a.armor > 0 ? a.armorCost : 0) + (nadePrices[a.nade] ?? 0);
  if (gear < 4000) return false;
  let deficit = 0;
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (b.hp > 0) deficit += b.team === a.team ? -1 : 1;
  }
  return deficit >= 3;
}

function seesThreat(a: Actor) {
  return actors.some((b, i) => i < s.count && b.team !== a.team && b.hp > 0 &&
    !b.safe && canSee(a, b));
}

function planDefusePickup(a: Actor) {
  if (a.use || a.detourFinished) return;
  if (shouldSave(a)) {
    a.defuseDrop = undefined;
    return;
  }
  const target = a.defuseDrop;
  if (!target && !droppedWeapons.length) return;
  const budget = (s.time - defuseTicks) * dt - objectiveBuffer;
  let best: DroppedWeapon | undefined, bestValue = 0, shortest = Infinity;
  if (budget > 0 && !seesThreat(a)) {
    for (const drop of droppedWeapons) {
      if ((target && drop !== target) || !botCanPickUp(a, drop) ||
          (!target && actors.some((b) => b.hp && b.defuseDrop === drop)) ||
          Math.hypot(drop.x - a.x, drop.z - a.z) > 16) continue;
      const slot = isPrimary(drop.gun) ? a.primaryGun : a.sideGun;
      const value = weaponPrices[drop.gun] - (weaponPrices[slot] ?? 0);
      if (value <= 0 || value < bestValue) continue;
      const distance = pathLength(a, drop) + pathLength(drop, { x: s.bx, z: s.bz });
      if (distance > budget * objectiveSpeed || (value === bestValue && distance >= shortest)) continue;
      best = drop;
      bestValue = value;
      shortest = distance;
    }
  }
  if (best && !target) a.pickupDeadline = s.tick + 6 * 128;
  if (target && (!best || s.tick >= a.pickupDeadline)) {
    a.detourFinished = true;
    best = undefined;
  }
  a.defuseDrop = best;
}

function canTakeBomb(a: Actor) {
  const floor = floorAt(s.bx, s.bz);
  return (
    (a.x - s.bx) ** 2 + (a.z - s.bz) ** 2 < 4.5 &&
    Math.abs(a.y - floor) < 1.5 &&
    trace(a.x, a.y + 1.4, a.z, s.bx - a.x, floor + 0.2 - a.y - 1.4, s.bz - a.z) >= 1
  );
}
export function defusing(a: Actor) {
  if (!s.bomb || !s.planted || s.winner || a.team !== 2 || !a.hp || a.finisher || a.heldBy >= 0)
    return false;
  const floor = floorAt(s.bx, s.bz);
  if (
    (a.x - s.bx) ** 2 + (a.z - s.bz) ** 2 >= 4.5 ||
    Math.abs(a.y - floor) >= 1.3 ||
    a.y !== floorAt(a.x, a.z, a.y) ||
    a.vy !== 0 ||
    trace(a.x, a.y + 0.7, a.z, s.bx - a.x, floor - a.y - 0.5, s.bz - a.z) < 1
  ) return false;
  if (human(a)) return usingBomb(a);
  return !shouldSave(a) && !a.defuseDrop &&
    (a.use > 0 || s.time <= defuseTicks + objectiveBuffer * 128 || !seesThreat(a));
}
function objective(planter: number) {
  let t = 0,
    ct = 0;
  for (let i = 0; i < 10; i++) {
    const a = actors[i];
    if (!a.hp) continue;
    if (a.team === 1) t++;
    else ct++;
    if (!s.planted && s.carrier < 0 && a.team === 1 && !shouldSave(a) && canTakeBomb(a)) {
      s.carrier = i;
      a.recoveredBomb = true;
    }
    const can = s.planted ? defusing(a) : planter === i;
    if (
      can &&
      !a.finisher && a.heldBy < 0 &&
      a.y === floorAt(a.x, a.z, a.y) &&
      (s.planted || usingBomb(a))
    ) {
      if (a.use === 0) sound(a, s.planted ? 16 : 17);
      if (++a.use >= (s.planted ? defuseTicks : plantTicks)) {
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
  if (s.planted && s.time > 0 && s.time % (s.time < 640 ? 32 : 128) === 0)
    s.sound(7, s.bx, 0.2, s.bz, false);
  if (s.planted && s.time <= 0) {
    win(1);
    s.sound(18 + FRAG, s.bx, floorAt(s.bx, s.bz) + 0.2, s.bz, false);
    hitByC4(0);
  } else if (!ct) win(1);
  else if (!s.planted && (!t || s.time <= 0)) win(2);
}
function spectateTargets() {
  return actors.filter(
    (a) => a !== p && a.id < s.count && a.team === p.team && a.hp > 0,
  );
}
export function viewActor() {
  if (!s.bomb || p.hp > 0 || p.dead > 128) return p;
  const allies = spectateTargets();
  if (!allies.length) return p;
  let target = allies.find((a) => a.id === s.spectate);
  if (!target) {
    target = allies[0];
    s.spectate = target.id;
  }
  return target;
}
function spectateInput() {
  if (p.dead) p.dead--;
  const current = viewActor();
  if (current !== p && input.shot) {
    const allies = spectateTargets();
    s.spectate = allies[(allies.indexOf(current) + 1) % allies.length].id;
  }
  input.shot = false;
}
export function tick(now?: number) {
  if (network.active) {
    const other = screens[1];
    if (other.hit) other.hit--;
    if (other.hurt) other.hurt--;
    if (other.killFx) other.killFx--;
  }
  s.tick++;
  updateDroppedWeapons();
  while (s.log.length && s.log[0].expiry <= s.tick) s.log.shift();
  if (s.killFx) s.killFx--;
  updateNades();
  if (s.end) {
    if (s.hurt) s.hurt--;
    if (escapingC4()) {
      escapeC4(now);
      hitByC4(c4Age() + 1);
    }
    if (--s.end === 0 && !s.matchWinner) round();
    updateEnemySightings();
    if (viewActor() !== p) s.zoom = viewZoom(s.tick);
    return;
  }
  if (s.matchWinner) {
    updateEnemySightings();
    if (viewActor() !== p) s.zoom = viewZoom(s.tick);
    return;
  }
  if (s.bomb && s.buyTicks > 0) {
    s.buyTicks--;
  }
  if (s.hit) s.hit--;
  if (s.hurt) s.hurt--;
  if (s.bomb) s.time--;
  let planter = -1;
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (network.active && i === 5) selectSeat(5);
    if (network.active && i === 6) {
      if (viewActor() !== p) s.zoom = viewZoom(s.tick);
      selectSeat(0);
    }
    if (!a.hp) {
      if (!s.bomb && --a.dead === 0) spawn(a);
      else if (s.bomb && human(a)) spectateInput();
      continue;
    }
    if (a.tag) a.tag--;
    if (a.cool) a.cool--;
    if (a.switchTicks) a.switchTicks--;
    if (a.knifeCooldown) a.knifeCooldown--;
    if (a.knifeSwing) a.knifeSwing--;
    if (a.safe) a.safe--;
    if (a.flash) a.flash--;
    if (a.blind) a.blind--;
    a.bloom = Math.max(0, a.bloom - (a.gun === 3 ? 0.00085 : 0.0012));
    recoverRecoil(a);
    if (a.reload && !--a.reload) {
      if (a.gun !== 4) {
        if (a.reserve[a.gun]) {
          a.reserve[a.gun]--;
          a.ammo[a.gun] = cap[a.gun];
        }
      } else if (a.reserve[a.gun]) {
        a.reserve[a.gun]--;
        if (++a.ammo[a.gun] < cap[a.gun] && a.reserve[a.gun]) startReload(a);
      }
    }
    if (!a.ammo[a.gun] && a.reserve[a.gun] && !a.reload && !planting(a) && !defusing(a)) startReload(a);
    if (a !== p && isEmpty(a, a.gun)) switchFromEmpty(a);
    if (a.finisher) updateFinisher(a);
    if (a.finisher || a.heldBy >= 0) {
      cancelReload(a);
      a.vx = a.vz = a.use = 0;
      if (human(a)) {
        discardJump();
        input.taps.clear();
        input.mx = input.my = input.slot = 0;
        input.shot = input.jump = input.zoom = input.reload = input.pickup = input.drop = false;
      }
      continue;
    }
    if (s.bomb && s.planted && a.team === 2 && !human(a)) planDefusePickup(a);
    const plant = planting(a),
      locked = plant || defusing(a);
    if (plant) planter = i;
    if (locked) {
      cancelReload(a);
      a.vx = a.vz = 0;
    }
    if (human(a)) {
      player(locked, now);
      input.slot = 0;
      input.shot = input.jump = input.zoom = input.reload = input.pickup = input.drop = false;
    } else if (!locked) {
      updateBot(a);
      blindFire(a);
    }
  }
  resolveActorCollisions();
  if (s.bomb) objective(planter);
  updateEnemySightings();
  if (viewActor() !== p) {
    s.zoom = viewZoom(s.tick);
  }
}
export type MapPingKind = "go" | "alert";
export type MapPing = {
  id: number;
  kind: MapPingKind;
  x: number;
  z: number;
  createdAt: number;
};

export const mapPings: MapPing[] = [];
let nextPingId = 1;

export function addMapPing(kind: MapPingKind, x: number, z: number) {
  const clampedX = Math.max(-mapSize / 2, Math.min(mapSize / 2, x));
  const clampedZ = Math.max(-mapSize / 2, Math.min(mapSize / 2, z));
  if (mapPings.length >= 16) mapPings.shift();
  mapPings.push({
    id: nextPingId++,
    kind,
    x: clampedX,
    z: clampedZ,
    createdAt: performance.now(),
  });
}
function hasLineOfSight(a: Actor, tx: number, ty: number, tz: number) {
  const ox = a.x,
    oy = a.y + a.eye,
    oz = a.z;
  return trace(ox, oy, oz, tx - ox, ty - oy, tz - oz) >= 1;
}
function cancelReload(a: Actor) {
  a.reload = 0;
  s.stopReloadSound(a.id);
}