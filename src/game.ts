import { findLoad, gunNames, type Load } from "./loads.ts";
import type { DuelPair } from "./duel.ts";
import { keys as wireKeys, tickMs } from "./wire.ts";
import { latency } from "./latency.ts";
import {
  floorAt,
  setDoors,
  near, stepDoors,
  groundAt,
  walls,
  mapId, mapLayer, mapFloor, jumpCellAt, touchesLowCrate, botMaxRise, inPlantSite, cryptOpen,
  ceilingAt,
  standingHeight,
  blocked,
  canMoveTo,
  actorRadius,
  recoveryStep,
  recoveryDistance,
  next,
  px,
  pz,
  ray,
  trace, clearSight,
  penetrate,
  topAt,
  carve, drill, strikeCryptSeal,
  blockingPiece,
  resetWalls, wallSnapshot, restoreWalls,
  impactWall,
  type Surface,
  getCtAngles,
  verandaSpots,
  verandaStep,
  mapInfo,
  mapSize,
  type CtAngle,
} from "./world.ts";
import { schoolInfo, schoolDoors, climb, inStair, bandOfZ, navBlocked, doorKinds, FLOOR } from "./mapData.ts";
import {
  attackPlan,
  pathLength,
  escapeRoute,
  postPlantSpots,
  preaimTarget,
  ambushSpots,
  retreatSpot,
  peekSpot,
  objectiveSpot,
  nearbyCrateSpot,
  openLanePoint,
  wallClearance,
  type Pt, type AttackRoute,
} from "./tactics.ts";
import { legPose, upperBody, type BodyBox } from "./pose.ts";
import { approachRisk, clueRisk, newPace, openingAhead, slowSpeed, syncRadius, type Pace } from "./botPace.ts";
import { assignCtPosts, reachedPost, sprintWaypoint, type CtPost } from "./ctDeployment.ts";
import {
  distance as nadeDistance, grenadeTarget, openingTarget, planThrow,
  type GrenadeClue, type ThrowWatch,
} from "./botGrenades.ts";
import {
  nades, zones, nadeNames, nadePrices, nadeTuning, FLASH, FRAG, SMOKE, MOLOTOV, REMOTE, HOLE_CHARGE, TURRET,
  grenadeSnapshot, restoreGrenades, makeNade, stepNade, predictNade, smokeBlocks, clearNades, addBlast, type Nade,
} from "./grenade.ts";

export const SMG = 7; // ボークトル
export const BORIIIK = 8;
// スコープを覗くボルトアクション式のスナイパー
export const isSniper = (gun: number) => gun === 1 || gun === BORIIIK;
export const dt = 1 / 128,
  guns = gunNames,
  weaponPrices = [3500, 3900, 0, 1000, 1500, 2800, 4300, 1700, 2000],
  armorPrice = 1000,
  bruteArmorPrice = 4000,
  crackArmorPrice = 5000,
  cap = [30, 5, 9, 7, 6, 20, 25, 20, 3],
  damage = [39, 150, 27, 68, 13, 35, 65, 25, 100], // BirdStoneは1発あたり
  headDamage = [206, 260, 88, 182, 26, 140, 255, 50, 225],
  delay = [13, 175, 16, 32, 110, 11, 24, 7, 135],
  equipTicks = [52, 103, 13, 26, 77, 48, 60, 36, 90],
  kick = [0.066, 0.101, 0.048, 0.064, 0.08, 0.05, 0.058, 0.05, 0.088];
// 銃の貫通力（AK, AWP, Pistol, Deagle, BirdStone, M4A1, Quarten, Bowctre）。壁の材質は world.ts の materials
export const penetrationPower = [0.75, 1.5, 0.25, 1.2, 0.3, 0.6, 1.35, 0.38, 1.1];
// BirdStoneが弾を1発込める時間（他の銃の全弾装填は reloadTicks）
export const reloadTicks = 230,
  shellReloadTicks = 64;
// 予備の数。BirdStoneは弾の数、それ以外はマガジンの本数
export const reserveMax = [3, 2, 3, 2, 32, 3, 3, 5, 3];
export const reloadTimeOf = (gun: number) =>
  gun === 4 ? shellReloadTicks : gun === 5 ? 200 : gun === 6 ? 290 : gun === BORIIIK ? 200 : reloadTicks;
const isAutomatic = (gun: number) => gun === 0 || gun === 5 || gun === SMG;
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
const carveRadius = [0.38, 0.55, 0.32, 0.5, 0.32, 0.56, 0.44, 0.32, 0.48];
// 壊れた部分に残っている弾痕を消す
function removeFloatingMarks() {
  for (const m of impacts)
    if (m.serial && !impactWall(m)) m.serial = 0;
}
function clearImpacts() {
  resetWalls();
  for (const impact of impacts) impact.serial = 0;
  for (const hit of bloodHits) hit.serial = 0;
}
// 最初の足音までの時間（秒）、歩きに対する先行距離と最小歩幅（m）。
export const footstepTuning = { stepDistance: 2.15, quietSeconds: 0.75, quietLead: 0.35 };
export const shotgunPellets = 20;
export const isPrimary = (gun: number) => gun === 0 || gun === 1 || gun === 4 || gun === 5 || gun === 6 || gun === SMG || gun === BORIIIK;
// BirdStoneの散弾が収まる円の半径（ラジアン）
export const shotgunCone = (a: Actor) => 0.1 + (spread(a) - 0.001) * 0.5;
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
export function clearTracers() {
  for (const tracer of tracers) tracer.serial = 0;
}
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
  groundAccelerationRate: -Math.log(0.05) / 0.75,
  counterBrakeAcceleration: 48,
  counterAccelerationRate: -Math.log(0.05) / 0.2,
  releaseDecelerationRate: 12,
  airControlGain: 0.06,
  knifeSpeedMultiplier: 1.08,
  runSpeed: 4.5,
  walkSpeed: 2.75,
  crouchSpeed: 1.85,
};
export const knifeStats = {
  slashDamage: 50,
  wallRadius: 0.7,
  wallPower: 3,
  backstabDamage: 250,
  range: 2.2,
  attackCos: Math.cos((65 * Math.PI) / 180),
  backstabDot: -0.5,
  cooldownTicks: 48,
  swingTicks: 24,
};
export const visionTuning = { playerRange: 32, playerFov: 85 };
export const botDifficultyProfiles = [
  { reactionSeconds: 0.36, scanTicks: 12, viewRange: 30, aimRate: 3.3, initialError: 0.64, tracking: 0.15, prediction: 0.25, aimTolerance: 0.055, headChance: 0.1, hearing: 0.55, noiseError: 1.0, awareness: 0.25, step: 0.05, crouch: 0.10, walk: 0.05 },
  { reactionSeconds: 0.31, scanTicks: 11,viewRange: 35, aimRate: 3.9, initialError: 0.61, tracking: 0.32, prediction: 0.40, aimTolerance: 0.042, headChance: 0.2, hearing: 0.70, noiseError: 0.75, awareness: 0.45, step: 0.15, crouch: 0.18, walk: 0.20 },
  { reactionSeconds: 0.27, scanTicks: 9,  viewRange: 40, aimRate: 4.3, initialError: 0.54, tracking: 0.50, prediction: 0.55, aimTolerance: 0.030, headChance: 0.24, hearing: 0.82, noiseError: 0.50, awareness: 0.65, step: 0.35, crouch: 0.28, walk: 0.45 },
  { reactionSeconds: 0.24, scanTicks: 7,  viewRange: 45, aimRate: 4.7, initialError: 0.45, tracking: 0.68, prediction: 0.70, aimTolerance: 0.020, headChance: 0.28, hearing: 0.92, noiseError: 0.30, awareness: 0.80, step: 0.60, crouch: 0.38, walk: 0.68 },
  { reactionSeconds: 0.20, scanTicks: 5,  viewRange: 50, aimRate: 5.4, initialError: 0.36, tracking: 0.84, prediction: 0.85, aimTolerance: 0.013, headChance: 0.33, hearing: 0.98, noiseError: 0.15, awareness: 0.92, step: 0.82, crouch: 0.55, walk: 0.85 },
  { reactionSeconds: 0.17, scanTicks: 3,  viewRange: 60, aimRate: 6.4, initialError: 0.27, tracking: 0.95, prediction: 0.96, aimTolerance: 0.008, headChance: 0.4, hearing: 1.00, noiseError: 0.05, awareness: 1.00, step: 0.95, crouch: 0.72, walk: 0.95 },
  { reactionSeconds: 0.14, scanTicks: 2, viewRange: 63, aimRate: 6.9, initialError: 0.18, tracking: 0.96, prediction: 0.97, aimTolerance: 0.007, headChance: 0.5, hearing: 1.02, noiseError: 0.04, awareness: 1, step: 0.96, crouch: 0.76, walk: 0.96 },
  { reactionSeconds: 0.12, scanTicks: 1, viewRange: 66, aimRate: 7.4, initialError: 0.08, tracking: 0.97, prediction: 0.98, aimTolerance: 0.006, headChance: 0.61, hearing: 1.04, noiseError: 0.03, awareness: 1, step: 0.97, crouch: 0.80, walk: 0.97 },
  { reactionSeconds: 0.11, scanTicks: 1, viewRange: 69, aimRate: 8.9, initialError: 0.03, tracking: 0.98, prediction: 0.99, aimTolerance: 0.005, headChance: 0.73, hearing: 1.06, noiseError: 0.02, awareness: 1, step: 0.98, crouch: 0.84, walk: 1.00 },
  { reactionSeconds: 0.09, scanTicks: 1, viewRange: 72, aimRate: 9.4, initialError: 0.01, tracking: 0.99, prediction: 1, aimTolerance: 0.004, headChance: 0.81, hearing: 1.08, noiseError: 0.01, awareness: 1, step: 0.99, crouch: 0.88, walk: 1.00 },
];
export const maxBotLevel = botDifficultyProfiles.length;
export let botDifficulty = 3;
export function setBotDifficulty(level: number) {
  botDifficulty = Math.max(1, Math.min(maxBotLevel, Math.round(level) || 1));
}
export function botProfile(level = botDifficulty) {
  return botDifficultyProfiles[Math.max(1, Math.min(maxBotLevel, Math.round(level) || 1)) - 1];
}
export const botJumpTuning = {
  maxRise: botMaxRise,
  takeoffRadius: 1.55,
  turnTicks: 48,
  probeTicks: 112,
};
type Stat = keyof typeof botDifficultyProfiles[number];
const extras = ["spread", "dodge", "confidence", "elite", "preAim", "blindFire", "scope", "position", "hold", "routeDiversity"] as const;
export const botStats = [...Object.keys(botProfile()) as Stat[], ...extras];
export type BotLevels = Record<typeof botStats[number], number>;
let botProfiles: { levels: BotLevels; profile: ReturnType<typeof botProfile> }[] | undefined;

function installBots(rolls?: BotLevels[]) {
  botProfiles = rolls?.map(levels => {
    const profile = { ...botProfile() };
    for (const key of Object.keys(profile) as Stat[])
      profile[key] = botProfile(levels[key])[key];
    return { levels, profile };
  });
}
const profileOf = (a: Actor) => botProfiles?.[a.id - 1]?.profile ?? botProfile();
export const levelOf = (a: Actor, key: keyof BotLevels) =>
  botProfiles?.[a.id - 1]?.levels[key] ?? botDifficulty;

export const names = ["YOU", "Sora", "Kite", "Nagi", "Haku", "Isla", "Reef", "Mina", "Rin", "Toma"];
const patrol = mapInfo.patrol;
const spawns: { x: number; z: number }[] = [];
for (let x = 1.5 - mapSize / 2; x <= mapSize / 2 - 1; x += 2)
  for (let z = 1.5 - mapSize / 2; z <= mapSize / 2 - 1; z += 2)
    if (!blocked(x, z, groundAt(x, z), 0.48) && floorAt(x, z) <= groundAt(x, z) &&
        !(mapId === "school" && navBlocked.has(Math.floor(x + mapSize / 2) + mapSize * Math.floor(z + mapSize / 2)))) spawns.push({ x, z });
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
// 反動の上昇のうち、視点は動かさず弾だけを照準の上に飛ばす割合（0〜1、人間のプレイヤーのみ）
const recoilLiftRatio = 0.3;
function applyRecoil(a: Actor, g: number) {
  const n = a.burst,
    // 拳銃は連打すると4発目以降の反動が大きくなる
    ramp = g === 2 || g === 3 ? Math.min(1.8, n < 4 ? 0.7 : 0.7 + (n - 3) * 0.3) : 1,
    recoilScale = g === SMG ? 1.35 : g === 5 ? 0.8 : 1,
    up = isAutomatic(g) ? akPitch[Math.min(n, 29)] * recoilScale : kick[g] * ramp,
    side = isAutomatic(g) ? akYaw[Math.min(n, 29)] * recoilScale : 0,
    before = a.pitch,
    lift = human(a) ? recoilLiftRatio : 0;
  a.recoilLift += up * lift;
  a.pitch = Math.min(1.53, a.pitch + up * (1 - lift));
  a.yaw += side;
  a.recoilPitch += a.pitch - before;
  a.recoilYaw += side;
  // この時間撃たなければ、照準が戻り始める
  a.recoilTicks = isAutomatic(g) ? 24 : Math.min(delay[g] + 12, 44);
}
// 撃ち終わった後、反動で動いた分だけ照準を戻す
function recoverRecoil(a: Actor) {
  if (a.recoilTicks) {
    a.recoilTicks--;
    return;
  }
  a.burst = 0;
  a.recoilLift *= 0.95;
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
  defuser?: number;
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
  roundStartCash: number | null = null;
  // null outside ranked, empty until the player confirms a selection.
  loadId: string | null = null;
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
  bombEquipped = false; // C4を手に持っている
  kitEquipped = false; // 解除装置を手に持っている
  hasKit = false;
  chargeTicks = 0;
  chargeRay = { x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0 };
  chargeDodgeTick = -1;
  lightOn = true;
  blind = 0;
  nadeCooldown = 0;
  nadeSound?: GrenadeClue;
  allyLoss?: GrenadeClue;
  throwWatch?: ThrowWatch;
  reserveNade?: boolean;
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
  // 照準より上に弾がずれている角度（ラジアン）
  recoilLift = 0;
  step = 0;
  target = -1;
  reaction = 0;
  aimYaw = 0;
  aimPitch = 0;
  aimTarget = -1;
  aimHead = false;
  // Bot AWP scope-in state.
  sniperScopeTarget = -1;
  // AWPで視界がスコープに切り替わるtick。ボットは覗く動作の開始時に予約する。
  sniperScopeUntil = 0;
  lastNoiseSerial = 0;
  heardX = 0;
  heardZ = 0;
  heardUntil = 0;
  heardTick = -Infinity;
  heardTarget = -1;
  heardPositions: (Point3 & { tick: number; until: number; gun: boolean })[] = [];
  knownEnemies?: EnemyTrack[];
  shotClue?: Point3 & { until: number; actor: number; checked?: boolean };
  hitBearing = 0;
  hitBearingUntil = 0;
  heardError = 0;
  // 照準の予測と、発見直後のブレ
  seenX = 0;
  seenZ = 0;
  seenTick = -Infinity;
  preAim?: Pt & { y?: number } = undefined;
  preAimUntil = 0;
  errorYaw = 0;
  errorPitch = 0;
  walkUntil = 0;
  pace = newPace();
  c4Exit?: Pt;
  c4Check = 0;
  strafeUntil = 0;
  crouchShots = 0; // 0: 未決定、-1: ステップ撃ち、正数: しゃがみ撃ちの残弾数
  lookPitchSpeed = 0;
  strafeSide = 1;
  crouchUntil = 0;
  crouchCooldown = 0;
  goal = 0;
  path = -1;
  recoveredBomb = false;
  navGoalX = NaN;
  navGoalZ = NaN;
  navStuckTicks = 0;
  passing?: { id: number; side: number; tick: number; ux: number; uz: number; shared: boolean };
  fireDetour?: { x: number; z: number; side: number };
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
  chargingPeek = false;
  jumpCharge = 0;
  airSeconds = 0;
  landingTick = 0;
  landingPower = 0;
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
  // しゃがみ・歩きからジャンプした時の、着地までの速度の上限（0は制限なし）
  jumpPace = 0;
  ctAngleIdx = -1;
  ctHoldUntil = 0;
  ctPost?: CtPost;
  ctRoamCooldown = 0;
  runSeconds = 0;
  runLead = 0;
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
export function stepGain(id?: number) {
  const a = id === undefined ? undefined : actors[id];
  if (!a || human(a)) return 1;
  return Math.hypot(a.vx, a.vz) <= movementTuning.walkSpeed + 1e-6 ? 0.22 : 1;
}
export function adr(a: Actor) {
  if (!s.bomb) {
    const minutes = Math.max(1, (s.tick * dt) / 60);
    return a.damageDealt / minutes;
  }
  // recordDamage already includes every round in damageDealt.
  return a.damageDealt / Math.max(1, s.round);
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
type NoiseEvent = Point3 & { serial: number; actor: number; team: number; id: number; tick: number; remote?: boolean };
type EnemyTrack = Point3 & { id: number; radius: number; gun: boolean };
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
  toggleLight: false,
  zoom: false,
  slot: 0,
  jump: false,
  reload: false,
  sens: 1,
  mult: 0.75,
  darkness: 1, // 夜の学校の暗さ（設定から変更）
};
export const jumpBufferTicks = 12;
function resetJumpCharge(a: Actor) {
  a.jumpCharge = 0;
  a.chargingPeek = false;
}

function chargeJump(a: Actor, crouching: boolean, seconds: number) {
  if (!crouching || a.reload || a.use || a.chargeTicks) return resetJumpCharge(a);
  if (a.jumpCharge >= 2) return;
  a.jumpCharge += seconds;
  if (a.jumpCharge >= 2 - 1e-6) {
    a.jumpCharge = 2;
    sound(a, jumpChargeSound);
  }
}

// スーパージャンプ中の移動速度（走りの1.5倍）。通信で誤差が出るので幅を持って比べる
const superJumpPace = () => movementTuning.runSpeed * 1.5;
const superJumping = (a: Actor) => Math.abs(a.jumpPace - superJumpPace()) < 0.001;
function launchJump(a: Actor, pace: number, tuck = false) {
  const charged = a.jumpCharge >= 2;
  a.jumpPace = charged ? superJumpPace() : pace;
  a.vy = jumpSpeed(a);
  a.apexCrouch = tuck;
  a.apexCrouchUsed = false;
  if (!pace && !charged) sound(a, 11);
  resetJumpCharge(a);
}

function jumpSpeed(a: Actor) {
  // 連続ジャンプで脚が既に縮んでいる分だけ、踏み切り時に補う。
  const tucked = clamp((1.6 - a.eye) / (1.6 - crouchEye), 0, 1);
  return (6.2 + 0.4 * tucked) * (a.jumpCharge >= 2 ? 1.5 : 1);
}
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
const botItemEquipTicks = 16;
function usingBomb(a: Actor) {
  return holdingItem(a) && (human(a) ? controls[a.id / 5].held : !a.switchTicks);
}
export const holdingItem = (a: Actor) => a.bombEquipped || a.kitEquipped;
function putAwayItem(a: Actor) {
  if (!holdingItem(a)) return;
  a.bombEquipped = a.kitEquipped = false;
  a.knifeEquipped = a.gun < 0;
  a.switchTicks = a.knifeEquipped ? 0 : equipTicks[a.gun];
  sound(a, 9);
}
// 設置・解除キー：持ち物を出し入れする
function toggleItem(a: Actor) {
  if (holdingItem(a)) return putAwayItem(a);
  const bomb = s.bomb && a.team === 1 && s.carrier === a.id && !s.planted,
    kit = s.bomb && a.team === 2 && a.hasKit;
  if ((!bomb && !kit) || a.chargeTicks) return;
  cancelReload(a);
  a.bombEquipped = bomb;
  a.kitEquipped = kit;
  if (!human(a)) a.switchTicks = botItemEquipTicks;
  a.knifeEquipped = a.nadeEquipped = false;
  if (a === p) s.zoom = 0;
  sound(a, 9);
}
function dropBomb(a: Actor) {
  if (!s.bomb || s.planted || s.carrier !== a.id || a.use) return false;
  resetJumpCharge(a);
  const dx = Math.sin(a.yaw), dz = -Math.cos(a.yaw);
  const x = a.x + dx, z = a.z + dz;
  // 壁の向こうや登れない段差には落とさない。
  const clear = canMoveTo(x, z, a.y) && Math.abs(floorAt(x, z, a.y) - a.y) < 1.5 &&
    trace(a.x, a.y + 0.7, a.z, dx, 0, dz) >= 1;
  s.bombY = a.y;
  s.bx = clear ? x : a.x;
  s.bz = clear ? z : a.z;
  s.carrier = -1;
  s.bombDrop = { by: a.id, until: s.tick + 192 };
  putAwayItem(a);
  return true;
}
const itemKeyHeld: boolean[] = [];
function updateItems() {
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if ((a.bombEquipped && (s.carrier !== a.id || s.planted)) || (a.kitEquipped && !a.hasKit) ||
        (s.end && !human(a) && holdingItem(a)))
      putAwayItem(a);
    if (human(a)) {
      const control = controls[a.id / 5];
      if (control?.toggleLight) {
        if (mapId === "school" && a.hp > 0 && !s.end && !s.matchWinner) {
          resetJumpCharge(a);
          a.lightOn = !a.lightOn;
        }
        control.toggleLight = false;
      }
      const held = !!control?.keys.has("KeyE"),
        pressed = held && !itemKeyHeld[i];
      itemKeyHeld[i] = held;
      // オンラインで扉も E を使う間だけ、扉の前では扉の操作を優先する
      if (pressed && a.hp > 0 && !(mapId === "school" && onlineUsesE() && doorNear(a))) toggleItem(a);
    }
  }
}
const doorNear = (a: Actor) => schoolDoors.some(([x, z, w, d]) =>
  Math.hypot(Math.max(0, Math.abs(a.x - x) - w / 2), Math.max(0, Math.abs(a.z - z) - d / 2)) <= 1.4);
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
  input.held = input.shot = input.zoom = input.jump = input.reload = input.pickup = input.drop = input.toggleLight = false;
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
  oneTap: false,
  intro: 0,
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
  bombY: 0,
  bz: 0,
  planted: false,
  site: 0,
  doors: 0, // 学校の扉。開いている扉のビットが1
  bombDrop: undefined as { by: number; until: number } | undefined,
  end: 0,
  winner: 0,
  matchWinner: 0,
  voteMs: 0,
  voteDeadline: 0,
  drawVotes: 0,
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
  y: number;
  z: number;
  lostAt: number;
};
export const enemySightings: EnemySighting[][] = Array.from(
  { length: 16 },
  () => Array.from({ length: 10 }, () => ({
    visible: false,
    x: 0,
    y: 0,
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
      sighting.x = sighting.y = sighting.z = 0;
      sighting.lostAt = -Infinity;
    }
}
function bodyPoints(target: Actor): [number, number][] {
  const eye = target.eye,
    chest = eye - 0.32,
    waist = eye * 0.55;
  return [
    [0, eye - 0.08], [0, chest],
    [0, eye + 0.08], [-0.1, eye], [0.1, eye],
    [-0.23, eye - 0.4], [0.23, eye - 0.4],
    [-0.16, waist], [0.16, waist],
    [-0.12, 0.2], [0.12, 0.2],
  ];
}
function visiblePoint(observer: Actor, target: Actor, aimHead?: boolean) {
  const ox = observer.x, oy = observer.y + observer.eye, oz = observer.z,
    at = near(observer, target),
    length = Math.hypot(at.x - ox, at.z - oz) || 1,
    sideX = -(at.z - oz) / length,
    sideZ = (at.x - ox) / length,
    points = bodyPoints(target);
  // 索敵は1点で十分。交戦時だけ全身を調べ、狙う部位と露出率を同時に求める。
  if (aimHead === false) [points[0], points[1]] = [points[1], points[0]];
  let first, visible = 0;
  for (const [side, height] of points) {
    const x = at.x + sideX * side,
      y = at.y + height,
      z = at.z + sideZ * side;
    if (clearSight(ox, oy, oz, x - ox, y - oy, z - oz) && !smokeBlocks(ox, oy, oz, x, y, z)) {
      first ??= { x, y, z };
      visible++;
      if (aimHead === undefined) break;
    }
  }
  return first && { ...first, exposure: visible / points.length };
}
export function visionFov(zoom: number) {
  return zoom === 3 ? 34 : zoom === 1 ? 32 : zoom === 2 ? 14 : visionTuning.playerFov;
}

export function actorZoom(a: Actor, now = s.tick) {
  if (!a.hp) return 0;
  if (human(a)) return a === p ? s.zoom : screens[a.id / 5].zoom;
  return isBotScoped(a, now) ? 1 : 0;
}

function inViewCone(a: Actor, dx: number, dy: number, dz: number, distance: number) {
  const range = human(a) ? visionTuning.playerRange : profileOf(a).viewRange;
  if (distance > range) return false;
  const fov = visionFov(actorZoom(a));
  const dot = (dx * Math.sin(a.yaw) - dz * Math.cos(a.yaw)) * Math.cos(a.pitch)
    + dy * Math.sin(a.pitch);
  return dot >= distance * Math.cos((fov * Math.PI) / 360);
}

// 学校の扉：人は扉の開閉キー(V)で開け閉め、ボットは近づくと開ける
const doorReach = 1.6;
// オンラインで V が通信されない間は、これまで通り E で開閉する
const onlineUsesE = () => network.active && !(wireKeys as readonly string[]).includes("KeyV");
const doorKeyHeld: boolean[] = [];
const doorHold: number[] = []; // 人が閉めた扉は、ボットが約1秒開け直さない
const doorGap = (a: Actor, [x, z, w, d]: readonly number[]) =>
  Math.hypot(Math.max(0, Math.abs(a.x - x) - w / 2), Math.max(0, Math.abs(a.z - z) - d / 2));
function updateDoors() {
  setDoors(s.doors); // 通信で受け取った状態も反映する
  const before = s.doors, openers: Actor[] = [];
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    const isHuman = human(a),
      held = isHuman && !!controls[a.id / 5]?.keys.has(onlineUsesE() ? "KeyE" : "KeyV"),
      pressed = held && !doorKeyHeld[i];
    doorKeyHeld[i] = held;
    if (a.hp <= 0 || (isHuman && !pressed)) continue;
    if (isHuman) {
      // 一番近い扉だけを開閉する。扉に密着していても出入口の中でも操作できる
      // （閉める時に体が挟まる場合は、doorPushes がどくまで扉を止める）
      let k = -1, best = doorReach;
      schoolDoors.forEach((door, n) => {
        const gap = doorGap(a, door);
        if (gap <= best) { k = n; best = gap; }
      });
      if (k < 0) continue;
      s.doors ^= 1 << k;
      doorHold[k] = s.doors & (1 << k) ? 0 : s.tick + 128;
      openers[k] = a;
    } else schoolDoors.forEach((door, k) => {
      if (s.doors & (1 << k) || doorGap(a, door) > 1.2 || (doorHold[k] > s.tick && doorHold[k] - s.tick <= 128)) return;
      s.doors |= 1 << k;
      openers[k] = a;
    });
  }
  setDoors(s.doors);
  // 開閉の音は扉の位置から鳴る（ボットにも聞こえる）
  schoolDoors.forEach(([x, z], k) => {
    if (!((before ^ s.doors) & (1 << k))) return;
    const open = !!(s.doors & (1 << k)), id = (doorKinds[k].kind === "slide" ? 30 : 32) + (open ? 0 : 1);
    resetJumpCharge(openers[k]);
    sound(openers[k], id, false, { x, y: openers[k].y + 1.1, z });
  });
  if (stepDoors(dt, doorPushes).length) removeFloatingMarks();
}
// 動く扉が体に当たったら、開く時は押しのけ、閉まる時は止まる
function doorPushes(boxes: { x: number; z: number; w: number; d: number }[], closing: boolean) {
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (a.hp <= 0 || a.y > 2.2 || a.y < -1) continue;
    for (const b of boxes) {
      const gapX = b.w / 2 + actorRadius - Math.abs(a.x - b.x), gapZ = b.d / 2 + actorRadius - Math.abs(a.z - b.z);
      if (gapX <= 0 || gapZ <= 0) continue;
      if (closing) return false;
      const sideX = (a.x >= b.x ? 1 : -1) * (gapX + 0.01), sideZ = (a.z >= b.z ? 1 : -1) * (gapZ + 0.01);
      const moves = gapX < gapZ ? [[sideX, 0], [0, sideZ]] : [[0, sideZ], [sideX, 0]];
      const to = moves.find(([x, z]) => canMoveTo(a.x + x, a.z + z, a.y, bodyHeight(a)));
      if (!to) return false;
      a.x += to[0];
      a.z += to[1];
    }
  }
  return true;
}
// 暗い学校では、懐中電灯の届く範囲しか見えない
export const flashlight = { range: 20, angle: 34, near: 1.9, fireRange: 7, drop: 0.28, fireHeight: 0.65 };
const beamCos = Math.cos(flashlight.angle * Math.PI / 180);

// 描画・索敵・ミニマップで共用。壁や煙を挟む光源は除く。
export function schoolLit(target: Actor) {
  if (target.lightOn && target.hp > 0) return true;
  const y = target.y + target.eye - flashlight.drop;
  function reaches(source: Pt & { y: number }, height: number, range: number, beam?: Actor) {
    const at = near(source, target), oy = source.y + height,
      dx = at.x - source.x, dy = at.y + target.eye - flashlight.drop - oy, dz = at.z - source.z,
      d = Math.hypot(dx, dy, dz);
    if (d >= range) return false;
    if (beam) {
      const forward = (Math.sin(beam.yaw) * dx - Math.cos(beam.yaw) * dz) * Math.cos(beam.pitch)
        + Math.sin(beam.pitch) * dy;
      if (forward < beamCos * d) return false;
    }
    return clearSight(source.x, oy, source.z, dx, dy, dz) &&
      !smokeBlocks(source.x, oy, source.z, target.x, y, target.z);
  }
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (a.lightOn && a.hp > 0 && a !== target && reaches(a, a.eye - flashlight.drop, flashlight.range, a)) return true;
  }
  return zones.some(fire => fire.type === MOLOTOV && reaches(fire, flashlight.fireHeight, flashlight.fireRange));
}
function canSee(observer: Actor, target: Actor) {
  const at = near(observer, target),
    dx = at.x - observer.x,
    dz = at.z - observer.z,
    dy = at.y + target.eye - (observer.y + observer.eye),
    distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-8) return true;
  if (observer.blind > 0) return false;
  if (mapId === "school" && (distance >= flashlight.range || !schoolLit(target))) return false;
  return inViewCone(observer, dx, dy, dz, distance) && !!visiblePoint(observer, target);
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
      sighting.y = target.y;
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
    if (team === p.team || teamCounts[team] > 1 || (s.bomb && teamCounts[team])) updateTeamSightings(team);
}
export function sightingOpacity(lostAt: number, now: number) {
  const age = now - lostAt;
  if (age < 0 || age >= 2) return 0;
  return age <= 1 ? 1 : 2 - age;
}
export const m4Sound = 22, smgSound = 23, boriiikSound = 24, jumpChargeSound = 25;
export const gunSound = (gun: number) =>
  gun === 4 || gun === 6 ? 3 : gun === SMG ? smgSound : gun === 5 ? m4Sound : gun === BORIIIK ? boriiikSound : gun;
export const suppressedRange = (id: number) => id === smgSound ? 12 : id === m4Sound ? 18 : 0;
const isGunshot = (id: number) => id < 4 || id === boriiikSound || suppressedRange(id) > 0;
type Point3 = { x: number; y: number; z: number };
function emitSound(...args: Parameters<typeof s.sound>) {
  replayHooks.sound?.(...args);
  s.sound(...args);
}

function sound(a: Actor, id: number, quiet = false, origin?: Point3) {
  if (predicting) return;
  // 溜め完了の音は本人だけに聞こえ、ボットにも気づかれない。
  // オンラインは受け取る側（snapshot.ts）で本人以外の分を捨てる。
  if (id === jumpChargeSound) {
    if (network.active || a === p) emitSound(id, a.x, a.y, a.z, true, true, a.id);
    return;
  }
  // 持ち替え音はプレイヤーにだけ再生し、ボットの位置情報には使わない。
  if (!quiet && id !== 9) botNoiseEvents.push({
    serial: ++noiseSerial,
    remote: !!origin,
    actor: a.id,
    team: a.team,
    id,
    x: origin?.x ?? a.x,
    y: origin?.y ?? a.y,
    z: origin?.z ?? a.z,
    tick: s.tick,
  });
  if (botNoiseEvents.length > 64) botNoiseEvents.shift();
  emitSound(
    id,
    origin?.x ?? a.x,
    origin?.y ?? a.y + (id === 4 || id === 15 ? 0.08 : a.eye),
    origin?.z ?? a.z,
    a === p,
    a.team === p.team,
    a.id,
  );
}
export function equip(slot: number) {
  putAwayItem(p);
  if (slot === 4) {
    const remote = nades.find(n => n.type === REMOTE && n.owner === p.id && !n.dud && !n.fuse);
    if (remote) return triggerRemote(remote);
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
    const { speed } = playerPace(isGrounded(p)),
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
  nade = -1,
) {
  droppedWeapons.push({ id: nextDropId++, gun, nade, ammo, reserve, x, y, z, vx, vy, vz });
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
  resetJumpCharge(a);
  const dx = Math.sin(a.yaw) * Math.cos(a.pitch),
    dy = Math.sin(a.pitch),
    dz = -Math.cos(a.yaw) * Math.cos(a.pitch),
    speed = dropPhysicsTuning.throwSpeed;
  dropWeapon(
    gun,
    gun < 0 ? 0 : a.ammo[gun],
    gun < 0 ? 0 : a.reserve[gun],
    a.x + dx * dropPhysicsTuning.handForward,
    a.y + dropPhysicsTuning.handHeight,
    a.z + dz * dropPhysicsTuning.handForward,
    dx * speed,
    dy * speed,
    dz * speed,
    gun < 0 ? a.nade : -1,
  );
}
function putAwayNade(a: Actor) {
  a.nade = -1;
  a.nadeEquipped = false;
  a.knifeEquipped = a.gun < 0;
  a.switchTicks = a.knifeEquipped ? 0 : equipTicks[a.gun];
}
export function dropCurrentWeapon(a: Actor = p) {
  if (!a.hp || a.kitEquipped || a.knifeEquipped || a.chargeTicks) return false;
  if (a.bombEquipped) return dropBomb(a);
  if (a.nadeEquipped) {
    if (a.nade < 0) return false;
    dropHeldWeapon(a, -1);
    putAwayNade(a);
    return true;
  }
  const gun = a.gun;
  if (gun < 0 || (gun !== a.primaryGun && gun !== a.sideGun)) return false;
  dropHeldWeapon(a, gun);
  if (gun === a.primaryGun) a.primaryGun = -1;
  else a.sideGun = -1;
  a.gun = a.primaryGun >= 0 ? a.primaryGun : a.sideGun;
  a.knifeEquipped = a.gun < 0;
  a.switchTicks = a.knifeEquipped ? 0 : equipTicks[a.gun];
  a.cool = a.bloom = a.burst = a.flash = 0;
  cancelReload(a);
  if (a === p) s.zoom = 0;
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
    if (mapId === "school") climb(drop);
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
  resetJumpCharge(a);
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
export function loadAllows(a: Actor, category: "weapons" | "armor" | "nades", item: number) {
  return a.loadId === null || !!findLoad(a.loadId)?.[category].includes(item);
}
function purchaseWeapon(a: Actor, gun: number) {
  if (!loadAllows(a, "weapons", gun)) return false;
  if (!Number.isInteger(gun) || gun < 0 || gun >= guns.length) return false;
  const current = isPrimary(gun) ? a.primaryGun : a.sideGun,
    price = weaponPrices[gun];
  if (current === gun || a.cash < price) return false;
  if (current >= 0) dropHeldWeapon(a, current);
  a.cash -= price;
  replayHooks.event?.("buy", a.id, guns[gun]);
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
  // 病院のTは、待合室と周りの部屋すべてがスポーン（購入エリア）
  if (mapId === "hospital" && a.team === 1) return a.z >= 19;
  const spawnPoint = mapId === "school" && a.team === 2
    ? schoolInfo.ctSpawns[a.id % 5]
    : a.team === 1 ? mapInfo.tSpawn : mapInfo.ctSpawn;
  return Math.hypot(a.x - spawnPoint.x, a.z - spawnPoint.z) <= buyZoneRadius;
}
export const canShop = () => s.bomb && s.buyTicks > 0 && p.hp > 0 && inBuyZone(p);
function purchaseCrackArmor(a: Actor) {
  if (!loadAllows(a, "armor", 125) || a.armor >= 125 || a.cash < crackArmorPrice) return false;
  a.cash -= crackArmorPrice;
  replayHooks.event?.("buy", a.id, "クラックアーマー");
  a.armor = 125;
  a.armorCost = crackArmorPrice;
  return true;
}
export function buyCrackArmor() {
  return canShop() && purchaseCrackArmor(p);
}
function purchaseArmor(a: Actor) {
  if (!loadAllows(a, "armor", 50) || a.armor >= 50 || a.cash < armorPrice) return false;
  a.cash -= armorPrice;
  replayHooks.event?.("buy", a.id, "アーマー");
  a.armor = 50;
  a.armorCost = armorPrice;
  return true;
}
function purchaseBruteArmor(a: Actor) {
  if (!loadAllows(a, "armor", 100) || a.armor >= 100 || a.cash < bruteArmorPrice) return false;
  a.cash -= bruteArmorPrice;
  replayHooks.event?.("buy", a.id, "ブルートアーマー");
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
  if (!loadAllows(a, "nades", type) || !Number.isInteger(type) || type < 0 || type >= nadePrices.length ||
      a.nadeBought || a.nade >= 0 || a.cash < nadePrices[type]) return false;
  a.cash -= nadePrices[type];
  replayHooks.event?.("buy", a.id, nadeNames[type]);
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
  boriiik: { t: 0.1, ct: 0.1 },
  shotgun: { t: 0.03, ct: 0.1 },
};
function buyLoadPrimary(a: Actor, load: Load) {
  const available = load.weapons.filter(gun => isPrimary(gun) && weaponPrices[gun] <= a.cash);
  if (available.length) purchaseWeapon(a, available[Math.floor(Math.random() * available.length)]);
}
// 代わりに買える味方（生きているボットで、所持金が一番多い人）
export function allyDonor(price: number) {
  return actors
    .filter(a => a.id < s.count && a !== p && !human(a) && a.team === p.team && a.hp > 0 && a.cash >= price)
    .sort((a, b) => b.cash - a.cash)[0];
}
// 味方のお金で自分の装備を買う。buyは buyWeapon などの通常の購入処理
export function buyByAlly(price: number, buy: () => boolean) {
  const donor = allyDonor(price);
  if (!donor) return;
  const own = p.cash;
  p.cash = price;
  const bought = buy();
  p.cash = own;
  if (!bought) return;
  donor.cash -= price;
  return donor;
}
// オンラインの代理購入（サーバーで実行）。code は通常の購入と同じ番号
export function allyBuy(seat: number, code: number) {
  selectSeat(seat);
  try {
    if (code >= 20 && code < 30) buyByAlly(weaponPrices[code - 20], () => buyWeapon(code - 20));
    else if (code >= 30 && code < 40) buyByAlly(nadePrices[code - 30], () => buyNade(code - 30));
    else if (code === 40) buyByAlly(armorPrice, buyArmor);
    else if (code === 41) buyByAlly(bruteArmorPrice, buyBruteArmor);
    else if (code === 42) buyByAlly(crackArmorPrice, buyCrackArmor);
  } finally {
    selectSeat(0);
  }
}
export function botBuy(a: Actor) {
  const load = findLoad(a.loadId);
  if (a.primaryGun < 0 && load) buyLoadPrimary(a, load);
  else if (a.primaryGun < 0) {
    const teamHasSniper = actors.some(
      (b) => b.id < s.count && b.team === a.team && isSniper(b.primaryGun),
    );
    const side = a.team === 1 ? "t" : "ct",
      awp = !teamHasSniper && a.cash >= weaponPrices[1] ? botBuyChance.awp[side] : 0,
      boriiik = !teamHasSniper && a.cash >= weaponPrices[BORIIIK] ? botBuyChance.boriiik[side] : 0,
      shotgun = a.cash >= weaponPrices[4] ? botBuyChance.shotgun[side] : 0,
      roll = Math.random();
    if (roll < awp) purchaseWeapon(a, 1);
    else if (roll < awp + boriiik) purchaseWeapon(a, BORIIIK);
    else if (roll < awp + boriiik + shotgun) purchaseWeapon(a, 4);
    else if (a.cash >= weaponPrices[6] && Math.random() < 0.25) purchaseWeapon(a, 6);
    else {
      const m4 = a.cash >= weaponPrices[5] &&
        (a.cash < weaponPrices[0] || Math.random() < (a.team === 2 ? 0.65 : 0.15));
      if (m4) purchaseWeapon(a, 5);
      else if (a.cash >= weaponPrices[0]) purchaseWeapon(a, 0);
      else if (a.cash >= weaponPrices[SMG]) purchaseWeapon(a, SMG);
    }
  }
  if (a.armor < 125 && !purchaseCrackArmor(a) && a.armor < 100 && !purchaseBruteArmor(a))
    purchaseArmor(a);
  if (a.sideGun !== 3) purchaseWeapon(a, 3);
  if (load) {
    const choices = load.nades.filter(type => nadePrices[type] <= a.cash);
    if (choices.length) purchaseNade(a, choices[Math.floor(Math.random() * choices.length)]);
  } else purchaseNade(a, Math.floor(Math.random() * nadeNames.length));
  a.gun = a.primaryGun >= 0 ? a.primaryGun : a.sideGun;
}
function spawn(a: Actor, position?: Point3) {
  blindPlans.delete(a.id);
  contactUntil[a.id] = 0;
  a.nadeBought = false;
  if (s.bomb && a.diedLastRound) {
    a.nade = -1;
    a.primaryGun = -1;
    a.sideGun = 2;
  }
  a.ctAngleIdx = -1;
  a.ctHoldUntil = 0;
  a.ctPost = undefined;
  a.ctRoamCooldown = 0;
  if (position) {
    a.x = position.x;
    a.z = position.z;
  } else if (s.bomb) {
    a.x = ((a.id % 5) - 2) * 2.5;
    a.z = (a.team === 1 ? mapInfo.tSpawn : mapInfo.ctSpawn).z;
    if (mapId === "school") {
      // CTは離れた5か所、Tは下駄箱に分かれて始まる
      const at = (a.team === 1 ? schoolInfo.tSpawns : schoolInfo.ctSpawns)[a.id % 5];
      a.x = at.x;
      a.z = at.z;
    }
  } else {
    // 距離と乱数で候補を先に順位付けし、最初に安全を確認できた地点を選ぶ。
    const living = actors.filter(b => b.id < s.count && a !== b && b.hp > 0);
    const candidates = [];
    for (const { x, z } of spawns) {
      let nearestSq = 60 * 60;
      for (const b of living) {
        nearestSq = Math.min(nearestSq, (x - b.x) ** 2 + (z - b.z) ** 2);
        if (nearestSq < 81) break;
      }
      if (nearestSq >= 81) candidates.push({ x, z, score: Math.sqrt(nearestSq) + Math.random() * 4 });
    }
    candidates.sort((u, v) => v.score - u.score);
    const spawnPoint = candidates.find(({ x, z }) => {
      const g = groundAt(x, z);
      for (const b of living) {
        const dx = x - b.x, dz = z - b.z, eye = b.y + b.eye, side = 0.32 / Math.hypot(dx, dz);
        if (clearSight(b.x, eye, b.z, dx, g + 1.6 - eye, dz) ||
            clearSight(b.x, eye, b.z, dx, g + 1.8 - eye, dz) ||
            clearSight(b.x, eye, b.z, dx + side * dz, g + 1.5 - eye, dz - side * dx) ||
            clearSight(b.x, eye, b.z, dx - side * dz, g + 1.5 - eye, dz + side * dx)) return false;
      }
      return true;
    });
    if (spawnPoint) {
      a.x = spawnPoint.x;
      a.z = spawnPoint.z;
    } else {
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
    a.chargeTicks =
    a.dead =
    a.bloom =
    a.burst =
      0;
  a.y = floorAt(a.x, a.z, 0);
  a.recoilPitch = a.recoilYaw = a.recoilTicks = a.recoilLift = 0;
  a.target = a.path = -1;
  a.aimTarget = -1;
  a.aimHead = false;
  a.sniperScopeTarget = -1;
  a.sniperScopeUntil = 0;
  a.lastNoiseSerial = noiseSerial;
  a.heardPositions = [];
  a.knownEnemies = undefined;
  a.shotClue = undefined;
  a.heardUntil = a.hitBearingUntil = 0;
  a.heardTick = a.seenTick = -Infinity;
  a.preAim = undefined;
  a.preAimUntil = a.errorYaw = a.errorPitch = 0;
  a.walkUntil = 0;
  a.pace = newPace();
  a.c4Exit = undefined;
  a.c4Check = 0;
  a.strafeUntil = a.crouchUntil = a.crouchCooldown = 0;
  a.crouchShots = a.lookPitchSpeed = 0;
  a.chargeDodgeTick = -1;
  a.strafeSide = a.id % 2 ? 1 : -1;
  a.botJumpUntil = a.botJumpCooldown = a.botJumpBlocked = 0;
  a.crateGoalX = a.crateGoalZ = NaN;
  a.crateUntil = a.crateCooldown = 0;
  a.overpeekUntil = a.overpeekCooldown = a.overpeekBlocked = 0;
  a.overpeekTarget = -1;
  resetJumpCharge(a);
  a.jumpPace = a.airSeconds = 0;
  a.landingTick = a.landingPower = 0;
  a.apexCrouch = a.apexCrouchUsed = false;
  a.runSeconds = a.runLead = 0;
  a.stance = a.stanceUntil = a.duoCooldown = a.ambushUntil = 0;
  a.stanceTarget = -1;
  a.stanceSpot = a.duo = a.ambush = a.rally = undefined;
  a.passing = undefined;
  a.fireDetour = undefined;
  a.recoveredBomb = false;
  a.navGoalX = a.navGoalZ = NaN;
  a.navStuckTicks = a.navDetourUntil = 0;
  a.goal = Math.floor(Math.random() * patrol.length);
  a.safe = s.bomb ? 0 : 128;
  if (a.sideGun < 0) a.sideGun = 2;
  a.gun = s.bomb
    ? a.primaryGun >= 0 ? a.primaryGun : a.sideGun
    : a === p ? a.primaryGun >= 0 ? a.primaryGun : a.sideGun : a.id % guns.length;
  if (!s.bomb)
    a.nade = a === p ? s.nade : Math.floor(Math.random() * nadeNames.length);
  a.nadeEquipped = false;
  a.lightOn = true;
  a.blind = a.nadeCooldown = 0;
  a.nadeSound = a.allyLoss = undefined;
  a.throwWatch = undefined;
  a.reserveNade = undefined;
  a.nadeSeen.clear();
  a.skippedDrops.clear();
  a.pickupTarget = -1;
  a.defuseDrop = undefined;
  a.bombEquipped = a.kitEquipped = false;
  a.hasKit = a.team === 2;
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
export const DRAW = 3;
const regulation = 24, halfOT = 3, fullOT = 2 * halfOT;
function blockEnd(n: number) {
  return n >= regulation && (n - regulation) % fullOT === 0;
}
function roundIncome(round: number) {
  if (round > regulation) return [0, 4000, 6000][(round - regulation - 1) % halfOT];
  return (round >= swapRound ? round - swapRound + 1 : round) * 500;
}
function resetHalf(swap: boolean) {
  if (swap) [s.t, s.ct] = [s.ct, s.t];
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (swap) a.team = 3 - a.team;
    a.cash = s.round > regulation ? 2000 : 1000;
    a.armorCost = 0;
    a.armor = 0;
    a.primaryGun = -1;
    a.sideGun = 2;
    a.nade = -1;
    a.diedLastRound = false;
  }
}
function round(duel?: Point3[]) {
  mapPings.length = 0;
  blindPlans.clear();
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
    if (s.round === swapRound) resetHalf(true);
    if (s.round > regulation && (s.round - regulation - 1) % halfOT === 0)
      resetHalf(!blockEnd(s.round - 1));
    const income = roundIncome(s.round);
    for (let i = 0; i < s.count; i++) {
      actors[i].cash += income;
      actors[i].roundStartCash = actors[i].cash;
      actors[i].roundDamage[s.round] = 0;
    }
  } else {
    s.buyTicks = 0;
  }
  s.time = 105 * 128;
  s.planted = false;
  s.doors = 0;
  setDoors(0, true);
  s.bombDrop = undefined;
  s.site = Math.floor(Math.random() * mapInfo.sites.length);
  tRound = newTRound();
  s.bombY = 0;
  s.carrier = s.bomb
    ? actors.find((a) => a.team === 1)?.id ?? -1
    : -1;
  const previousPosts = s.round > 1 ? actors.flatMap(a => a.ctPost ?? []) : [];
  if (duel) {
    // Preserve the normal network seat IDs without spawning the other actors.
    for (const [i, here] of duel.entries()) {
      const a = actors[i * 5], other = duel[1 - i];
      spawn(a, here);
      Object.assign(a, {
        team: i + 1, safe: 0, armor: 50, gun: 0, primaryGun: 0, sideGun: 2, nade: -1,
        yaw: Math.atan2(other.x - here.x, here.z - other.z), pitch: 0,
      });
    }
    return;
  }
  for (let i = 0; i < s.count; i++) spawn(actors[i]);
  if (s.bomb) {
    for (let i = 1; i < s.count; i++) if (!human(actors[i])) botBuy(actors[i]);
    // Roll once per team per round, with two standard openings for every push.
    const bots = actors.slice(0, s.count).filter(a => !human(a));
    assignCtPosts(bots.filter(a => a.team === 2), previousPosts, Math.random() < 1 / 3);
    const escorts = bots.filter(a => a.team === 1 && a.id !== s.carrier);
    if (escorts.length && Math.random() < 1 / 3)
      tRound.pusher = escorts[Math.floor(Math.random() * escorts.length)].id;
  }
}
export function start(bomb: boolean, team: number, rolls?: BotLevels[], botLoads?: string[]) {
  resetMatch(bomb, team, rolls, botLoads);
  round();
}
function resetMatch(bomb: boolean, team: number, rolls?: BotLevels[], botLoads?: string[]) {
  installBots(rolls);
  s.bomb = bomb;
  s.oneTap = false;
  duelRoute = undefined;
  s.intro = 0;
  s.count = bomb ? 10 : 8;
  s.t = s.ct = s.tick = 0;
  s.round = s.buyTicks = s.matchWinner = 0;
  s.voteMs = s.voteDeadline = s.drawVotes = 0;
  blindPlans.clear();
  s.lastAllyKiller = 0;
  s.challenge = undefined;
  s.log.length = 0;
  droppedWeapons.length = 0;
  clearNades();
  for (let i = 0; i < 10; i++) {
    const a = actors[i];
    a.team = bomb ? (i < 5 ? team : 3 - team) : i + 3;
    a.loadId = botLoads ? (i === 0 ? "" : botLoads[i - 1]) : null;
    a.hp = a.kills = a.deaths = a.damageDealt = 0;
    a.roundDamage = [];
    a.diedLastRound = false;
    a.cash = bomb ? 1000 : 0;
    a.roundStartCash = null;
    a.armorCost = 0;
    a.armor = bomb ? 0 : 50;
    a.primaryGun = bomb ? -1 : s.primary;
    a.sideGun = bomb ? 2 : s.side;
    a.nade = -1;
  }
}
let duelRoute: { corner: Point3; enemyCorner: Point3; enemySpawn: Point3; arrived: number; crossed: boolean } | undefined;
export function startOneTap([player, rival]: DuelPair) {
  resetMatch(false, 1);
  clearTracers();
  s.oneTap = true;
  s.intro = 180; // Both clients display the countdown in 60 Hz units.
  round([player.spawn, rival.spawn]);
  if (!network.active) duelRoute = {
    corner: rival.peek, enemyCorner: player.peek, enemySpawn: player.spawn, arrived: 0, crossed: false,
  };
}
const baseSpread = [0.002, 0.0, 0.02, 0.0045, 0.001, 0.001, 0.0006, 0.004, 0.0];

function clearBotScope(a: Actor) {
  a.sniperScopeTarget = -1;
  a.sniperScopeUntil = 0;
}
export function isBotScoped(a: Actor, now = s.tick) {
  return (
    a !== p &&
    a.hp > 0 &&
    !a.knifeEquipped &&
    !a.nadeEquipped &&
    !a.switchTicks &&
    !a.reload &&
    !a.blind &&
    !a.cool && !s.end && !s.matchWinner &&
    isSniper(a.gun) &&
    a.sniperScopeTarget >= 0 &&
    now >= a.sniperScopeUntil
  );
}

export function viewZoom(now = s.tick) {
  return actorZoom(viewActor(), now);
}

// 移動射撃のばらつき。速いほど急に大きくなり、わずかな動きではほとんど増えない
// 移動射撃のばらつきを武器ごとに設定する（並びは武器番号の順）
//   stillSpeed：この速さ(m/s)以下は止まっている扱い
//   curve　　　：1なら速さに比例。大きいほど低速の時が正確
//   runError　：最高速度での補正前の角度（ラジアン）。0なら移動しても増えない
export const moveErrorTuning = [
  { stillSpeed: 0.2, curve: 1.8, runError: 0.254 }, // 0 AK
  { stillSpeed: 0.1, curve: 2.1, runError: 0.284 }, // 1 AWP
  { stillSpeed: 0.8, curve: 1.4, runError: 0.236 }, // 2 Pistol
  { stillSpeed: 0.3, curve: 2.0, runError: 0.254 }, // 3 Deagle
  { stillSpeed: 0.3, curve: 1.0, runError: 0.234 }, // 4 BirdStone
  { stillSpeed: 0.9, curve: 1.4, runError: 0.191 }, // 5 M4A1
  { stillSpeed: 0.6, curve: 1.8, runError: 0.249 }, // 6 Quarten
  { stillSpeed: 0.8, curve: 1.3, runError: 0.204 }, // 7 ボークトル
  { stillSpeed: 0.2, curve: 2.0, runError: 0.264 }, // 8 Boriiik
];
export const accuracyTuning = {
  focusSeconds: 0.35,
  focusingError: 0.055,
  unscopedError: 0.115,
  boriiikUnscopedError: 0.06, // AWPより集弾するが、普通の銃よりは散る
  airborneError: 0.085,
  landingError: 0.04,
  landingSeconds: 0.16,
  // 低速域のストッピング判定を維持し、大きな移動誤差だけを緩和する。
  moveKnee: 0.02,
  moveScale: 0.38,
};
export function moveError(gun: number, speed: number) {
  const { stillSpeed, curve, runError } = moveErrorTuning[gun] ?? moveErrorTuning[0],
    t = clamp((speed - stillSpeed) / (movementTuning.runSpeed - stillSpeed), 0, 1);
  const raw = runError * t ** curve;
  return raw <= accuracyTuning.moveKnee ? raw :
    accuracyTuning.moveKnee + (raw - accuracyTuning.moveKnee) * accuracyTuning.moveScale;
}

// 表示と射撃の両方で同じサーバーtickを使う。倍率変更では数え直さない。
export function scopeBlur(a: Actor) {
  if (!isSniper(a.gun) || !actorZoom(a)) return 0;
  const ticks = Math.round(accuracyTuning.focusSeconds / dt);
  return ticks > 0 ? clamp(1 - (s.tick - a.sniperScopeUntil) / ticks, 0, 1) : 0;
}

// 通常ジャンプ（滞空約0.68秒）を強さ1とし、長い落下ほど回復に時間をかける。
export function landingImpact(a: Actor, seconds = 0) {
  const power = a.landingPower;
  if (!power) return 0;
  const age = (s.tick - a.landingTick) * dt + seconds;
  const duration = accuracyTuning.landingSeconds * power * power;
  return power * clamp(1 - age / duration, 0, 1);
}

// 射手の種類に依存しない武器の拡散。重複するペナルティは二乗和の平方根で合成する。
export function spread(a: Actor) {
  if (a.knifeEquipped) return 0;
  const scopeError = !isSniper(a.gun) ? 0 : !actorZoom(a)
    ? a.gun === BORIIIK ? accuracyTuning.boriiikUnscopedError : accuracyTuning.unscopedError :
    scopeBlur(a) > 0 ? accuracyTuning.focusingError : 0;
  return (baseSpread[a.gun] ?? 0.001) + a.bloom + Math.hypot(
    moveError(a.gun, worldSpeed(a)),
    isGrounded(a) ? landingImpact(a) * accuracyTuning.landingError : accuracyTuning.airborneError,
    scopeError,
  );
}

function botSpreadReady(a: Actor, distance: number, throughCover = false) {
  const range = botAimTuning.fullSpreadRange;
  if (distance <= range && (a.gun === 4 || throughCover)) return true;
  // 至近距離ではピントを待たずに撃つこともある。実際の弾には通常の拡散を適用する。
  if (distance <= botAimTuning.quickScopeRange && scopeBlur(a) > 0)
    return spread(a) <= accuracyTuning.focusingError;
  const level = levelOf(a, "spread");
  const limit = isSniper(a.gun) ? 0.0022 : a.gun === 2 ? 0.028 : 0.013;
  const base = baseSpread[a.gun];
  const closeLimit = level <= 6 ? limit * (1 + (6 - level) * 0.2)
    : base + (limit - base) * (1 - (level - 6) * 0.1);
  // 静止時の固有拡散は残し、移動・連射などの追加分だけ距離の二乗に反比例させる。
  const allowance = (range / Math.max(range, distance)) ** 2;
  return spread(a) <= base + (closeLimit - base) * allowance;
}

function movementSpeed(a: Actor, base: number) {
  const zoom = actorZoom(a);
  return base * (zoom === 3 ? 0.76 : zoom ? 0.46 : 1) *
    (1 - 0.48 * Math.min(1, a.tag / 28)) *
    (a.knifeEquipped ? movementTuning.knifeSpeedMultiplier : 1);
}

function playerPace(ground: boolean) {
  const k = input.keys,
    slow = ground && (k.has("ShiftLeft") || k.has("ShiftRight")),
    low = ground && (k.has("ControlLeft") || k.has("ControlRight")),
    base = low
      ? movementTuning.crouchSpeed
      : slow
        ? movementTuning.walkSpeed
        : movementTuning.runSpeed;
  const speed = movementSpeed(p, !ground && p.jumpPace ? p.jumpPace : base);
  return { speed, running: !slow && !low };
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
  // 回収・解除に向かう途中の被弾は方向だけ記憶し、視認前の射手を追尾しない。
  if ((isRecoveringBomb(b) || isRetaking(b)) && !human(b) && !explosive) {
    const from = near(b, a);
    b.hitBearing = Math.atan2(from.x - b.x, -(from.z - b.z));
    b.hitBearingUntil = s.tick + Math.ceil(Math.PI / (profileOf(b).aimRate * dt));
    b.preAimUntil = 0;
  }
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
  b.bombEquipped = b.kitEquipped = false;
  b.use = 0;
  b.dead = 320;
  for (const ally of actors) {
    if (ally.id < s.count && ally.hp > 0 && ally.team === b.team && !human(ally))
      ally.allyLoss = { kind: "loss", x: b.x, z: b.z, tick: s.tick };
  }
  b.deaths++;
  if (a !== b) a.kills++;
  if (b.nade >= 0) dropNade(b);
  b.nade = -1;
  b.chargeTicks = 0;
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
      b.knifeEquipped = b.gun < 0;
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
    s.bombY = b.y;
    s.bx = b.x;
    s.bz = b.z;
  }
  if (s.log.length === 4) s.log.shift();
  replayHooks.event?.("kill", a.id, killWeapon ?? guns[a.gun], b.id);
  s.log.push({
    killer: names[a.id],
    weapon: killWeapon ?? guns[a.gun],
    victim: names[b.id],
    head,
    ally: a.team === p.team,
    expiry: s.tick + 500,
  });
}
export function hitActor(x: number, y: number, z: number, dx: number, dy: number, dz: number, b: Actor) {
  const drop = Math.max(0, Math.min(0.53, 1.6 - b.eye));
  const c = Math.cos(b.yaw), n = Math.sin(b.yaw), ox = x - b.x, oz = z - b.z;
  const lx = ox * c + oz * n, lz = oz * c - ox * n;
  const ux = dx * c + dz * n, uz = dz * c - dx * n;
  function part(box: BodyBox) {
    return ray(lx, y - b.y + drop, lz, ux, dy, uz,
      box[0], box[1], box[2], box[3] / 2, box[4] / 2, box[5] / 2);
  }
  const head = Math.min(part(upperBody.face), part(upperBody.visor), part(upperBody.helmet));
  let body = Math.min(part(upperBody.torso), part(upperBody.vest), part(upperBody.leftArm), part(upperBody.rightArm));
  if (drop <= 0.05) {
    const half = (0.84 - drop) / 2;
    body = Math.min(body, ray(x, y, z, dx, dy, dz, b.x, b.y + half, b.z, 0.31, half, 0.28));
  } else {
    legPose(drop, b.step, Math.hypot(b.vx, b.vz)).forEach((leg, side) => {
      for (const [u, v] of [[leg.hip, leg.knee], [leg.knee, leg.foot]])
        body = Math.min(body, ray(
          lx, y - b.y, lz, ux, dy, uz,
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
    const body = network.active && human(a) ? network.pose(a, b) : b,
      from = near(body, { x: a.x, y, z: a.z });
    const hit = hitActor(from.x, from.y, from.z, dx, dy, dz, body);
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
  target: number, head: boolean, origin?: Point3) {
  const serial = ++bloodSerial;
  Object.assign(bloodHits[serial % bloodHits.length], {
    serial, tick: s.tick, target, head, dx, dy, dz,
    x: (origin?.x ?? a.x) + dx * dist, y: (origin?.y ?? a.y + a.eye) + dy * dist,
    z: (origin?.z ?? a.z) + dz * dist,
  });
}
function addImpacts(a: Actor, dx: number, dy: number, dz: number, surfaces: Surface[]) {
  for (const { dist, ...surface } of surfaces) {
    const serial = ++impactSerial,
      x = a.x + dx * dist,
      y = a.y + a.eye + dy * dist,
      z = a.z + dz * dist;
    const mark = Object.assign(impacts[serial % impacts.length], surface, { serial, tick: s.tick, x, y, z });
    if (!impactWall(mark)) mark.serial = 0;
    // 面の少し内側を削る。貫通力の高い銃ほど速く削れる
    const inward = surface.kind === 2 ? -0.08 : 0.08;
    if (carve(x + dx * inward, y + dy * inward, z + dz * inward,
        carveRadius[a.gun], penetrationPower[a.gun])) removeFloatingMarks();
  }
}
function addTracer(a: Actor, dx: number, dy: number, dz: number, dist: number, gun = a.gun, origin?: Point3) {
  const serial = ++tracerSerial,
    slot = tracers[serial % tracers.length],
    length = Math.min(Number.isFinite(dist) ? dist : 32, 32);
  slot.serial = serial;
  slot.tick = s.tick;
  slot.team = a.team;
  slot.shooter = a.id;
  slot.gun = gun;
  slot.x = origin?.x ?? a.x;
  slot.y = origin?.y ?? a.y + a.eye;
  slot.z = origin?.z ?? a.z;
  slot.endX = slot.x + dx * length;
  slot.endY = slot.y + dy * length;
  slot.endZ = slot.z + dz * length;
}
// 距離はm、角度はrad。レベル間を線形補間し、遠方での誤差の増加に上限を設ける。
export const botAimTuning = {
  novice: { base: 0.029, perMeter: 0.0009 },
  expert: { base: 0.020, perMeter: 0.00043 },
  maxDistance: 60,
  quickScopeRange: 5,
  fullSpreadRange: 5,
};
export function botAimError(distance: number, level: number) {
  const { novice, expert, maxDistance } = botAimTuning;
  const d = clamp(distance, 0, maxDistance), skill = clamp((level - 1) / (maxBotLevel - 1), 0, 1);
  return (novice.base + novice.perMeter * d) * (1 - skill) +
    (expert.base + expert.perMeter * d) * skill;
}
export function shootBot(a: Actor, distance: number, coverError = 0) {
  const limit = botAimError(distance, levelOf(a, "spread"));
  // 三角分布で中心付近に寄せる。散弾も照準のずれは一射につき一回。
  const offset = () => (Math.random() + Math.random() - 1) * limit +
    (coverError ? (Math.random() * 2 - 1) * coverError : 0);
  shoot(a, offset(), offset());
}

export function shoot(a: Actor, yawError = 0, pitchError = 0) {
  if (a.switchTicks) return;
  resetJumpCharge(a);
  const g = a.gun,
    shotgun = g === 4,
    r = spread(a),
    cone = shotgun ? shotgunCone(a) : 0,
    totals = new Map<number, { amount: number; heads: number; hits: number; direct: boolean }>(),
    shot = new Set<Nade>();
  for (let k = 0; k < (shotgun ? shotgunPellets : 1); k++) {
    let yaw = a.yaw + yawError,
      pitch = a.pitch + a.recoilLift + pitchError;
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
          Math.hypot(nx - dx * along, ny + (n.type === TURRET ? 0.25 : 0) - dy * along, nz - dz * along) <
            (n.type === TURRET ? 0.35 : 0.2)) shot.add(n);
    }
    addImpacts(a, dx, dy, dz, hit.surfaces);
    if (hit.target < 0) {
      if (mapId === "egypt" && a.y < 0 && Number.isFinite(hit.dist) &&
          strikeCryptSeal(a.x + dx * hit.dist, a.y + a.eye + dy * hit.dist, a.z + dz * hit.dist,
            carveRadius[g], penetrationPower[g])) removeFloatingMarks();
      continue;
    }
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
  sound(a, gunSound(g));
  a.ammo[g]--;
  a.reload = 0;
  a.cool = delay[g];
  if (isSniper(g) && !human(a)) clearBotScope(a);
  a.safe = 0;
  a.flash = 6;
  applyRecoil(a, g);
  const early = a.burst < 4;
  a.burst++;
  a.bloom = Math.min(
    0.14,
    a.bloom + (g === 3 ? 0.08 : g === 2 ? 0.009 : isAutomatic(g) && early ? 0.004 : 0.016),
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
    if (n.type === TURRET) {
      // 5発で破壊。AWPとBoriiikは1発。味方の弾では壊れない
      if (n.team === a.team && n.owner !== a.id) continue;
      n.vy += a.gun === 1 || a.gun === 8 ? 5 : 1;
      if (n.vy >= 5) n.dud = true;
    } else if (n.type === FLASH || n.type === REMOTE) {
      n.dud = true;
      const idx = nades.indexOf(n);
      if (idx >= 0) nades.splice(idx, 1);
    } else {
      detonate(n);
    }
  }
}
function cancelCharge(a: Actor) {
  if (a.chargeTicks && !human(a)) a.nadeEquipped = false;
  a.chargeTicks = 0;
}
function advanceCharge(a: Actor) {
  if (--a.chargeTicks > 0) {
    if (a.chargeTicks % nadeTuning.chargeBeatTicks === 0) sound(a, 7, false, a.chargeRay);
    return;
  }
  const { x, y, z, dx, dy, dz } = a.chargeRay, range = nadeTuning.chargeRange;
  finishThrow(a);
  addTracer(a, dx, dy, dz, range, -1, a.chargeRay);
  sound(a, 18 + FRAG, false, a.chargeRay);
  if (drill(x, y, z, dx, dy, dz, range)) removeFloatingMarks();
  for (let i = nades.length - 1; i >= 0; i--) {
    const n = nades[i];
    if ((n.type === REMOTE || n.type === TURRET) && ray(x, y, z, dx, dy, dz, n.x, n.y, n.z, 0.12, 0.08, 0.1) <= range)
      nades.splice(i, 1);
  }
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (!b.hp || b.safe || a.team === b.team) continue;
    // 予告中に回避した敵を過去の位置へ巻き戻さない。
    const hit = hitActor(x, y, z, dx, dy, dz, b);
    if (hit.dist > range) continue;
    addBlood(a, dx, dy, dz, hit.dist, i, false, a.chargeRay);
    damageTarget(a, b, 100, false, nadeNames[HOLE_CHARGE]);
  }
}

function throwNade(a: Actor, lob: boolean, yaw = a.yaw, pitch = a.pitch) {
  resetJumpCharge(a);
  if (a.nade === HOLE_CHARGE) {
    if (a.reload) cancelReload(a);
    a.knifeEquipped = false;
    a.nadeEquipped = true;
    a.chargeTicks = 3 * nadeTuning.chargeBeatTicks;
    a.chargeRay = {
      x: a.x, y: a.y + a.eye, z: a.z,
      dx: Math.sin(yaw) * Math.cos(pitch), dy: Math.sin(pitch), dz: -Math.cos(yaw) * Math.cos(pitch),
    };
    a.aimYaw = yaw;
    a.aimPitch = pitch;
    a.safe = 0;
    sound(a, 7);
    return;
  }
  const thrown = makeNade(a.nade, a.id, a.team, a.x, a.y + a.eye - 0.1, a.z, yaw, pitch + 0.12,
    lob ? nadeTuning.lobSpeed : nadeTuning.throwSpeed, a.vx * 0.6, a.vz * 0.6);
  nades.push(thrown);
  if (network.active && human(a) && network.launch(a, thrown)) detonate(thrown);
  sound(a, 11);
  finishThrow(a);
}
function finishThrow(a: Actor) {
  putAwayNade(a);
  a.safe = 0;
}
function flashActor(b: Actor, n: Nade) {
  const at = near(n, b), ex = at.x - n.x, ey = at.y + b.eye - n.y, ez = at.z - n.z,
    d = Math.hypot(ex, ey, ez) || 0.01;
  if (trace(n.x, n.y + 0.1, n.z, ex, ey - 0.1, ez) < 1 ||
      smokeBlocks(n.x, n.y, n.z, b.x, b.y + b.eye, b.z)) return;
  const dot = -(Math.sin(b.yaw) * Math.cos(b.pitch) * ex + Math.sin(b.pitch) * ey -
      Math.cos(b.yaw) * Math.cos(b.pitch) * ez) / d,
    seconds = (dot > 0.5 ? 3.2 : dot > -0.2 ? 1.6 : 0.3);
  b.blind = Math.max(b.blind, Math.round(seconds * 128) + (mapId === "school" ? 128 : 0));
  if (b !== p) b.target = b.aimTarget = -1;
}
// 正面100度・20m以内の見えている敵を撃つ
function updateTurret(n: Nade) {
  const owner = actors[n.owner];
  if (!owner.hp || n.age > 40 * 128) {
    n.dud = true;
    return;
  }
  if (!n.stuck || n.age < 128) return; // 設置に1秒
  const y = n.y + 0.34;
  let best: Actor | undefined, range = 20;
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (!b.hp || b.safe || b.team === n.team) continue;
    const dx = b.x - n.x, dy = b.y + b.eye * 0.7 - y, dz = b.z - n.z,
      d = Math.hypot(dx, dy, dz);
    if (d >= range || (dx * Math.sin(n.vx) - dz * Math.cos(n.vx)) < Math.hypot(dx, dz) * 0.64 ||
        trace(n.x, y, n.z, dx, dy, dz) < 1 || smokeBlocks(n.x, y, n.z, b.x, b.y + b.eye * 0.7, b.z)) continue;
    best = b;
    range = d;
  }
  if (!best) {
    n.fuse = 0;
    n.vz = n.vx;
    return;
  }
  const dx = best.x - n.x, dy = best.y + best.eye * 0.7 - y, dz = best.z - n.z;
  n.vz = Math.atan2(dx, -dz);
  n.fuse = (n.fuse ?? 0) + 1;
  if (n.fuse % 48) return; // 約0.4秒ごとに発射
  const ux = dx / range, uy = dy / range, uz = dz / range;
  addTracer(owner, ux, uy, uz, range, -1, { x: n.x, y, z: n.z });
  sound(owner, gunSound(2), false, { x: n.x, y, z: n.z });
  damageTarget(owner, best, 8, false, nadeNames[TURRET], 8, false, true);
}

function detonate(n: Nade) {
  if (n.dud) return;
  const index = nades.indexOf(n);
  if (index < 0) return;
  nades.splice(index, 1);
  addBlast(n, s.tick);
  emitSound(18 + (n.type === REMOTE ? FRAG : n.type), n.x, n.y, n.z, false);
  if (n.type === FRAG || n.type === REMOTE)
    for (const t of nades)
      if (t.type === TURRET && Math.hypot(t.x - n.x, t.y - n.y, t.z - n.z) < nadeTuning.fragRadius / 2) t.dud = true;
  const owner = actors[n.owner],
    alive = actors.filter((b) => b.id < s.count && b.hp > 0 && !b.safe);
  if (n.type === FLASH) for (const b of alive) flashActor(b, n);
  else if (n.type === FRAG || n.type === REMOTE) {
    const peak = n.type === REMOTE ? 50 : 100;
    for (const bomb of nades) {
      if (bomb.type !== REMOTE) continue;
      const at = near(n, bomb), dx = at.x - n.x, dy = at.y - n.y, dz = at.z - n.z;
      if (Math.hypot(dx, dy, dz) < 8 && trace(n.x, n.y, n.z, dx, dy, dz) >= 1)
        bomb.dud = true;
    }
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
    const fragRadius = nadeTuning.fragRadius;
    for (const b of alive) {
      const at = near(n, b), dx = at.x - n.x, dy = at.y + 0.9 - n.y, dz = at.z - n.z,
        d = Math.hypot(dx, dy, dz);
      if (n.type === FRAG && d >= fragRadius) continue;
      if (n.type === REMOTE && d >= 5) continue;
      if ((trace(n.x, n.y + 0.1, n.z, dx, dy - 0.1, dz) < 1 &&
          trace(n.x, n.y + 0.1, n.z, dx, b.y + b.eye - n.y - 0.1, dz) < 1)) continue;
      const falloffDenom = n.type === FRAG ? Math.max(fragRadius, 1) : 7;
      const amount = Math.round(d <= 1 || n.carrier?.id === b.id ? peak : (peak * (fragRadius - d)) / falloffDenom);
      if (amount) damageTarget(owner, b, amount, false, nadeNames[n.type], amount, false, true);
    }
    // ダメージを与えた後で、壁を大きく吹き飛ばす
    if (carve(n.x, n.y, n.z, 0, undefined, n.type === REMOTE ? 2 : 1)) removeFloatingMarks();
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
function triggerRemote(n: Nade) {
  resetJumpCharge(actors[n.owner]);
  n.fuse = 64;
  emitSound(16, n.x, n.y, n.z, false);
}

export function stepProjectile(n: Nade, seconds: number) {
  const explode = stepNade(n, seconds);
  if (n.type !== REMOTE || n.dud) return explode;
  if (n.carrier) {
    const c = n.carrier, b = actors[c.id];
    if (!b.hp) {
      n.carrier = undefined;
      n.stuck = false;
    } else {
      n.x = b.x + c.dx;
      n.y = b.y + c.height * bodyHeight(b);
      n.z = b.z + c.dz;
    }
  } else if (!n.stuck) {
    for (let i = 0; i < s.count; i++) {
      const b = actors[i];
      if (!b.hp || i === n.owner || n.y < b.y - 0.08 || n.y > b.y + bodyHeight(b) + 0.08) continue;
      const dx = n.x - b.x, dz = n.z - b.z, distance = Math.hypot(dx, dz);
      if (distance > actorRadius + 0.08) continue;
      const scale = (actorRadius + 0.06) / (distance || 1);
      n.carrier = { id: i, dx: dx * scale, dz: dz * scale, height: (n.y - b.y) / bodyHeight(b) };
      n.stuck = true;
      n.vx = n.vy = n.vz = 0;
      break;
    }
  }
  return false;
}

function updateNades() {
  for (let i = nades.length - 1; i >= 0; i--) {
    if (i >= nades.length) continue;
    if (nades[i].dud) {
      nades.splice(i, 1);
      continue;
    }
    const n = nades[i];
    if (stepProjectile(n, dt)) detonate(n);
    else if (n.type === TURRET) updateTurret(n);
    else if (n.type === REMOTE) {
      if (n.fuse) {
        if (--n.fuse === 0) detonate(n);
      } else if (!actors[n.owner].hp) n.dud = true;
      else if (n.stuck && !human(actors[n.owner])) triggerRemote(n);
    }
  }
  for (let i = zones.length - 1; i >= 0; i--) {
    const zone = zones[i];
    if (++zone.age >= zone.life) zones.splice(i, 1);
    else if (zone.type === MOLOTOV && zone.age % 32 === 0) {
      for (const n of nades)
        if (n.type === REMOTE && Math.hypot(n.x - zone.x, n.z - zone.z) < zone.r &&
            n.y >= zone.y - 1 && n.y <= zone.y + 2) n.dud = true;
      for (let j = 0; j < s.count; j++) {
        const b = actors[j];
        if (b.hp > 0 && Math.hypot(b.x - zone.x, b.z - zone.z) < zone.r && Math.abs(b.y - zone.y) < 1)
          damageTarget(actors[zone.owner], b, 10, false, nadeNames[MOLOTOV], 10, false, true);
      }
    }
  }
  for (let i = nades.length - 1; i >= 0; i--)
    if (nades[i].dud) nades.splice(i, 1);
}
const dodgeChance = [0.05, 0.15, 0.3, 0.5, 0.75, 0.95, 0.96, 0.97, 0.98, 0.99];
function seesPoint(a: Actor, x: number, y: number, z: number) {
  const dx = x - a.x, dy = y - a.y - a.eye, dz = z - a.z;
  return inViewCone(a, dx, dy, dz, Math.hypot(dx, dy, dz)) &&
    trace(a.x, a.y + a.eye, a.z, dx, dy, dz) >= 1 &&
    !smokeBlocks(a.x, a.y + a.eye, a.z, x, y, z);
}
function runFrom(a: Actor, x: number, z: number) {
  a.pace.urgent = s.tick;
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
// 壁越しにも見える予告線。体の幅に少し余裕を持たせ、射線に戻る前に回避する。
function dodgeCharge(a: Actor) {
  for (let i = 0; i < s.count; i++) {
    const owner = actors[i];
    if (!owner.chargeTicks || owner.team === a.team || !owner.hp) continue;
    const { x, y, z, dx, dy, dz } = owner.chargeRay;
    const height = bodyHeight(a) / 2;
    if (ray(x, y, z, dx, dy, dz, a.x, a.y + height, a.z, 0.48, height + 0.1, 0.48)
        > nadeTuning.chargeRange) continue;

    // 近い側を優先。壁や他のキャラクターが塞いでいたら逆側や斜めへ。
    const side = (a.x - x) * dz - (a.z - z) * dx;
    const normal = Math.atan2(-dx, dz) + (side < 0 ? Math.PI : 0);
    for (const distance of [0.65, 0.18]) {
      for (const turn of [0, 0.65, -0.65, Math.PI, Math.PI + 0.65, Math.PI - 0.65]) {
        const ux = Math.cos(normal + turn), uz = Math.sin(normal + turn);
        if (!actorCanMoveTo(a, a.x + ux * distance, a.z + uz * distance) ||
            !actorCanMoveTo(a, a.x + ux * distance / 2, a.z + uz * distance / 2)) continue;
        a.chargeDodgeTick = s.tick;
        a.crouchUntil = a.crouchShots = a.strafeUntil = 0;
        updateEye(a, false, 0.22);
        move(a, ux, uz, movementTuning.runSpeed);
        return true;
      }
    }
  }
  return false;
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
    if (n.type === SMOKE || (n.type === REMOTE && !n.fuse) || n.type === TURRET || n.dud) continue;
    let seen = a.nadeSeen.get(n.id);
    if (seesPoint(a, n.x, n.y, n.z)) {
      if (!seen) a.nadeSeen.set(n.id, (seen = { ticks: 0, roll: Math.random() }));
      seen.ticks++;
    }
    if (!seen) continue;
    const chance = Math.min(0.98, dodgeChance[levelOf(a, "dodge") - 1] *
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
    const explosive = n.type === FRAG || n.type === REMOTE;
    // 危険圏を一歩出ただけで元の進路へ戻ると、境界で毎フレーム反転する。
    const radius = explosive ? 8 : nadeTuning.fireRadius + 1.2;
    if (distance > radius + (a.dodgeId === n.id ? 0.8 : 0)) {
      if (a.dodgeId === n.id) a.dodgeId = -1;
      continue;
    }
    if (a.dodgeId !== n.id) {
      a.dodgeId = n.id;
      const spot = explosive ? retreatSpot(a, land) : undefined;
      a.dodgeSpot = spot && Math.hypot(spot.x - a.x, spot.z - a.z) < 5 &&
        (spot.x - a.x) * (a.x - land.x) + (spot.z - a.z) * (a.z - land.z) > 0 ? spot : undefined;
    }
    if (explosive &&
        trace(land.x, land.y + 0.1, land.z, a.x - land.x, a.y + 0.9 - land.y - 0.1, a.z - land.z) < 1 &&
        trace(land.x, land.y + 0.1, land.z, a.x - land.x, a.y + a.eye - land.y - 0.1, a.z - land.z) < 1)
      move(a, 0, 0, 0);
    else if (!a.dodgeSpot || !moveBotTo(a, a.dodgeSpot.x, a.dodgeSpot.z, movementTuning.runSpeed))
      runFrom(a, land.x, land.z);
    return true;
  }
  return false;
}
function grenadeClue(a: Actor, skill: number) {
  const now = s.tick;
  let best: GrenadeClue | undefined, score = 0;
  function consider(clue: GrenadeClue | undefined, priority: number, lifetime: number) {
    if (!clue) return;
    const age = (now - clue.tick) * dt;
    if (age < 0 || age > lifetime) return;
    const d = nadeDistance(a, clue);
    if (d < 5 || d > 25 || Math.cos(Math.atan2(clue.x - a.x, a.z - clue.z) - a.yaw) < 0.45) return;
    const value = priority - age / lifetime - d * 0.01;
    if (value > score) { best = clue; score = value; }
  }
  consider(a.nadeSound, a.nadeSound?.kind === "objective" ? 3 : 1.4, 3);
  consider(a.allyLoss, 1.1, 4);
  consider({ kind: "sighting", x: a.seenX, z: a.seenZ, tick: a.seenTick }, 1.6, 3);
  for (const seen of enemySightings[a.team] ?? []) {
    if (!seen.visible && !Number.isFinite(seen.lostAt)) continue;
    consider({ kind: "sighting", x: seen.x, z: seen.z,
      tick: seen.visible ? now : seen.lostAt / dt }, 1.5, 3);
  }
  if (best) return best;
  const elapsed = 105 - s.time * dt;
  if (s.bomb && !s.planted && elapsed >= 4 - skill * 2 && elapsed < 20)
    return openingTarget(a, now);
}

function predictiveThrow(a: Actor) {
  const now = s.tick;
  if (a.nade < FLASH || a.nade > MOLOTOV || a.switchTicks || a.reload || a.knifeSwing ||
      now < a.nadeCooldown || (now + a.id * 7) % 32 || seesThreat(a)) return;
  const skill = (levelOf(a, "prediction") - 1) / (maxBotLevel - 1);
  // 視界から一瞬消えただけなら銃を構えたまま待つ。
  if (now - a.seenTick < 64 - 32 * skill && a.nadeSound?.kind !== "objective") return;
  if (s.bomb && !s.planted && s.time > 75 * 128 && a.nadeSound?.kind !== "objective") {
    a.reserveNade ??= Math.random() < 0.32;
    if (a.reserveNade) return;
  }
  const clue = grenadeClue(a, skill);
  if (!clue) return;
  const objective = clue.kind === "objective";
  a.nadeCooldown = now + Math.round((1.8 - skill * 0.9) * 128);
  const chance = objective ? 0.85 : clue.kind === "opening" ? 0.32 : 0.45;
  if (Math.random() > chance * (0.65 + skill * 0.45)) return;
  const goal = grenadeTarget(a, clue, (now - clue.tick) * dt, skill);
  if (!goal) return;
  const type = a.nade;
  const plan = planThrow(a, goal, dt, land => actors.some(mate => {
    if (mate.id >= s.count || mate.team !== a.team || mate === a) return false;
    const prior = mate.throwWatch;
    if (prior && now - prior.tick <= 205 &&
        (nadeDistance(prior.land, land) < 5 || nadeDistance(prior, goal) < 5)) return true;
    return mate.hp > 0 && nadeDistance(mate, land) < (type === FRAG ? 6 : 3.5);
  }));
  if (!plan) return;
  const burst = now + plan.land.ticks;
  a.throwWatch = { ...goal, type, tick: now, land: plan.land, burst, until: burst + 192 };
  throwNade(a, plan.lob, plan.yaw, plan.pitch);
}

function followThrow(a: Actor, watch: ThrowWatch) {
  const remaining = watch.burst - s.tick;
  const turnAway = watch.type === FLASH && remaining > 0 && remaining <= 96;
  if (turnAway) {
    a.yaw = a.aimYaw = Math.atan2(a.x - watch.land.x, watch.land.z - a.z);
    move(a);
    return;
  }
  const hold = (s.bomb && !s.planted && a.team === 2 && a.ctPost?.arrived) ||
    (remaining > 0 && (watch.type === FRAG || watch.type === FLASH)) ||
    watch.type === MOLOTOV || nadeDistance(a, watch.land) < 4;
  if (hold) move(a);
  else moveBotTo(a, watch.x, watch.z, movementTuning.walkSpeed);
  aimToward(a, watch.land.x, watch.land.z);
}

// ボットのタレット：敵の現在地は見ず、敵の開始地点から自分の持ち場へ来る道に置く
function botTurret(a: Actor) {
  if (a.switchTicks || a.reload || a.blind || s.tick < a.nadeCooldown ||
      (s.tick + a.id) % 32 || seesThreat(a)) return;
  if (s.bomb) {
    // 守る場所に着いてから置く（CTはサイト周辺、Tは設置後の爆弾周辺かサイト周辺）
    if (a.team === 2 && s.planted) return;
    const nearPost = s.planted
      ? Math.hypot(a.x - s.bx, a.z - s.bz) < 18
      : mapInfo.sites.some(site => Math.hypot(a.x - site.x, a.z - site.z) < site.half + 10);
    if (!nearPost) return;
  }
  a.nadeCooldown = s.tick + 128;
  const from = a.team === 2 ? mapInfo.tSpawn : mapInfo.ctSpawn;
  // 敵側へ向かう経路をたどる
  const route: { x: number; z: number }[] = [];
  let at = { x: a.x, z: a.z };
  for (let i = 0; i < 40; i++) {
    const hop = next(at.x, at.z, from.x, from.z, "route");
    if (hop < 0) break;
    at = { x: px(hop), z: pz(hop) };
    route.push(at);
  }
  for (let i = 0; i < route.length; i++) {
    const goal = route[i], d = Math.hypot(goal.x - a.x, goal.z - a.z);
    if (d < 5 || d > 14) continue;
    const ahead = route[Math.min(i + 4, route.length - 1)];
    if (ahead === goal) break;
    const plan = planThrow(a, goal, dt, land => nades.some(n =>
      n.type === TURRET && n.team === a.team && Math.hypot(n.x - land.x, n.z - land.z) < 8));
    if (!plan) continue;
    const before = nades.length;
    throwNade(a, plan.lob, plan.yaw, plan.pitch);
    // 正面は経路の先（敵が来る側）へ向ける
    if (nades.length > before)
      nades[nades.length - 1].face = Math.atan2(ahead.x - plan.land.x, plan.land.z - ahead.z);
    return;
  }
}

function botThrow(a: Actor) {
  if (a.nade === TURRET) return botTurret(a);
  if (a.nade !== HOLE_CHARGE && a.nade !== REMOTE) return;
  if (a.nade < 0 || a.switchTicks || a.blind || s.tick < a.nadeCooldown ||
      (s.tick + a.id) % 32 || (a.target >= 0 && canSee(a, actors[a.target]))) return;
  const goal = guessEnemy(a, s.tick);
  if (!goal) return;
  const distance = Math.hypot(goal.x - a.x, goal.z - a.z),
    yaw = Math.atan2(goal.x - a.x, -(goal.z - a.z));
  if (a.nade === HOLE_CHARGE) {
    if (distance <= nadeTuning.chargeRange && Math.abs(angleDelta(a.yaw, yaw)) < 0.35)
      throwNade(a, false, yaw, Math.atan2(1.1 - a.eye, distance));
    return;
  }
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
  const eyeY = a.y + a.eye;
  const hit = trace(a.x, eyeY, a.z, dx, dy, dz);
  if (hit > knifeStats.range) return;
  const x = a.x + dx * hit, y = eyeY + dy * hit, z = a.z + dz * hit;
  if (y < 0) {
    if (strikeCryptSeal(x, y, z, knifeStats.wallRadius, knifeStats.wallPower)) {
      removeFloatingMarks();
      sound(a, 15);
    }
    return;
  }
  if (Math.max(Math.abs(x), Math.abs(z)) >= mapSize / 2 - 1e-5) return;
  cutWall(a, x, y, z);
}
function knifeAttack(a: Actor) {
  resetJumpCharge(a);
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
    const at = near(a, b),
      dx = at.x - a.x,
      dz = at.z - a.z,
      distance = Math.hypot(dx, dz);
    if (distance > nearest || distance < 1e-8) continue;
    const forward = (dx * fx + dz * fz) / distance;
    if (forward < knifeStats.attackCos) continue;
    const dy = at.y + b.eye * 0.55 - originY,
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
  for (const n of nades) {
    if (n.type !== REMOTE) continue;
    const dx = n.x - a.x, dy = n.y - a.y - a.eye, dz = n.z - a.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance <= knifeStats.range &&
        (dx * fx + dz * fz) * Math.cos(a.pitch) + dy * Math.sin(a.pitch) > distance * knifeStats.attackCos &&
        trace(a.x, a.y + a.eye, a.z, dx, dy, dz) >= 1) {
      nades.splice(nades.indexOf(n), 1);
      return;
    }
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
const contact = 0.002;
const diameter = actorRadius * 2;
const crouchEye = 1.07;
const bodyHeight = (a: Actor) => Math.min(standingHeight, a.eye + 0.15);
const headTop = (a: Actor) => a.y + bodyHeight(a);
const bodiesOverlap = (a: Actor, b: Actor, y = b.y) =>
  a.y < y + bodyHeight(b) - contact && y < headTop(a) - contact;
function riding(a: Actor, x: number, top: number, z: number) {
  return a.hp > 0 && !a.vy && Math.abs(a.y - top) <= contact &&
    (a.x - x) ** 2 + (a.z - z) ** 2 < diameter ** 2;
}
// A roof over any rider limits how far the entire stack can rise.
function stackCeiling(a: Actor) {
  const top = headTop(a);
  let ceiling = ceilingAt(a.x, a.z, actorRadius, top);
  for (let i = 0; i < s.count; i++) {
    const rider = actors[i];
    if (rider.y > a.y && riding(rider, a.x, top, a.z))
      ceiling = Math.min(ceiling, stackCeiling(rider) - bodyHeight(rider));
  }
  return ceiling;
}
function supportBelow(a: Actor) {
  let best: Actor | undefined;
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (b === a || b.hp <= 0 || b.y >= a.y || headTop(b) > a.y + contact ||
        (a.x - b.x) ** 2 + (a.z - b.z) ** 2 >= diameter ** 2) continue;
    if (!best || headTop(b) > headTop(best)) best = b;
  }
  return best;
}
function actorFloor(a: Actor) {
  const floor = floorAt(a.x, a.z, a.y);
  const below = supportBelow(a);
  return below ? Math.max(floor, headTop(below)) : floor;
}
// Input velocity is relative to the platform. Accuracy uses the entire stack's velocity.
function worldSpeed(a: Actor) {
  let vx = a.vx, vz = a.vz, lift = 0;
  while (!a.vy) {
    const b = supportBelow(a);
    if (!b || a.y - headTop(b) > contact) break;
    vx += b.vx;
    vz += b.vz;
    lift = b.vy;
    a = b;
  }
  return Math.hypot(vx, lift, vz);
}
function carryRiders(base: Actor, x: number, top: number, z: number) {
  if (predicting || (x === base.x && z === base.z && top === headTop(base))) return;
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (a === base || !riding(a, x, top, z)) continue;
    const oldX = a.x, oldZ = a.z, oldTop = headTop(a);
    const nx = a.x + (base.x - x), nz = a.z + (base.z - z), y = headTop(base);
    if (!canMoveTo(nx, nz, y, bodyHeight(a))) continue;
    a.x = nx;
    a.z = nz;
    a.y = Math.max(y, floorAt(nx, nz, y));
    carryRiders(a, oldX, oldTop, oldZ);
  }
}
function isGrounded(a: Actor, floor = actorFloor(a)) {
  return a.y <= floor + contact && a.vy <= 0;
}
// 空中では移動入力をワールド座標に直し、視点を変えても慣性を保つ。
function airVelocity(a: Actor, x: number, z: number, seconds: number) {
  const speed = movementSpeed(a, a.jumpPace || movementTuning.runSpeed);
  const length = Math.hypot(x, z), scale = speed / (length || 1);
  // オンラインではプレイヤーが毎秒120回、ボットが128回更新される。
  const step = network.active ? tickMs / 2000 : physicsDt;
  const gain = superJumping(a) && !a.airSeconds ? 1
    : seconds === step ? movementTuning.airControlGain
    : 1 - (1 - movementTuning.airControlGain) ** (seconds / step);
  const vx = a.vx + (x * scale - a.vx) * gain;
  const vz = a.vz + (z * scale - a.vz) * gain;
  const limit = a.jumpPace ? speed : Math.max(speed, Math.hypot(a.vx, a.vz));
  const factor = Math.min(1, limit / (Math.hypot(vx, vz) || 1));
  return { vx: vx * factor, vz: vz * factor, running: false };
}

function playerVelocity(yaw: number, ground: boolean, commit: boolean, dt = physicsDt) {
  const c = Math.cos(yaw), d = Math.sin(yaw),
    side = axis(p.vx * c + p.vz * d, "KeyD", "KeyA"),
    front = axis(p.vx * d - p.vz * c, "KeyW", "KeyS");
  if (commit) input.taps.clear();
  if (!ground) return airVelocity(p, side.dir * c + front.dir * d, side.dir * d - front.dir * c, dt);
  const { speed, running } = playerPace(ground),
    scale = speed / (Math.hypot(side.dir, front.dir) || 1);
  function accelerate({ v, dir }: typeof side) {
    const target = dir * scale;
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
    running: running && !!(side.dir || front.dir),
  };
}

function botCrouching(a: Actor) {
  return a.chargingPeek || a.crouchShots > 0 || s.tick < a.crouchUntil || holdingCrouchPin(a);
}
function updateEye(a: Actor, low: boolean, rate: number) {
  const floor = actorFloor(a);
  const top = headTop(a);
  const grounded = isGrounded(a, floor);
  if (!grounded) rate = 0.24;
  const next = a.eye + ((low ? crouchEye : 1.6) - a.eye) * rate;
  if (next === a.eye) return;
  if (!grounded) {
    // 空中では頭を基準に脚を曲げ伸ばしし、足が床に届いたらそこで止める。
    const head = a.y + a.eye;
    a.y = Math.max(floor, head - next);
    a.eye = head - a.y;
    carryRiders(a, a.x, top, a.z);
    return;
  }
  const ceiling = next > a.eye ? stackCeiling(a) : Infinity;
  a.eye = Math.min(next, ceiling - a.y - 0.15);
  carryRiders(a, a.x, top, a.z);
}

function actorCanMoveTo(a: Actor, x: number, z: number) {
  if (!canMoveTo(x, z, a.y, bodyHeight(a))) return false;
  const minimum = actorRadius * 2;
  for (const other of actors) {
    if (other === a || other.id >= s.count || other.hp <= 0 ||
        !bodiesOverlap(a, other)) continue;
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
  const floor = actorFloor(p);
  const launching = input.jump && p.y === floor && p.vy === 0 &&
    (jumpDeadline === Infinity || performance.now() <= jumpDeadline);
  const grounded = !launching && isGrounded(p, floor);
  const dt = network.active ? tickMs / 2000 : physicsDt;
  const { vx, vz } = playerVelocity(yaw, grounded, false, dt);
  let x = p.x, z = p.z;
  if (actorCanMoveTo(p, x + vx * dt, z)) x += vx * seconds;
  if (actorCanMoveTo(p, x, z + vz * dt)) z += vz * seconds;
  const vy = launching ? jumpSpeed(p) : p.vy;
  const headroom = vy > 0 ? ceilingAt(x, z, actorRadius, p.y + bodyHeight(p)) - bodyHeight(p) : Infinity;
  // 斜面では移動先の地面に合わせる（段差から落ちる時はそのまま）
  const under = grounded ? floorAt(x, z, p.y) : p.y;
  const y = grounded ? (Math.abs(under - p.y) <= 0.22 ? under : p.y) : clamp(p.y + (vy - 18 * dt) * seconds, floor, headroom);
  return { x, y, z };
}
function cautiousPace(a: Actor, ux: number, uz: number): Pace {
  const now = s.tick, pace = a.pace, skill = profileOf(a).walk;
  if (now >= pace.nextCheck) {
    pace.terrain = approachRisk(a, ux, uz);
    pace.nextCheck = now + Math.round(22 - 14 * skill);
  }
  const sound = pace.sound;
  const heard = sound ? clueRisk(a, ux, uz, sound, (now - sound.tick) * dt,
    sound.gun ? 3.5 : 2.6) * (sound.gun ? 1.25 : 1.1) : 0;
  let sight = clueRisk(a, ux, uz, { x: a.seenX, z: a.seenZ }, (now - a.seenTick) * dt, 4);
  for (const seen of enemySightings[a.team] ?? []) {
    if (!seen.visible && !Number.isFinite(seen.lostAt)) continue;
    sight = Math.max(sight, clueRisk(a, ux, uz, seen, seen.visible ? 0 : now * dt - seen.lostAt, 4));
  }
  let situation = 0;
  if (s.bomb) {
    let allies = 0, opponents = 0, lost = 0;
    for (let i = 0; i < s.count; i++) {
      const b = actors[i];
      if (b.team !== a.team) {
        if (b.hp > 0) opponents++;
      } else if (b.hp > 0) allies++;
      else lost++;
    }
    const elapsed = 105 - s.time * dt;
    situation = (s.planted ? 0.35 : elapsed < 5 ? -0.5 : Math.min(0.27, elapsed * 0.004)) +
      Math.min(0.25, lost * 0.035 + Math.max(0, opponents - allies) * 0.055);
  }
  const score = pace.terrain + situation + Math.max(heard, sight) + 0.25 * Math.min(heard, sight);
  const threshold = 0.91 - skill * 0.39;
  if (score >= threshold || heard > 0.48 || sight > 0.55) a.walkUntil = Math.max(a.walkUntil, now + 24);
  if (score > threshold + 0.96) return "slow";
  return now < a.walkUntil ? "walk" : "run";
}

// 同調で減速した結果を次の同調の根拠にすると、二人が永久に歩き続ける。
// 本人の判断で減速した時刻だけを伝え、同調だけでは期限を更新しない。
function matchNearbyPace(a: Actor, mode: Pace): Pace {
  if (!s.bomb || mode === "slow") return mode;
  let matched = -10;
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (b === a || b.team !== a.team || !b.hp || b.vy !== 0 || Math.abs(b.y - a.y) > 1.5 ||
        Math.hypot(b.x - a.x, b.z - a.z) > syncRadius) continue;
    if (human(b)) {
      const speed = Math.hypot(b.vx, b.vz);
      if (speed < 0.1) mode = "slow";
      if (speed <= movementTuning.walkSpeed * (b.knifeEquipped ? movementTuning.knifeSpeedMultiplier : 1) + 1e-6)
        matched = s.tick;
    } else {
      if (b.pace.tick < 0 && !b.use && !b.blind) continue;
      if (b.use || b.blind || b.pace.solo === "stop") mode = "slow";
      if (b.pace.solo !== "run" || b.use || b.blind) matched = s.tick;
      else if (b.pace.mode !== "run") matched = Math.max(matched, b.pace.syncTick);
    }
  }
  a.pace.syncTick = matched;
  return mode === "run" && s.tick - matched <= 5 ? "walk" : mode;
}

// Only use a reported location that the next step actually exposes.
function confirmedOpening(a: Actor, ux: number, uz: number) {
  const now = s.tick * dt;
  for (let i = 0; i < s.count; i++) {
    if (!actors[i].hp || actors[i].team === a.team) continue;
    const seen = enemySightings[a.team][i], heard = a.heardPositions[i];
    const clue = !seen.visible && heard && heard.until > s.tick && heard.tick * dt > seen.lostAt
      ? heard : seen.visible || sightingOpacity(seen.lostAt, now) ? seen : undefined;
    if (!clue || (clue.x - a.x) * ux + (near(a, clue).z - a.z) * uz < 0) continue;
    const point = openingAhead(a, ux, uz, clue);
    if (point) return point;
  }
}

function cornerPace(a: Actor, ux: number, uz: number): Pace | undefined {
  const pace = a.pace, now = s.tick;
  let confirmed: Point3 | undefined;
  if (!pace.peek && now >= pace.nextPeek) {
    pace.nextPeek = now + 8;
    if (!actors.some((b, i) => i < s.count && b.hp > 0 && b.team !== a.team)) return;
    const tracks = a.knownEnemies;
    confirmed = confirmedOpening(a, ux, uz);
    const point = confirmed ?? (tracks
      ? openingAhead(a, ux, uz, undefined, p => inKnownArea(tracks, p))
      : openingAhead(a, ux, uz, a.shotClue));
    if (point) pace.peek = { ...point, ux, uz, until: 0 };
  }
  const peek = pace.peek;
  if (!peek) return;
  const quiet = footstepTuning.quietSeconds;
  if (ux * peek.ux + uz * peek.uz < 0.7 || hasLineOfSight(a, peek.x, peek.y + 1.5, peek.z) ||
      (peek.until && (now >= peek.until || a.runSeconds + dt + 1e-8 >= quiet))) {
    pace.peek = undefined;
    pace.nextPeek = now + 12;
    a.walkUntil = Math.max(a.walkUntil, now + 96);
    if (!a.shotClue && !a.knownEnemies) {
      a.preAim = peek;
      a.preAimUntil = now + 40;
    }
    return "walk";
  }
  if (!peek.until) {
    // 歩行でも走行時間は蓄積する。足音の判定を変えず、必要なら壁の手前で静止する。
    const ticks = Math.min(Math.ceil(1.5 / movementTuning.runSpeed / dt), Math.ceil(quiet / dt) - 1);
    if (ticks < 1) {
      pace.peek = undefined;
      return "walk";
    }
    if (a.runSeconds + ticks * dt + 1e-8 >= quiet) return "stop";
    peek.until = now + ticks;
    if (!a.safe && !a.reload && isGrounded(a) && (confirmed ?? confirmedOpening(a, ux, uz))) {
      if (Math.random() < 1 / 3) launchJump(a, botJumpPace(a));
      else if (Math.random() < 1 / 4) {
        a.chargingPeek = true;
        a.jumpCharge = 0;
        return "stop";
      }
    }
  }
  return "run";
}

function botSpeed(a: Actor, x: number, z: number, requested: number) {
  const pace = a.pace, length = Math.hypot(x, z);
  pace.tick = s.tick;
  if (holdingCrouchPin(a) && !a.c4Exit && !s.end && a.chargeDodgeTick !== s.tick) {
    pace.peek = undefined;
    pace.solo = pace.mode = "stop";
    return 0;
  }
  if (a.chargingPeek) {
    const peek = pace.peek;
    if (!requested || !length || !peek || x * peek.ux + z * peek.uz < length * 0.7 ||
        a.blind || a.tag || pace.urgent === s.tick || !isGrounded(a)) {
      resetJumpCharge(a);
    } else if (a.jumpCharge < 2) {
      pace.solo = pace.mode = "stop";
      return 0;
    } else {
      launchJump(a, movementTuning.crouchSpeed);
      pace.peek = undefined;
      pace.solo = pace.mode = "run";
      return movementTuning.runSpeed;
    }
  }
  if (!requested || !length) {
    pace.peek = undefined;
    pace.solo = pace.mode = "stop";
    return 0;
  }
  if (a.c4Exit || pace.contact === s.tick || a.tag || a.flash || s.tick < a.strafeUntil ||
      a.ctPost?.sprintTick === s.tick || a.rally?.plan.defuser !== undefined ||
      (a.team === 2 && attackersEliminated())) {
    pace.peek = undefined;
    pace.quietRestart = false;
    pace.solo = pace.mode = "run";
    return movementTuning.runSpeed;
  }
  const urgent = pace.urgent === s.tick || a.chargeDodgeTick === s.tick || s.end ||
    a.botJumpUntil > s.tick || a.apexCrouch || a.apexCrouchUsed;
  if (urgent || (a.vy && !pace.peek?.until) || a.knifeSwing || a.passing?.tick === s.tick || botCrouching(a) || a.eye < 1.3) {
    pace.peek = undefined;
  } else {
    const peek = cornerPace(a, x / length, z / length);
    if (peek) {
      pace.solo = pace.mode = peek;
      return peek === "run" ? movementTuning.runSpeed : peek === "walk" ? movementTuning.walkSpeed : 0;
    }
  }
  let mode: Pace = urgent ? "run" : cautiousPace(a, x / length, z / length);
  if (botCrouching(a) || a.eye < 1.3) mode = "slow";
  else if (requested <= movementTuning.walkSpeed && mode === "run") mode = "walk";
  pace.solo = mode;
  pace.mode = matchNearbyPace(a, mode);
  // 歩行中も走行時間が蓄積する。通常の走り直しだけ、最初の一歩が鳴らないよう静止して回復する。
  if (pace.mode !== "run") pace.quietRestart = true;
  else if (!urgent && pace.quietRestart &&
      a.runSeconds + footstepTuning.stepDistance / movementTuning.runSpeed >= footstepTuning.quietSeconds) {
    pace.mode = "stop";
    return 0;
  } else {
    pace.quietRestart = false;
  }
  return pace.mode === "slow" ? slowSpeed : pace.mode === "walk" ? movementTuning.walkSpeed :
    urgent ? requested : movementTuning.runSpeed;
}

function move(a: Actor, x = 0, z = 0, v = 0, dt = physicsDt) {
  // 経路探索が別の行動に切り替わっても、同じティックで二度落下・加速させない。
  if (a !== p && a.airSeconds && a.pace.tick === s.tick) return;
  const oldX = a.x, oldZ = a.z, oldTop = headTop(a);
  const ground = actorFloor(a);
  let grounded = isGrounded(a, ground);
  let running = false;
  if (a === p) {
    ({ vx: a.vx, vz: a.vz, running } = playerVelocity(a.yaw, grounded, true, dt));
  } else {
    if (v && zones.length && a.target < 0 && s.tick >= a.strafeUntil) {
      const safe = skirtFire(a, x, z);
      if (safe) {
        x = safe.x;
        z = safe.z;
        a.passing = undefined;
      }
    }
    v = botSpeed(a, x, z, v);
    // ピーク判定でこのフレームに踏み切ることがある。
    grounded = isGrounded(a, ground);
    if (!grounded) {
      // プレイヤーと同じく、視線を基準にしたWASDの8方向か無入力を選ぶ。
      const step = Math.PI / 4;
      const angle = a.yaw + Math.round((Math.atan2(x, -z) - a.yaw) / step) * step;
      const active = v && (x || z);
      ({ vx: a.vx, vz: a.vz, running } = airVelocity(a,
        active ? Math.sin(angle) : 0, active ? -Math.cos(angle) : 0, dt));
    } else {
      running = v > movementTuning.walkSpeed;
      const scale = (v * (1 - 0.48 * Math.min(1, a.tag / 28))) / (Math.hypot(x, z) || 1);
      a.vx = x * scale;
      a.vz = z * scale;
    }
  }
  if (Math.hypot(a.vx, a.vz) < 1e-8) a.vx = a.vz = 0;
  const nx = a.x + a.vx * dt,
    nz = a.z + a.vz * dt;
  // A combat step must stop at an obstacle instead of sliding toward the enemy.
  const canMoveX = actorCanMoveTo(a, nx, a.z),
    canMoveZ = actorCanMoveTo(a, canMoveX ? nx : a.x, nz);
  if (grounded && a !== p && s.tick < a.strafeUntil && (!canMoveX || !canMoveZ)) {
    a.vx = a.vz = 0;
    a.strafeUntil = s.tick;
  } else {
    if (canMoveX) a.x = nx;
    else a.vx = 0;
    if (canMoveZ) a.z = nz;
    else a.vz = 0;
  }
  // 階段の踊り場を越えたら隣の帯へ（積み重ねた校舎の中では同じ場所）
  const climbed = mapId === "school" ? climb(a) : 0;
  // 寄り道先や立ち往生の記録は元の階の座標なので、階が移ったら捨てる
  if (climbed) a.navDetourUntil = a.navStuckTicks = 0;
  const floor = actorFloor(a);
  if (grounded && a.vy <= 0 && Math.abs(ground - (climbed ? climbed * FLOOR : 0) - floor) <= 0.22) {
    a.y = floor;
    a.vy = 0;
    a.apexCrouch = false;
    a.apexCrouchUsed = false;
    // 歩幅を進めるのは地面を移動した区間だけ。空中から床に達した瞬間は着地音で扱う。
    updateFootsteps(a, running, floor, dt);
  }
  else {
    if (a.apexCrouch && a.vy >= 0.8 && a.vy <= 1.55) {
      a.apexCrouch = false;
      a.apexCrouchUsed = true;
    }
    a.airSeconds += dt;
    a.vy -= 18 * dt;
    const ceiling = a.vy > 0 ? stackCeiling(a) : Infinity;
    a.y += a.vy * dt;
    if (a.y + bodyHeight(a) > ceiling) {
      a.y = ceiling - bodyHeight(a);
      a.vy = 0;
    }
    if (a.y <= floor) {
      if (a.airSeconds > 0.65 + 1e-6 && a.vy < -3)
        sound(a, 10);
      a.vy = 0;
      a.y = floor;
      a.apexCrouch = false;
      a.apexCrouchUsed = false;
    }
  }
  if (a.y === floor && a.vy === 0) {
    // 接地した瞬間だけ記録する。階段や微小な段差では揺らさない。
    if (a.airSeconds > 0.1) {
      a.landingTick = s.tick;
      a.landingPower = Math.min(2, (a.airSeconds - 0.1) / 0.58);
    }
    a.jumpPace = a.airSeconds = 0;
    chargeJump(a, a === p ? input.keys.has("ControlLeft") || input.keys.has("ControlRight") : botCrouching(a), dt);
  } else resetJumpCharge(a);
  carryRiders(a, oldX, oldTop, oldZ);
}

function updateFootsteps(a: Actor, running: boolean, floor: number, seconds: number) {
  const pace = Math.hypot(a.vx, a.vz);
  const { stepDistance, quietSeconds, quietLead } = footstepTuning;
  const { walkSpeed, runSpeed, knifeSpeedMultiplier } = movementTuning;
  const walk = walkSpeed * (a.knifeEquipped ? knifeSpeedMultiplier : 1);
  const excess = pace - walk;

  // 走っている間は蓄積を増やし、止まっている間（pace <= 1e-8）だけ回復させる。
  // 歩いている間（pace > 1e-8 かつ !running）は rate = 0 にして回復しない。
  let rate = 0;
  if (pace > 1e-1) {
    rate = 1;
  } else if (pace <= 1e-1) {
    rate = -8;
  }

  a.runSeconds = clamp(a.runSeconds + rate * seconds, 0, quietSeconds);
  if (excess > 0) {
    a.runLead = clamp(a.runLead + excess * seconds, 0, quietLead);
  }

  // 無音中も脚の位相を進める。
  a.step += pace * seconds;
  if (a.step >= 2 * stepDistance) a.step -= stepDistance;

  // BOTは走る指示でも被弾や壁で歩行速度以下になれば足音を出さない。
  if (!human(a) && excess <= 1e-6) return;
  if (
    a.runSeconds + 1e-8 >= quietSeconds &&
    a.runLead >= quietLead &&
    a.step >= stepDistance &&
    running
  ) {
    sound(a, mapId !== "school" && floor > 0 ? 15 : 4);
    a.step = 0;

    // 走り→歩き（減速中）で鳴った場合は、その1回で打ち切る
    if (!running || excess <= 1e-8) {
      a.runSeconds = 0;
      a.runLead = 0;
    }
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
        const at = near(a, b);
        if (b.hp <= 0 || !bodiesOverlap(a, b, at.y)) continue;
        let dx = a.x - at.x,
          dz = a.z - at.z,
          distance = Math.hypot(dx, dz);
        if (distance >= minimum) continue;
        const ax = a.x, az = a.z, bx = b.x, bz = b.z;
        if (distance < 1e-5) {
          dx = a.id % 2 ? 1 : -1;
          dz = 0;
          distance = 0;
        }
        const push = minimum - distance,
          nx = dx / (distance || 1),
          nz = dz / (distance || 1),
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
        carryRiders(a, ax, headTop(a), az);
        carryRiders(b, bx, headTop(b), bz);
      }
    }
  }
}
function findBotTakeoff(a: Actor, goalX: number, goalZ: number) {
  const ground = actorFloor(a),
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
      isGrounded(a) && a.vy === 0) a.botJumpBlocked++;
  else a.botJumpBlocked = 0;
  if (a.botJumpBlocked >= 3 || s.tick >= a.botJumpUntil ||
      (s.tick > a.botJumpCooldown - 200 + 8 && a.vy === 0)) {
    a.botJumpUntil = 0;
    a.botJumpBlocked = 0;
    a.apexCrouch = false;
    // 目標の段に着地したら、縁から目的地までの移動を続ける。
    return a.vy === 0 && a.y === floorAt(a.botJumpTargetX, a.botJumpTargetZ);
  }
  return true;
}
// ボットも同じ制限。ジャンプする直前のしゃがみ・歩きを引き継ぐ
function botJumpPace(a: Actor) {
  if (botCrouching(a) || a.pace.mode === "slow") return movementTuning.crouchSpeed;
  if (a.pace.mode === "walk") return movementTuning.walkSpeed;
  const speed = Math.hypot(a.vx, a.vz) / (1 - 0.48 * Math.min(1, a.tag / 28));
  return speed > 0.1 && speed <= movementTuning.walkSpeed + 0.05 ? movementTuning.walkSpeed : 0;
}
function startCrouchJump(a: Actor) {
  launchJump(a, botJumpPace(a), true);
}
// 経路上の石段や低い木箱は、目的地が箱の先でも通常のジャンプしゃがみで越える。
function crossJumpStep(a: Actor, dx: number, dz: number, speed: number) {
  if (mapId !== "okinawa" && mapId !== "egypt") return false;
  const distance = Math.hypot(dx, dz);
  if (!distance) return false;
  const step = Math.min(0.5 / distance, 1);
  const x = a.x + dx * step, z = a.z + dz * step;
  if (mapId === "okinawa" && !touchesLowCrate(x, z) && !touchesLowCrate(a.x, a.z)) return false;
  const top = topAt(x, z, actorRadius);
  const rise = top - a.y;
  if (mapId === "egypt" && !a.apexCrouch && !a.apexCrouchUsed && (rise <= 0.22 || a.vy !== 0)) return false;
  const floor = actorFloor(a);
  if (top - floor > botJumpTuning.maxRise || !canMoveTo(x, z, top, crouchEye + 0.15)) return false;
  if (rise > 0.22 && a.vy === 0 && a.y === floor) startCrouchJump(a);
  // 海の家の床下は高さ2.4m。箱から降りるまでは頭を上げない。
  if (a.apexCrouch || a.apexCrouchUsed || !canMoveTo(x, z, a.y))
    a.crouchUntil = Math.max(a.crouchUntil, s.tick + 2);
  a.navStuckTicks = a.navDetourUntil = 0;
  move(a, dx, dz, speed);
  return true;
}
// 炎から退避した直後に同じ経路で戻ると、後続も境界で足止めされる。
// 炎に向かう成分だけを取り除き、縁に沿って安全な側へ進む。
function skirtFire(a: Actor, ux: number, uz: number) {
  for (const fire of zones) {
    if (fire.type !== MOLOTOV || Math.abs(floorAt(a.x, a.z, a.y) - fire.y) >= 1) continue;
    const dx = fire.x - a.x, dz = fire.z - a.z;
    const distance = Math.hypot(dx, dz);
    if (!distance || distance >= fire.r + 0.65) continue;
    const detour = a.fireDetour;
    const continuing = detour?.x === fire.x && detour.z === fire.z;
    if (dx * ux + dz * uz <= 0) continue;
    const side = continuing ? detour.side : dx * uz - dz * ux < 0 ? -1 : 1;
    for (const sign of [side, -side]) {
      const x = -dz * sign / distance, z = dx * sign / distance;
      if (!canMoveTo(a.x + x * 0.2, a.z + z * 0.2, a.y, bodyHeight(a))) continue;
      a.fireDetour = { x: fire.x, z: fire.z, side: sign };
      return { x, z };
    }
    return { x: 0, z: 0 };
  }
  a.fireDetour = undefined;
}

// 中学校の坂は一人幅。対向する味方がいるときは、入口の脇で出口を空ける。
function schoolStairMove(a: Actor, x: number, z: number, speed: number) {
  const here = inStair(a.x, a.z, true);
  if (!here) return false;
  const { s: stair, k, u, v } = here;
  if (v >= 8) {
    const lane = k === stair.k ? 0.5 : 2.5;
    if (Math.abs(u + x - lane) > 0.4 || v + z >= 9) return false;
    const opposing = actors.some(b => {
      if (b === a || b.id >= s.count || !b.hp || b.team !== a.team) return false;
      const other = inStair(b.x, b.z);
      if (other?.s !== stair) return false;
      if (other.v < 4) return k === stair.k ? b.vx < 0 : b.vx > 0;
      return other.k === k ? b.vz > 0 : b.vz <= 0;
    });
    if (!opposing) return false;
    x = 1.5 - u;
    z = 8.6 - v;
    if (Math.hypot(x, z) < 0.06) speed = 0;
  }
  a.passing = undefined;
  a.navStuckTicks = a.navDetourUntil = 0;
  move(a, x, z, speed);
  return true;
}

// 通常経路・階段・爆弾回収で共通。先に横へ避けた側がすれ違うまで担当する。
function moveAlongRoute(a: Actor, x: number, z: number, speed: number) {
  const length = Math.hypot(x, z);
  if (!length || a.vy !== 0) return move(a, x, z, speed);
  if (mapId === "school" && schoolStairMove(a, x, z, speed)) return;
  let ux = x / length, uz = z / length;
  const clearance = actorRadius * 2 + 0.08;
  const pass = a.passing;
  let blocker: Actor | undefined;
  // マス境界で中継点が切り替わっても、すれ違うまでは同じ相手と進行軸を使う。
  if (pass && pass.tick >= s.tick - 1) {
    const b = actors[pass.id];
    const dx = b.x - a.x, dz = b.z - a.z;
    if (b.hp > 0 && b.id < s.count && bodiesOverlap(a, b) &&
        dx * pass.ux + dz * pass.uz > 0 && Math.hypot(dx, dz) < 1.9) {
      ux = pass.ux;
      uz = pass.uz;
      if (Math.abs(dx * uz - dz * ux) < clearance) blocker = b;
      else if (actorCanMoveTo(a, a.x + ux * 0.1, a.z + uz * 0.1)) {
        pass.tick = s.tick;
        return move(a, ux, uz, speed);
      }
    }
  }
  let nearest = 1.45;
  if (!blocker) for (const b of actors) {
    if (b === a || b.id >= s.count || b.hp <= 0 || b.team !== a.team ||
        !bodiesOverlap(a, b)) continue;
    const dx = b.x - a.x, dz = b.z - a.z;
    const ahead = dx * ux + dz * uz;
    if (ahead <= 0 || ahead > Math.min(length + clearance, nearest) ||
        Math.abs(dx * uz - dz * ux) >= clearance) continue;
    if (b.passing?.id === a.id && b.passing.tick >= s.tick - 1 && !b.passing.shared) continue;
    if (b.vx * ux + b.vz * uz >= speed - 0.1 && ahead > clearance) continue;
    blocker = b;
    nearest = ahead;
  }
  if (!blocker) return move(a, x, z, speed);

  const dx = blocker.x - a.x, dz = blocker.z - a.z;
  const offset = dx * uz - dz * ux;
  const continuing = pass?.id === blocker.id && pass.tick >= s.tick - 1;
  const preferred = continuing ? pass.side : offset < -0.025 ? -1 : 1;
  // 片方だけで幅を確保できない狭い通路では、双方が少しずつ端へ寄る。
  for (const shared of continuing && pass.shared ? [true, false] : [false, true]) {
    for (const side of [preferred, -preferred]) {
      if (shared && side * offset < -0.02) continue;
      // 相手側を横切る場合は接線に沿って回り込む。
      const tangent = offset * side < 0;
      const gap = Math.hypot(dx, dz);
      const sx = (tangent ? -dz / gap : -uz) * side;
      const sz = (tangent ? dx / gap : ux) * side;
      const step = (continuing && a.pace.mode === "slow" ? slowSpeed : speed) * physicsDt;
      const reach = shared ? step : Math.max(step, clearance - offset * side);
      if (![step, reach / 2, reach].every(d => {
        const tx = a.x + sx * d, tz = a.z + sz * d;
        return actorCanMoveTo(a, tx, tz) && Math.abs(floorAt(tx, tz, a.y) - a.y) <= 0.22;
      })) continue;
      a.passing = { id: blocker.id, side, tick: s.tick, ux, uz, shared };
      return move(a, sx, sz, speed);
    }
  }
  move(a, x, z, speed);
}

function moveBotTo(a: Actor, goalX: number, goalZ: number, speed: number,
  deployment?: "ctHold" | "tSpawn" | "flank" | "ping" | "escape", goalY?: number) {
  const bombGoal = s.bomb && s.carrier < 0 && goalX === s.bx && goalZ === s.bz;
  const stair = verandaStep(a.x, a.z, a.y, goalX, goalZ, goalY ?? (bombGoal ? s.bombY : 0));
  if (stair?.direct) {
    a.botJumpUntil = a.navStuckTicks = a.navDetourUntil = 0;
    const dx = stair.x - a.x,
      dz = stair.z - a.z;
    if (Math.hypot(dx, dz) < 0.12) move(a, 0, 0, 0);
    else if (mapId !== "egypt" || a.y < 0 || !crossJumpStep(a, dx, dz, speed)) moveAlongRoute(a, dx, dz, speed);
    return true;
  }
  if (stair) {
    goalX = stair.x;
    goalZ = stair.z;
  }
  const retrievingBomb = isRecoveringBomb(a) &&
    Math.hypot(goalX - s.bx, goalZ - s.bz) < 0.6;
  const approachingPlantedBomb = s.bomb && s.planted && a.team === 2 &&
    Math.hypot(goalX - s.bx, goalZ - s.bz) < 0.6;
  const directBombTarget = retrievingBomb || approachingPlantedBomb;
  const objectiveRoute = !!deployment || directBombTarget || a.rally?.plan.defuser !== undefined ||
    (mapId === "okinawa" && (!!a.rally || (a.team === 2 && attackersEliminated())));
  const distToBomb = s.bomb ? Math.hypot(s.bx - a.x, s.bz - a.z) : Infinity;

  if (!Number.isFinite(a.navGoalX) ||
      Math.hypot(goalX - a.navGoalX, goalZ - a.navGoalZ) > 0.75) {
    a.navGoalX = goalX;
    a.navGoalZ = goalZ;
    a.passing = undefined;
    a.navStuckTicks = a.navDetourUntil = 0;
  }

  // ① 近くの乗れる木箱へ寄り道してジャンプで乗る判定（スパイク回収・解除接近中は寄り道しない）
  if (!objectiveRoute && s.tick < a.crateUntil && Number.isFinite(a.crateGoalX)) {
    const distCrate = Math.hypot(a.crateGoalX - a.x, a.crateGoalZ - a.z);
    if (distCrate < 0.45 && floorAt(a.x, a.z, a.y) - groundAt(a.x, a.z) > 0.15) {
      // Hold the elevated angle briefly before continuing along the route.
      a.crateUntil = Math.min(a.crateUntil, s.tick + levelOf(a, "position") * 8);
      move(a);
      return true;
    } else {
      goalX = a.crateGoalX;
      goalZ = a.crateGoalZ;
    }
  } else if (
    !objectiveRoute &&
    s.tick >= a.crateCooldown && s.tick >= a.botJumpCooldown &&
    a.botJumpUntil <= s.tick &&
    isGrounded(a)
  ) {
    const threat = a.target >= 0 ? actors[a.target] : undefined;
    const preference = levelOf(a, "position") / maxBotLevel;
    const crate = nearbyCrateSpot(
      a,
      5.0,
      threat && threat.hp > 0 && canSee(a, threat) ? threat : undefined,
      preference,
      (x, z) => !!findBotTakeoff(a, x, z),
    );
    if (crate && Math.random() < preference) {
      a.crateGoalX = crate.x;
      a.crateGoalZ = crate.z;
      a.crateUntil = s.tick + 220;
      a.crateCooldown = s.tick + 900 - 380 * preference + (a.id % 5) * 40;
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

  // 空中の足の高さで次の段の踏み切りを探すと、着地前に前進が止まる。
  const climbing = mapId === "egypt" && (a.apexCrouch || a.apexCrouchUsed) && a.botJumpUntil <= s.tick;
  const rise = floorAt(goalX, goalZ) - a.y,
    needsJump = !climbing && !directBombTarget && !touchesLowCrate(goalX, goalZ) && (a.botJumpUntil > s.tick ||
      (rise > 0.22 && rise <= botJumpTuning.maxRise && (remaining < 3.5 || s.tick < a.crateUntil) &&
        blocked(goalX, goalZ, a.y + 0.22)));
  let route = needsJump ? -2 : next(a.x, a.z, targetX, targetZ);
  if (route === -2 && !needsJump && targetX !== goalX) {
    a.navDetourUntil = 0;
    targetX = goalX;
    targetZ = goalZ;
    route = next(a.x, a.z, targetX, targetZ);
  }
  if (mapId === "sapporo" && !needsJump && route === -2) {
    followRecoveryRoute(a, { x: goalX, z: goalZ });
    return true;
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
        } else if (isGrounded(a) && a.vy === 0) {
          a.botJumpTargetX = goalX;
          a.botJumpTargetZ = goalZ;
          a.botJumpUntil = s.tick + botJumpTuning.probeTicks;
          a.botJumpCooldown = s.tick + 200;
          a.botJumpBlocked = 0;
          startCrouchJump(a);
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

  // T出発地点の左右へ向かう隊列を分け、中央の雪山と建物沿いの狭い通路を避ける。
  if (deployment === "tSpawn" && route >= 0 && !a.navDetourUntil &&
      a.z >= mapInfo.tSpawn.z - 1 + actorRadius && Math.abs(a.x) < 20) {
    // 目標が左でも、建物の配置によっては右の出口が近い。
    // 通常経路が南壁を抜ける位置をたどり、隊列の誘導と同じ出口を使う。
    let exit = route;
    for (let i = 0; i < mapSize && pz(exit) >= 21; i++) {
      const hop = next(px(exit), pz(exit), goalX, goalZ);
      if (hop < 0) break;
      exit = hop;
    }
    const direction = px(exit) < 0 ? -1 : 1;
    let lane = mapInfo.tSpawn.z + (direction < 0 ? 1 : -0.5);
    for (const mate of actors) {
      const ahead = (mate.x - a.x) * direction;
      if (mate === a || mate.id >= s.count || !mate.hp || mate.team !== a.team ||
          ahead < -1 || ahead > 3 || Math.abs(mate.z - lane) > 0.8 ||
          mate.vx * direction > 0.5) continue;
      lane = mate.z + (mate.z >= mapInfo.tSpawn.z + 1 ? -1 : 1);
    }
    if (canMoveTo(a.x, lane, a.y)) {
      targetX = a.x + direction;
      targetZ = lane;
    }
  }
  if (crossJumpStep(a, targetX - a.x, targetZ - a.z, speed)) return true;

  // ② 壁から離れた位置を通るようにウェイポイントを補正（スパイク回収・解除接近中・木箱登り中は補正しない）
  // 学校は階段や机の間が狭く、壁から離す補正が進む向きを打ち消すので使わない
  const narrow = mapId === "school";
  if (!narrow && !objectiveRoute && !needsJump && s.tick >= a.crateUntil && remaining > 1.8) {
    const open = openLanePoint(a, { x: targetX, z: targetZ }, 1.0);
    if (open && wallClearance(a) < 1.2) {
      targetX = open.x;
      targetZ = open.z;
    }
  }

  // ③ 進行方向が壁に近すぎる場合、壁と逆側へ軽く押し離すベクトルを足す（スパイク近くでは押し離さない）
  let moveX = targetX - a.x,
    moveZ = targetZ - a.z;
  if (!narrow && !objectiveRoute && !needsJump && s.tick >= a.crateUntil && distToBomb > 2.2) {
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
  if (!s.end && mapId === "sapporo" && a.navStuckTicks >= 12 && !canMoveTo(probeX, probeZ, a.y)) {
    const snow = blockingPiece(probeX, a.y, probeZ);
    if (snow?.fragile && knifeObstacle(a, snow)) return true;
  }
  if (!canMoveTo(a.x, probeZ, a.y, bodyHeight(a)) && Math.abs(moveX) > 0.02)
    moveZ = 0;
  else if (!canMoveTo(probeX, a.z, a.y, bodyHeight(a)) && Math.abs(moveZ) > 0.02)
    moveX = 0;
  const beforeDistance = Math.hypot(targetX - a.x, targetZ - a.z);
  moveAlongRoute(a, moveX, moveZ, speed);
  if (a.passing?.tick === s.tick) a.navStuckTicks = 0;
  else if (beforeDistance - Math.hypot(targetX - a.x, targetZ - a.z) < 0.002) {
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
// 接敵中（敵が見えた・撃たれた）は、撃ち合いを設置・解除より優先する。
// 見失ってもすぐには作業に戻らず、0.75秒は警戒を続ける
const contactHold = 96,
  contactUntil: number[] = [];
function attackersEliminated() {
  return s.bomb && s.planted && !actors.some((a, i) => i < s.count && a.team === 1 && a.hp > 0);
}
function engaged(a: Actor) {
  if (a.team === 2 && attackersEliminated()) return false;
  if (a.tag > 0 || seesThreat(a)) contactUntil[a.id] = s.tick + contactHold;
  const left = (contactUntil[a.id] ?? 0) - s.tick;
  return left > 0 && left <= contactHold;
}
export function bombFloor() {
  // 沖縄はベランダの上と下が同じ座標になるので、置いた高さで床を選ぶ
  return floorAt(s.bx, s.bz,
    mapId === "okinawa" || (mapId === "egypt" && s.bombY < 0) ? s.bombY : undefined);
}

function canPlant(a: Actor) {
  return (
    s.bomb && !s.planted && s.carrier === a.id &&
    (human(a) || !engaged(a)) && !shouldSave(a) &&
    inPlantSite(a.x, a.z, a.y) &&
    isGrounded(a) && a.vy === 0
  );
}
function planting(a: Actor) {
  return a.bombEquipped && usingBomb(a) && canPlant(a);
}
function takeOff() {
  if (jumpUntil < s.tick || p.vy !== 0 || !isGrounded(p)) return;
  discardJump();
  const k = input.keys;
  const low = k.has("ControlLeft") || k.has("ControlRight");
  if (!low) resetJumpCharge(p);
  launchJump(p, low ? movementTuning.crouchSpeed
    : k.has("ShiftLeft") || k.has("ShiftRight") ? movementTuning.walkSpeed : 0);
  latency?.jump(s.tick);
}
// ナイフや投擲物を構えている間も gun は直前の銃を指す。
function canReload(a: Actor) {
  return a.gun >= 0 && !a.switchTicks && !a.knifeEquipped && !a.nadeEquipped &&
    !holdingItem(a) && !a.chargeTicks && !a.finisher && a.heldBy < 0;
}
function startReload(a: Actor) {
  resetJumpCharge(a);
  a.reload = reloadTimeOf(a.gun);
  sound(a, 6);
}
const canShootNow = (a: Actor) => !a.reload || a.gun === 4;
// Two equal collision steps per command preserve the original small step
// size. Authoritative play, prediction and replay all enter here.
function onlineMovement() {
  if (input.jump) p.bufferedJump = Math.ceil(jumpBufferTicks * dt * 60);
  for (let i = 0; i < 2; i++) {
    if (p.bufferedJump) {
      jumpUntil = s.tick;
      takeOff();
      if (jumpUntil < 0) p.bufferedJump = 0;
    }
    updateEye(p, input.keys.has("ControlLeft") || input.keys.has("ControlRight"), 0.24);
    move(p, 0, 0, 0, tickMs / 2000);
  }
  if (p.bufferedJump) p.bufferedJump--;
}
let predicting = false;
export function predictMovement() {
  if (s.intro || !p.hp || ((s.end || s.matchWinner) && !escapingC4()) || p.finisher || p.heldBy >= 0 || planting(p) || defusing(p)) return;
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
    resetJumpCharge(p);
    discardJump();
    latency?.cancel();
    input.taps.clear();
    return;
  }
  if (input.slot && !p.chargeTicks) equip(input.slot);
  if (holdingItem(p)) input.zoom = input.reload = false;
  if ((isSniper(p.gun) || p.gun === 6) && (p.switchTicks || p.reload)) s.zoom = 0;
  else if (!p.knifeEquipped && !p.nadeEquipped && input.zoom && isSniper(p.gun)) {
    if (!s.zoom) p.sniperScopeUntil = s.tick;
    s.zoom = (s.zoom + 1) % 3;
  }
  // Quartenは右クリックで2.5倍のスコープ（zoom = 3）
  else if (!p.knifeEquipped && !p.nadeEquipped && input.zoom && p.gun === 6)
    s.zoom = s.zoom ? 0 : 3;
  if (input.zoom && !p.knifeEquipped && !p.nadeEquipped && (isSniper(p.gun) || p.gun === 6)) resetJumpCharge(p);
  if (network.active) {
    if (network.moveThisStep) onlineMovement();
  } else localMovement(k, now);
  if (input.reload && canReload(p) && p.ammo[p.gun] < cap[p.gun] && p.reserve[p.gun] && !p.reload) {
    s.zoom = 0;
    startReload(p);
  }
  playerAttack();
}
function localMovement(k: Set<string>, now?: number) {
  const low = k.has("ControlLeft") || k.has("ControlRight");
  latency?.read(s.tick);
  if (input.jump) jumpUntil = s.tick + jumpBufferTicks - 1;
  if (jumpUntil >= 0) {
    if (s.tick > jumpUntil || (jumpDeadline !== Infinity && (now ?? performance.now()) > jumpDeadline)) {
      discardJump();
      latency?.jump(s.tick, true);
    } else takeOff();
  }
  updateEye(p, low, 0.24);
  const oldX = p.vx, oldZ = p.vz;
  move(p);
  latency?.motion(s.tick, p.yaw, p.vx - oldX, p.vz - oldZ);
  if (jumpUntil >= s.tick) takeOff();
}
function playerAttack() {
  if (p.chargeTicks) return advanceCharge(p);
  if (input.drop && dropCurrentWeapon(p)) return;
  if (holdingItem(p)) return;
  if (p.nadeEquipped) {
    if (!p.switchTicks && (input.shot || input.zoom)) throwNade(p, !input.shot);
  } else if (p.knifeEquipped) {
    if (input.shot && !p.knifeCooldown) knifeAttack(p);
  } else if (
    (input.shot || (input.held && isAutomatic(p.gun))) &&
    !p.cool &&
    canShootNow(p) &&
    p.ammo[p.gun]
  )
    shoot(p);
  if (input.pickup && !p.chargeTicks) tryPickup(p);
}
const elite = (a: Actor) => levelOf(a, "elite") >= 6;
type Known = { id: number; x: number; z: number };
const vitality = (a: Actor) => a.hp + a.armor;
function navigationPitch(a: Actor, x: number, y: number, z: number) {
  ({ x, y, z } = near(a, { x, y, z }));
  // 壁際では floorAt が壁の上端を返す。移動時はそこを見上げない。
  const rise = y - a.y - a.eye;
  if (rise > 3.5) return 0;
  return Math.atan2(rise, Math.max(3, Math.hypot(x - a.x, z - a.z)));
}
function aimToward(a: Actor, x: number, z: number) {
  const rate = profileOf(a).aimRate * dt,
    pitch = navigationPitch(a, x, floorAt(x, z) + 1.5, z);
  const at = near(a, { x, y: 0, z });
  a.aimYaw = approachAngle(a.aimYaw, Math.atan2(at.x - a.x, -(at.z - a.z)), rate);
  a.aimPitch += clamp(pitch - a.aimPitch, -rate / 2, rate / 2);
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
  if (a.stance > 0 && !isSniper(a.gun)) {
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
  if (now >= a.crateUntil && Math.hypot(a.x - spot.x, a.z - spot.z) < 0.55) {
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
  const interrupt = noise.id === 16;
  if (!interrupt && a.rally && now < a.rally.plan.until) return;
  if (!rallyPlan || rallyPlan.serial !== noise.serial || rallyPlan.team !== a.team) {
    const deadline = noise.tick + (noise.id === 16 ? 256 : 192);
    rallyPlan = {
      serial: noise.serial,
      team: a.team,
      target: { x: noise.x, z: noise.z },
      ids: [],
      created: now,
      deadline,
      defuser: interrupt ? noise.actor : undefined,
      go: interrupt || !elite(a),
      until: interrupt ? noise.tick + defuseTicks : deadline + 384,
    };
  }
  const plan = rallyPlan,
    taken = plan.ids.flatMap((id) => actors[id].rally?.peek ?? []),
    spot = interrupt ? { hide: plan.target, peek: plan.target } : objectiveSpot(a, plan.target, taken);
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
  // 解除中は集合を待たず射線を取りに行く。札幌では雪を切り開く。
  if (plan.defuser !== undefined) {
    if (a.chargingPeek) resetJumpCharge(a);
    a.crateUntil = 0;
    clearBotScope(a);
    if (mapId === "sapporo") {
      if (!yieldRecoveryLane(a)) followRecoveryRoute(a, plan.target);
    } else {
      aimToward(a, plan.target.x, plan.target.z);
      moveBotTo(a, plan.target.x, plan.target.z, movementTuning.runSpeed, undefined, s.bombY);
    }
    return true;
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
  if (!elite(a) || !s.bomb || !a.reload) return false;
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
// 生存者ごとに最新の目撃か聞き取った音を一つだけ採用する。
// 未確認の敵が一人でもいれば、通常のクリアリングを続ける。
function locateEnemies(a: Actor): EnemyTrack[] | undefined {
  const records = enemySightings[a.team], now = s.tick * dt;
  const tracks: EnemyTrack[] = [];
  let best = Infinity;
  for (let id = 0; id < s.count; id++) {
    const enemy = actors[id];
    if (enemy.team === a.team || enemy.hp <= 0) continue;
    const seen = records[id], heard = a.heardPositions[id];
    const seenAt = seen.visible ? now : seen.lostAt;
    const useSound = heard && heard.tick * dt > seenAt && s.tick < heard.until;
    if (!useSound && !seen.visible && !sightingOpacity(seenAt, now)) return;
    const { x, y, z } = useSound ? heard : seen;
    const age = now - (useSound ? heard.tick * dt : seenAt);
    const radius = age * movementTuning.runSpeed * movementTuning.knifeSpeedMultiplier;
    const track = { id, x, y, z, radius, gun: !!useSound && heard.gun };
    const at = near(a, track);
    const score = a.shotClue?.actor === id && track.gun ? -1 :
      Math.hypot(at.x - a.x, at.z - a.z, at.y - a.y) + radius;
    if (score < best) {
      best = score;
      tracks.unshift(track);
    } else tracks.push(track);
  }
  return tracks.length ? tracks : undefined;
}

function inKnownArea(tracks: EnemyTrack[], point: Pt) {
  return tracks.some(t => Math.hypot(t.x - point.x, t.z - point.z) <= t.radius + actorRadius);
}

// 最終位置の左右を交互に確認する。壁越しに無関係な角まで視線を移さない。
function searchAround(a: Actor, track: EnemyTrack): Point3 {
  if (track.radius < actorRadius) return track;
  const at = near(a, track), dx = at.x - a.x, dz = at.z - a.z;
  const length = Math.hypot(dx, dz) || 1;
  const side = (Math.floor(s.tick / 64) + a.id) % 4;
  const offsets = side === 0 ? [-1, -0.5, 0, 0.5, 1] :
    side === 2 ? [1, 0.5, 0, -0.5, -1] : [0, -0.5, 0.5, -1, 1];
  for (const offset of offsets) {
    const d = offset * track.radius / length;
    const x = track.x - dz * d, z = track.z + dx * d;
    const y = floorAt(x, z, track.y);
    if (Math.abs(y - track.y) > 1.2 || blocked(x, z, y)) continue;
    const point = near(a, { x, y, z });
    if (hasLineOfSight(a, point.x, point.y + 1.5, point.z)) return { x, y, z };
  }
  return track;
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
    const hop = next(x, z, a.x, a.z, "route");
    if (hop < 0) break;
    x = px(hop);
    z = pz(hop);
  }
  return undefined;
}
// 進路を基準に左右の射線と正面を順に見る。同行者とは確認する側をずらす。
function clearApproach(a: Actor, now: number) {
  const heading = Math.hypot(a.vx, a.vz) > 0.3 ? Math.atan2(a.vx, -a.vz)
    : Math.atan2(s.bx - a.x, a.z - s.bz);
  const phase = (Math.floor(now / 128) + a.id * 2) % 4;
  const side = phase === 0 ? -1 : phase === 2 ? 1 : 0;
  const angle = heading + side * 1.1;
  if (mapLayer(a) !== -1 && mapId !== "school") {
    const angles = getCtAngles();
    const spot = preaimTarget(a, angle, i => {
      const c = angles[i];
      return Math.abs(angleDelta(Math.atan2(c.x - a.x, a.z - c.z), angle)) > 0.65;
    });
    if (spot) return spot;
  }
  for (const turn of [angle, heading + side * 0.55, heading]) {
    const x = a.x + Math.sin(turn) * 5, z = a.z - Math.cos(turn) * 5;
    if (hasLineOfSight(a, x, a.y + 1.5, z)) return { x, z, y: a.y };
  }
  return { x: a.x + Math.sin(heading) * 3, z: a.z - Math.cos(heading) * 3, y: a.y };
}
function predictAim(a: Actor, now: number): (Pt & { y?: number }) | undefined {
  const clue = guessEnemy(a, now);
  if (clue) {
    const visible = emergence(a, clue);
    if (visible) return visible;
  }
  const alert = alertPoint(a);
  if (alert) {
    if (hasLineOfSight(a, alert.x, alert.y + 1.5, alert.z)) return alert;
    if (mapLayer(a) === -1) {
      const bend = verandaStep(a.x, a.z, a.y, alert.x, alert.z, alert.y);
      if (bend && hasLineOfSight(a, bend.x, a.y + 1.5, bend.z))
        return { x: bend.x, z: bend.z, y: a.y };
    } else {
      const corner = emergence(a, alert);
      if (corner) return corner;
    }
  }
  if (mapPings.some(pin => pin.bot === a.id && orderActive(pin))) {
    const heading = Math.atan2(a.vx, -a.vz);
    if (mapLayer(a) === -1) {
      // 地下に地上の射線データを流用せず、進行方向と左右の通路を確認する。
      for (const turn of [0.65, -0.65, 0]) {
        const angle = heading + turn * ((a.id + Math.floor(now / 128)) % 2 ? 1 : -1);
        const x = a.x + Math.sin(angle) * 5, z = a.z - Math.cos(angle) * 5;
        if (hasLineOfSight(a, x, a.y + 1.5, z)) return { x, z, y: a.y };
      }
    } else {
      const spot = preaimTarget(a, heading, () => false);
      if (spot) return spot;
    }
    return { x: a.x + Math.sin(heading) * 4, z: a.z - Math.cos(heading) * 4, y: a.y };
  }
  if (isRecoveringBomb(a) || isRetaking(a)) return clearApproach(a, now);
  const route = tRound.routes?.get(a.id);
  if (route?.passed && !s.planted && s.carrier >= 0 && s.carrier !== a.id &&
      s.time >= 30 * 128 && Math.hypot(a.x - route.angle.x, a.z - route.angle.z) < 1.5)
    return mapInfo.sites[s.site];
  if (a.ambush) return undefined;
  if (s.bomb && s.planted) return emergence(a, mapInfo.ctSpawn);
  if (s.bomb && a.team === 2) return emergence(a, mapInfo.tSpawn);
  const heading = Math.hypot(a.vx, a.vz) > 0.3 ? Math.atan2(a.vx, -a.vz) : a.yaw;
  return preaimTarget(a, heading, () => false);
}
// Keep the offset stable between target updates so the crosshair doesn't jitter.
function preAimTicks(a: Actor) {
  return 88 - 8 * levelOf(a, "preAim");
}
function preAimOffset(a: Actor) {
  const error = (maxBotLevel - levelOf(a, "preAim")) * 0.005;
  return Math.sin(a.id * 17 + a.preAimUntil) < 0 ? -error : error;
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
    a.shotClue = undefined;
    a.hitBearingUntil = a.preAimUntil = 0;
    return;
  }
  if (now < a.hitBearingUntil) {
    a.yaw = a.aimYaw = approachAngle(yaw, a.hitBearing, profileOf(a).aimRate * dt);
    a.pitch = a.aimPitch = 0;
    if (Math.abs(angleDelta(a.yaw, a.hitBearing)) < 0.05) a.hitBearingUntil = 0;
    return;
  }
  const focus = a.knownEnemies?.[0];
  const shot = a.shotClue;
  if (focus) {
    a.preAim = shot && !shot.checked && shot.actor === focus.id && focus.gun
      ? focus : searchAround(a, focus);
    a.preAimUntil = 0;
  } else if (!shot && !a.pace.peek && now >= a.preAimUntil) {
    a.preAim = predictAim(a, now);
    a.preAimUntil = now + preAimTicks(a);
  }
  let wantYaw = a.yaw,
    wantPitch = isRecoveringBomb(a) ? 0 : a.pitch;
  const point: (Pt & { y?: number }) | undefined = focus ? a.preAim : shot ?? a.pace.peek ?? a.preAim;
  if (point) {
    const height = (point.y ?? floorAt(point.x, point.z)) + (1.52 - (maxBotLevel - levelOf(a, "preAim")) * 0.03);
    const at = near(a, { x: point.x, y: height, z: point.z });
    wantYaw = Math.atan2(at.x - a.x, -(at.z - a.z)) + preAimOffset(a);
    wantPitch = navigationPitch(a, point.x, height, point.z);
  }
  const rate = profileOf(a).aimRate * dt;
  a.yaw = a.aimYaw = approachAngle(yaw, wantYaw, rate);
  a.pitch = a.aimPitch = pitch + clamp(wantPitch - pitch, -rate / 2, rate / 2);
}
function knifeRush(a: Actor) {
  if (!isEmpty(a, a.gun) || a.blind) return false;
  const enemy = actors.find((b) => b.id < s.count && b.team !== a.team && b.hp > 0 && canSee(a, b));
  if (!enemy) return false;
  a.pace.contact = s.tick;
  const at = near(a, enemy), dx = at.x - a.x, dz = at.z - a.z,
    rate = profileOf(a).aimRate * dt;
  a.yaw = a.aimYaw = approachAngle(a.yaw, Math.atan2(dx, -dz), rate);
  if (Math.hypot(dx, dz) > knifeStats.range * 0.7) moveBotTo(a, enemy.x, enemy.z, movementTuning.runSpeed);
  else {
    move(a, 0, 0, 0);
    if (!a.knifeCooldown) knifeAttack(a);
  }
  return true;
}
export const blindFireMinLevel = 5;
type BlindPlan = Pt & { until: number; next: number; ready: number };
const blindPlans = new Map<number, BlindPlan>();
function coveredAim(a: Actor, point: Pt, ready = s.tick) {
  const at = near(a, { x: point.x, y: floorAt(point.x, point.z) + 1.25, z: point.z });
  const eye = a.y + a.eye, dx = at.x - a.x, dz = at.z - a.z,
    distance = Math.hypot(dx, dz), y = at.y,
    dy = y - eye, length = Math.hypot(distance, dy);
  if (distance < 1 || distance > 28) return;
  if (trace(a.x, eye, a.z, dx, dy, dz) < 1) {
    const hit = penetrate(a.x, eye, a.z, dx / length, dy / length, dz / length,
      penetrationPower[a.gun], length);
    if (hit.scale <= 0 || hit.end < length) return;
  } else if (!smokeBlocks(a.x, eye, a.z, at.x, y, at.z)) return;
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, distance), distance: length, ready };
}
function blindFireAim(a: Actor) {
  const level = levelOf(a, "blindFire");
  const sound = a.pace.sound;
  const recent = sound && s.tick - sound.tick < 1.5 * 128 ? sound : undefined;
  if ((level < blindFireMinLevel && !recent) || a.switchTicks || a.reload || a.knifeEquipped ||
      a.nadeEquipped || a.knifeSwing || !a.ammo[a.gun] || a.gun === 4) return;
  const plan = blindPlans.get(a.id);
  if (plan && s.tick < plan.next && s.tick >= plan.until) return;
  const clues: Pt[] = [];
  for (let i = 0; i < s.count; i++) {
    const b = actors[i];
    if (b.team === a.team || b.hp <= 0 || b.safe) continue;
    if (canSee(a, b)) {
      if (plan) plan.until = 0;
      return;
    }
    const seen = enemySightings[a.team][i];
    if (seen.visible || s.tick * dt - seen.lostAt < 1.5) clues.push(seen);
  }
  if (plan && a.knownEnemies && !inKnownArea(a.knownEnemies, plan)) plan.until = 0;
  if (plan && s.tick < plan.until) {
    const latest = recent ?? a.shotClue;
    if (!latest || Math.hypot(plan.x - latest.x, plan.z - latest.z) < 1.5)
      return coveredAim(a, plan, plan.ready);
    plan.until = 0;
    return;
  }
  // Even beginners can return fire at a gunshot or running footsteps they heard themselves.
  if (recent) {
    clues.length = 0;
    clues.push(recent);
  } else if (a.shotClue) {
    clues.length = 0;
    clues.push(a.shotClue);
  } else if (s.tick < a.heardUntil && (s.tick - a.heardTick) * dt < 1.5)
    clues.unshift({ x: a.heardX, z: a.heardZ });
  const skill = Math.max(0, 1 - (maxBotLevel - level) / Math.max(1, maxBotLevel - blindFireMinLevel)),
    error = 0.65 - 0.60 * skill;
  for (const clue of clues) {
    if (a.knownEnemies && !inKnownArea(a.knownEnemies, clue)) continue;
    if (!coveredAim(a, clue)) continue;
    const ready = s.tick + Math.round(profileOf(a).reactionSeconds * 128);
    const x = clue.x + (Math.random() * 2 - 1) * error,
      z = clue.z + (Math.random() * 2 - 1) * error,
      aim = coveredAim(a, { x, z }, ready);
    if (!aim) continue;
    const chance = recent ? (recent.gun ? 0.85 : 0.7) + 0.15 * skill : 0.35 + 0.5 * skill;
    const fires = Math.random() < chance;
    blindPlans.set(a.id, { x, z, ready, until: fires ? ready + 128 : 0, next: s.tick + 384 });
    return fires ? aim : undefined;
  }
}
// 狭い通路に横並びで入らず、先行する味方が通るまで間隔を空ける。
function yieldRecoveryLane(a: Actor) {
  for (const b of actors) {
    if (b === a || b.id >= s.count || !b.hp || b.team !== a.team ||
        !bodiesOverlap(a, b)) continue;
    const dx = a.x - b.x, dz = a.z - b.z, gap = Math.hypot(dx, dz);
    if (gap >= 1.25) continue;
    // 横に並んで通れる場合は、互いの減速を待たずに前進する。
    const gx = s.bx - a.x, gz = s.bz - a.z;
    if (s.carrier < 0 && Math.abs(dx * gz - dz * gx) > (actorRadius * 2 + 0.12) * Math.hypot(gx, gz))
      continue;
    if (s.carrier >= 0) {
      if (s.carrier !== b.id || b.use || seesThreat(a)) continue;
      if (!b.recoveredBomb && !(mapId === "sapporo" && tRound.go && !human(b))) continue;
    } else {
      if (human(b) || shouldSave(b) || b.heldBy >= 0 || b.finisher) continue;
      // 3人以上でも譲り合いが循環しないよう、距離を丸めて同順位ならID順にする。
      const rank = (bot: Actor) => Math.round(recoveryDistance(bot.x, bot.z, s.bx, s.bz) * 10);
      const lead = rank(a) - rank(b);
      if (lead < 0 || (lead === 0 && a.id < b.id)) continue;
    }
    if (gap < 1) {
      for (const [x, z] of [[dx, dz], [-dz, dx], [dz, -dx]]) {
        if (!actorCanMoveTo(a, a.x + x * 0.2, a.z + z * 0.2)) continue;
        move(a, x, z, movementTuning.runSpeed);
        return true;
      }
    }
    move(a);
    return true;
  }
  return false;
}
// Check the whole body, not just the eye ray: a narrow bullet hole or a
// remaining sill can still block a bot. Only cut obstacles within knife reach.
function followRecoveryRoute(a: Actor, goal: Pt, faceRoute = true) {
  const hop = recoveryStep(a.x, a.z, goal.x, goal.z);
  const x = hop < 0 ? goal.x : px(hop), z = hop < 0 ? goal.z : pz(hop);
  const dx = x - a.x, dz = z - a.z, distance = Math.hypot(dx, dz);
  if (!distance) return;
  const ux = dx / distance, uz = dz / distance;
  if (crossJumpStep(a, dx, dz, movementTuning.runSpeed)) return;
  const step = Math.min(distance, 0.12);
  if ((mapId === "egypt" && a.vy < 0) || canMoveTo(a.x + ux * step, a.z + uz * step, a.y)) {
    if (faceRoute) aimToward(a, x, z);
    moveAlongRoute(a, dx, dz, movementTuning.runSpeed);
    return;
  }
  // Prefer realigning with the lane to cutting the inside of a corner.
  // 隣の高い壁がジャンプを遮る角では、段の中央に寄ってから踏み切る。
  const landing = mapId === "egypt" ? floorAt(x, z) : a.y;
  if (canMoveTo(x, z, a.y) || (landing > a.y && landing - a.y <= botJumpTuning.maxRise &&
      canMoveTo(x, z, landing, crouchEye + 0.15))) {
    const sideX = Math.abs(dx) < Math.abs(dz) ? dx : 0;
    const sideZ = sideX ? 0 : dz;
    if (Math.hypot(sideX, sideZ) > 0.08 &&
        canMoveTo(a.x + Math.sign(sideX) * step, a.z + Math.sign(sideZ) * step, a.y)) {
      move(a, sideX, sideZ, movementTuning.runSpeed);
      return;
    }
  }
  const piece = blockingPiece(a.x + ux * step, a.y, a.z + uz * step, actorRadius, bodyHeight(a));
  if (piece && !jumpCellAt(piece.x, piece.z) && knifeObstacle(a, piece)) return;
  // 階段の側面や手すりは壊せない。通常経路で通れる側へ回る。
  if (mapId === "okinawa") moveBotTo(a, goal.x, goal.z, movementTuning.runSpeed);
  else moveAlongRoute(a, dx, dz, movementTuning.runSpeed);
}

function knifeObstacle(a: Actor, piece: Pt & { y: number }) {
  const dx = piece.x - a.x, dy = piece.y - (a.y + a.eye), dz = piece.z - a.z;
  const distance = Math.hypot(dx, dy, dz);
  const hit = trace(a.x, a.y + a.eye, a.z, dx, dy, dz);
  if (hit > 1 || hit * distance > knifeStats.range) return false;
  move(a, 0, 0, 0);
  a.yaw = a.aimYaw = Math.atan2(piece.x - a.x, -(piece.z - a.z));
  a.pitch = a.aimPitch = Math.atan2(piece.y - (a.y + a.eye),
    Math.hypot(piece.x - a.x, piece.z - a.z));
  if (a.knifeCooldown) return true;
  if (a.reload) cancelReload(a);
  a.knifeEquipped = true;
  a.nadeEquipped = false;
  a.knifeCooldown = knifeStats.cooldownTicks;
  a.knifeSwing = knifeStats.swingTicks;
  const reach = Math.min(1, knifeStats.range / distance);
  cutWall(a, a.x + dx * reach, a.y + a.eye + dy * reach, a.z + dz * reach);
  return true;
}

function isRecoveringBomb(a: Actor) {
  return s.bomb && !s.planted && s.carrier < 0 && a.team === 1;
}

function isRetaking(a: Actor) {
  return s.bomb && s.planted && a.team === 2;
}

function checkingFlank(a: Actor) {
  if (s.tick < a.hitBearingUntil) return true;
  const shot = a.shotClue;
  if (!shot || s.tick >= shot.until) return false;
  const focus = a.knownEnemies?.[0];
  if (focus && (shot.checked || focus.id !== shot.actor || !focus.gun)) return false;
  const at = near(a, { ...shot, y: 0 });
  const facing = Math.abs(angleDelta(a.yaw, Math.atan2(at.x - a.x, a.z - at.z))) <= 0.18;
  if (facing) shot.checked = true;
  // 時間が少ないときや遠くの銃声には、移動を続けたまま振り向く。
  if (s.bomb && s.time <= (s.planted ? defuseTicks : plantTicks) + botItemEquipTicks + objectiveBuffer * 128) return false;
  return Math.hypot(at.x - a.x, at.z - a.z) < 20 && !facing;
}

function useRecoveryRoute(a: Actor, goal: Pt) {
  // 石段で浮くたびに経路を切り替えると、踏み切り地点へ引き返してしまう。
  // 地下が開いた後は階段と床の穴を考慮する通常経路を優先する。
  if (mapId === "egypt" && (a.y < 0 || (s.carrier < 0 && s.bombY < 0))) return false;
  if (mapId === "egypt") return !cryptOpen() || next(a.x, a.z, goal.x, goal.z) === -2;
  return a.y - groundAt(a.x, a.z) < 0.22;
}

// 回収は移動先だけを決める。索敵・照準・射撃は通常の戦闘処理に任せる。
function moveToDroppedBomb(a: Actor) {
  if (s.time <= 15 * 128) a.pace.urgent = s.tick;
  a.crateUntil = 0;
  a.crateCooldown = s.tick + 1;
  if (yieldRecoveryLane(a)) return;
  const goal = { x: s.bx, z: s.bz };
  if (useRecoveryRoute(a, goal))
    followRecoveryRoute(a, goal, false);
  else moveBotTo(a, s.bx, s.bz, movementTuning.runSpeed);
}

// サイト内の車は屋根の前後に低いボンネット・荷台がある。
const siteCars = mapId === "sapporo" ? walls.filter(w => w.kind === "C" &&
  mapInfo.sites.some(site => Math.abs(site.x - w.x) <= site.half && Math.abs(site.z - w.z) <= site.half))
  .map(roof => {
    const ends = walls.filter(w => w.kind === "c" && w.x === roof.x &&
      Math.abs(w.z - roof.z) === (roof.d + w.d) / 2);
    const parts = [roof, ...ends];
    const contains = (p: Pt) => parts.some(w =>
      Math.abs(p.x - w.x) < w.w / 2 + actorRadius && Math.abs(p.z - w.z) < w.d / 2 + actorRadius);
    return { roof, ends, contains };
  }) : [];
function approachCarBomb(a: Actor, bomb: Pt) {
  const car = siteCars.find(c => c.contains(bomb));
  if (!car) return false;
  const { roof, ends } = car;
  const side = a.z < roof.z ? -1 : 1;
  const end = ends.find(w => (w.z - roof.z) * side > 0);
  if (!end) return false;
  const approach = { x: end.x, z: end.z + side * (end.d / 2 + 0.5) };
  const floor = floorAt(a.x, a.z, a.y);
  const onCar = car.contains(a) && floor > groundAt(a.x, a.z);
  if (!onCar && Math.hypot(a.x - approach.x, a.z - approach.z) > 0.6) {
    followRecoveryRoute(a, approach, false);
    return true;
  }
  // 地面から屋根へは直接跳べない。低い段に着地してから次のジャンプを行う。
  const opposite = (bomb.z - roof.z) * side < 0 && floor < roof.h;
  const target = !onCar ? end : opposite ? roof : bomb;
  if (a.vy === 0 && a.y === floor && floorAt(target.x, target.z) > floor + 0.22) startCrouchJump(a);
  move(a, target.x - a.x, target.z - a.z, movementTuning.runSpeed);
  return true;
}
function pursueObjective(a: Actor) {
  if (!s.bomb || a.team !== (s.planted ? 2 : 1)) return false;
  if (shouldSave(a)) {
    // Leave the bomb for teammates who are still trying to plant.
    if (s.carrier === a.id) {
      s.carrier = -1;
      s.bombY = a.y;
      s.bx = a.x;
      s.bz = a.z;
    }
    const home = a.team === 1 ? mapInfo.tSpawn : mapInfo.ctSpawn;
    moveBotTo(a, home.x, home.z, movementTuning.runSpeed);
    return true;
  }
  if (isRecoveringBomb(a)) return false;
  // 時間が迫っていても、接敵したら通常の戦闘処理に任せる
  if (engaged(a)) return false;
  if (!s.planted && s.carrier >= 0 && s.carrier !== a.id)
    return yieldRecoveryLane(a);
  if (defusing(a)) {
    move(a, 0, 0, 0);
    return true;
  }
  const carrying = !s.planted && s.carrier === a.id;
  const site = mapInfo.sites[s.site];
  let goal = carrying ? site : { x: s.bx, z: s.bz };
  // 設置先の比較にも移動と同じ経路コストを使う。雪を通れない前提で
  // 距離を比べると、A南で両サイトの選択が交互に入れ替わる。
  const travelTo = (point: Pt) => carrying && mapId === "sapporo"
    ? recoveryDistance(a.x, a.z, point.x, point.z) : pathLength(a, point);
  const travel = travelTo(goal);
  const actionTicks = botItemEquipTicks + (s.planted ? defuseTicks : plantTicks);
  const urgent = (s.time - actionTicks) * dt <= objectiveBuffer + travel / objectiveSpeed;
  if (urgent || s.time * dt <= (s.planted ? 13 : 8)) a.pace.urgent = s.tick;
  // 解除に向かう時も雪の切れ目で横並びにならないよう、先頭に道を譲る。
  const singleFile = mapId === "sapporo" || (mapId === "okinawa" && attackersEliminated());
  if (!carrying && singleFile && yieldRecoveryLane(a)) return true;
  if (urgent && carrying) {
    let shortest = travel;
    for (const other of mapInfo.sites) {
      if (other === site) continue;
      const distance = travelTo(other);
      if (distance < shortest) {
        shortest = distance;
        goal = other;
      }
    }
  }

  a.crateUntil = 0;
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
  if (s.planted && mapId === "sapporo" && approachCarBomb(a, goal)) return true;
  // サッポロでは集合後、雪山を壊して通れる経路で設置へ向かう。
  // 通常の経路ではA南の雪山を避けてCT側の狭い通路まで戻ってしまう。
  const breach = s.planted ? mapId === "sapporo" :
    (mapId === "sapporo" && (tRound.go || urgent)) ||
    a.recoveredBomb || next(a.x, a.z, goal.x, goal.z) === -2;
  if (breach && useRecoveryRoute(a, goal)) {
    followRecoveryRoute(a, goal, !s.planted);
    return true;
  }
  if (carrying && !urgent && !(mapId === "egypt" && a.recoveredBomb))
    return updateTAttack(a, s.tick, undefined, undefined);
  // 海の家の南側で高い箱に設置された時は、隣の低い箱を踏み台にする。
  if (s.planted && mapId === "okinawa" && goal.z > -14 &&
      floorAt(goal.x, goal.z) === 2.2 && Math.abs(goal.x) > 20) {
    if (a.y >= 1.1 && touchesLowCrate(a.x, a.z) && Math.hypot(a.x - goal.x, a.z - goal.z) < 2.5) {
      if (crossJumpStep(a, goal.x - a.x, goal.z - a.z, movementTuning.runSpeed)) return true;
    } else goal = { x: Math.sign(goal.x) * 22, z: -14.5 };
  }
  if (!s.planted) {
    const hop = next(a.x, a.z, goal.x, goal.z);
    aimToward(a, hop >= 0 ? px(hop) : goal.x, hop >= 0 ? pz(hop) : goal.z);
  }
  moveBotTo(a, goal.x, goal.z, movementTuning.runSpeed);
  return true;
}
function hearNoises(a: Actor) {
  const now = s.tick, profile = profileOf(a);
  if (a.lastNoiseSerial < noiseSerial) {
    for (const noise of botNoiseEvents) {
      if (
        noise.serial <= a.lastNoiseSerial ||
        noise.actor === a.id ||
        noise.team === a.team
      )
        continue;
      const at = near(a, { x: noise.x, y: 0, z: noise.z }),
        dx = at.x - a.x,
        dz = at.z - a.z,
        // 床を1枚隔てるごとに、遠くの音と同じように聞こえる
        distance = Math.hypot(dx, dz) + (mapId === "school" ? Math.abs(bandOfZ(noise.z) - bandOfZ(a.z)) * 6 : 0),
        radius = suppressedRange(noise.id) ||
          (noise.id < 4 || (noise.id >= 16 && noise.id !== jumpChargeSound) ? 100 : 24 * (botProfiles ? profile.hearing : 1));
      if (distance > radius) continue;
      a.heardTarget = noise.actor;
      a.heardError = profile.noiseError * (0.72 + Math.random() * 0.56);
      a.heardX = noise.x + (Math.random() * 2 - 1) * a.heardError;
      a.heardZ = noise.z + (Math.random() * 2 - 1) * a.heardError;
      a.heardTick = noise.tick;
      if (isGunshot(noise.id) || noise.id === 4 || noise.id === 15) {
        a.pace.sound = { tick: noise.tick, gun: isGunshot(noise.id),
          x: a.heardX, z: a.heardZ };
      }
      const objective = noise.id === 16 || noise.id === 17;
      if (objective && a.nade >= FLASH && a.nade <= MOLOTOV) a.nadeCooldown = 0;
      if (objective || ((isGunshot(noise.id) || noise.id === 4 || noise.id === 15) &&
          !(a.nadeSound?.kind === "objective" && now - a.nadeSound.tick < 3 * 128))) {
        a.nadeSound = { kind: objective ? "objective" : "sound",
          x: a.heardX, z: a.heardZ, tick: noise.tick };
      }
      a.heardUntil = now + Math.round((1.2 + profile.awareness * 2.4) * 128);
      // 離れた場所の爆発やドアの音を本人の位置として数えない。
      if (!noise.remote) a.heardPositions[noise.actor] = {
        x: a.heardX, y: noise.y, z: a.heardZ, tick: noise.tick,
        until: noise.tick + (a.heardUntil - now), gun: isGunshot(noise.id),
      };
      if (isGunshot(noise.id)) {
        // 足音や移動先で上書きせず、発砲時の推定位置を角から出るまで覚える。
        a.preAimUntil = 0;
        a.shotClue = { actor: noise.actor, x: a.heardX, y: noise.y, z: a.heardZ,
          until: Math.max(a.heardUntil, noise.tick + Math.ceil(Math.PI / (profile.aimRate * dt)) + 24) };
      }
      if (s.bomb && (noise.id === 16 || noise.id === 17)) joinRally(a, noise, now);
    }
    a.lastNoiseSerial = noiseSerial;
  }
  if (a.shotClue && (now >= a.shotClue.until || !actors[a.shotClue.actor]?.hp)) a.shotClue = undefined;
}
// 自分が投げたフラッシュは、爆発の直前に背を向けてよける。
// 目くらましの判定は人間と同じ（flashActor）。変えるのは視線だけ。
function ownFlashBurst(a: Actor) {
  for (const n of nades) {
    if (n.type !== FLASH || n.owner !== a.id || n.dud) continue;
    if (!n.land || s.tick - n.landTick! >= 16) {
      n.land = predictNade(n, dt);
      n.landTick = s.tick;
    }
    // 爆発まで1秒を切ったら振り向き始める
    if (n.land.ticks - (s.tick - n.landTick!) <= 128)
      return n.land;
  }
}
export function updateBot(a: Actor) {
  decideBotAction(a);
  // 拾得や投擲などで移動指示を出さなかった場合も、空中の慣性と重力は進む。
  if (a.pace.tick !== s.tick && !isGrounded(a)) move(a);
}
function decideBotAction(a: Actor) {
  const clearRetake = a.team === 2 && attackersEliminated();
  if (!clearRetake) hearNoises(a);
  a.knownEnemies = clearRetake ? undefined : locateEnemies(a);
  if (!a.chargingPeek && a.knownEnemies && a.pace.peek && !inKnownArea(a.knownEnemies, a.pace.peek)) a.pace.peek = undefined;
  const plan = a.rally?.plan;
  if (plan?.defuser !== undefined && (!s.planted || s.tick >= plan.until ||
      !actors[plan.defuser].hp || !actors[plan.defuser].use)) a.rally = undefined;
  const interrupt = a.rally?.plan.defuser !== undefined;
  if (interrupt) cancelCharge(a);
  if (clearRetake || (interrupt && a.target !== plan?.defuser)) {
    a.crouchShots = a.strafeUntil = 0;
    if (a.crouchUntil > s.tick && canMoveTo(a.x, a.z, a.y)) a.crouchUntil = 0;
  }
  updateEye(a, botCrouching(a) || a.apexCrouch || a.apexCrouchUsed, 0.22);
  if (a.chargeTicks) {
    const rate = profileOf(a).aimRate * dt;
    a.yaw = approachAngle(a.yaw, a.aimYaw, rate);
    a.pitch += clamp(a.aimPitch - a.pitch, -rate / 2, rate / 2);
    move(a);
    advanceCharge(a);
    return;
  }
  if (a.knifeEquipped && !a.knifeSwing) a.knifeEquipped = false;
  const yaw = a.yaw, pitch = a.pitch;
  a.aimYaw = yaw;
  a.aimPitch = pitch;
  let covered: ReturnType<typeof coveredAim>;
  let order: Point3 | undefined;
  let busy: boolean;
  if (clearRetake) {
    // T全滅後は被弾方向や足音を追わず、残った投擲物だけ避けて解除へ向かう。
    a.target = a.aimTarget = -1;
    a.defuseDrop = undefined;
    if (!dodgeNade(a)) {
      pursueObjective(a);
      if (!a.knifeSwing && (a.vx || a.vz)) aimToward(a, a.x + a.vx, a.z + a.vz);
    }
    busy = true;
  } else if (interrupt) {
    busy = false;
  } else {
    order = goPing(a);
    const checkShot = a.shotClue && checkingFlank(a);
    busy = (!order && !checkShot && (!isRetaking(a) || shouldSave(a)) && pursueObjective(a)) || knifeRush(a);
  }
  if (busy || a.blind) {
    clearBotScope(a);
    a.crouchShots = a.strafeUntil = 0;
    if (!busy) move(a, 0, 0, 0);
    else if ((a.knownEnemies || a.shotClue || a.pace.peek) && !a.blind && !a.knifeEquipped && !clearRetake) steerAim(a, yaw, pitch);
  } else {
    const watching = thinkBot(a, order);
    if (a.chargeTicks) return;
    covered = typeof watching === "object" ? watching : watching === true ? undefined : blindFireAim(a);
    if (covered) {
      a.yaw = covered.yaw;
      a.pitch = covered.pitch;
      a.preAimUntil = 0;
    } else if ((!watching || ((a.knownEnemies || a.shotClue || a.pace.peek) && !interrupt)) &&
        (!a.knifeSwing || a.target >= 0 || a.hitBearingUntil > s.tick)) steerAim(a, yaw, pitch);
  }
  const rate = profileOf(a).aimRate * dt;
  a.yaw = a.aimYaw = approachAngle(yaw, a.yaw, rate);
  if (covered || a.seenTick === s.tick || a.knifeSwing || a.flash === 6) {
    a.lookPitchSpeed = 0;
    a.pitch = a.aimPitch = pitch + clamp(a.pitch - pitch, -rate / 2, rate / 2);
  } else {
    // 移動先が切り替わっても上下の視線を急反転させない。
    const step = clamp(a.pitch - pitch, -0.425 * dt, 0.425 * dt);
    a.lookPitchSpeed += (step - a.lookPitchSpeed) * 0.12;
    a.pitch = a.aimPitch = pitch + a.lookPitchSpeed;
  }
  // 索敵・交戦・解除など、どの行動中でも自分のフラッシュからは目をそらす
  const flash = ownFlashBurst(a);
  if (flash) {
    a.yaw = a.aimYaw = approachAngle(yaw, Math.atan2(a.x - flash.x, flash.z - a.z), 12 * dt);
    clearBotScope(a);
    return;
  }
  if (covered && s.tick >= covered.ready && !a.cool && Math.abs(angleDelta(a.yaw, covered.yaw)) < 0.006 &&
      Math.abs(a.pitch - covered.pitch) < 0.006 && botSpreadReady(a, covered.distance, true))
    shootBot(a, covered.distance);
}
function visibleTurretAim(a: Actor) {
  if (!nades.length || a.knifeEquipped || a.knifeSwing || a.nadeEquipped || holdingItem(a) ||
      a.switchTicks || a.reload || !a.ammo[a.gun]) return;
  const eye = a.y + a.eye;
  let best: ReturnType<typeof coveredAim>;
  for (const n of nades) {
    if (n.type !== TURRET || n.team === a.team || !n.stuck || n.dud) continue;
    const dx = n.x - a.x, dy = n.y + 0.25 - eye, dz = n.z - a.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= (best?.distance ?? Infinity) || !seesPoint(a, n.x, n.y + 0.25, n.z)) continue;
    if (actors.some(b => b !== a && b.hp && b.team === a.team &&
        hitActor(a.x, eye, a.z, dx, dy, dz, b).dist < 1)) continue;
    best = { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), distance, ready: s.tick };
  }
  return best;
}

function thinkBot(a: Actor, order?: Point3) {
  const profile = profileOf(a),
    now = s.tick;
  let nearest = Infinity,
    enemy = -1;
  const retrieving = isRecoveringBomb(a), retaking = isRetaking(a);
  const post = s.bomb && !s.planted && a.team === 2 ? a.ctPost : undefined;
  if (post && !post.arrived && reachedPost(a, post)) post.arrived = true;
  const deploying = post && !post.arrived;
  const defuser = a.rally?.plan.defuser;
  // タレットを狙っている間も毎フレーム敵キャラを探し、見つけたら即座に優先する。
  const turret = defuser === undefined ? visibleTurretAim(a) : undefined;
  if (turret || defuser !== undefined || a.shotClue || a.pace.peek || deploying || retrieving || retaking || (now + a.id) % profile.scanTicks === 0) {
    for (let j = 0; j < s.count; j++) {
      if (defuser !== undefined && j !== defuser) continue;
      const b = actors[j];
      if (b.team === a.team || b.hp <= 0 || b.safe) continue;
      const at = near(a, b),
        x = at.x - a.x,
        z = at.z - a.z,
        d = x * x + z * z;
      if (d < nearest && canSee(a, b)) {
        enemy = j;
        nearest = d;
      }
    }
    if (enemy !== a.target) {
      a.crouchShots = a.strafeUntil = 0;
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
  // 視線が一瞬切れてもスコープを維持し、物音だけでは覗かない。
  if (!isSniper(a.gun) || a.switchTicks || a.reload || a.cool || a.knifeEquipped || a.nadeEquipped) {
    clearBotScope(a);
  } else if (personallyVisible || turret) {
    if (a.sniperScopeTarget < 0) a.sniperScopeUntil = now + 52 - levelOf(a, "scope") * 4;
    a.sniperScopeTarget = personallyVisible ? b.id : actors.length;
  } else if (!actors[a.sniperScopeTarget]?.hp || now - a.seenTick > 32) {
    clearBotScope(a);
  }
  if (personallyVisible) {
    a.pace.contact = now;
    if (a.throwWatch) a.throwWatch.until = now;
    if (a.chargingPeek) resetJumpCharge(a);
    a.botJumpUntil = 0;
    a.duo = undefined;
    if (a.rally?.plan.defuser === undefined || now >= a.rally.plan.until) a.rally = undefined;
  } else {
    a.crouchShots = a.strafeUntil = 0;
    if (defuser !== undefined) return updateRally(a, now);
    if (dodgeNade(a)) return;
    if (turret) {
      move(a);
      return turret;
    }
    if ((a.shotClue || retrieving || retaking) && checkingFlank(a)) {
      move(a);
      return;
    }
  }
  if (!personallyVisible) {
    // Until contact, use the same two corners and revealed start as the player.
    // After the opening, leave aiming and pursuit to the normal combat logic.
    if (duelRoute && a.seenTick === -Infinity && now < 12 * 128) {
      const { corner, enemyCorner, enemySpawn } = duelRoute;
      const dx = corner.x - a.x, dz = corner.z - a.z;
      if (!duelRoute.arrived && Math.hypot(dx, dz) < 0.2) duelRoute.arrived = now;
      if (!duelRoute.arrived && now < 2 * 128) {
        move(a, dx, dz, movementTuning.runSpeed);
        aimToward(a, enemyCorner.x, enemyCorner.z);
      } else if (duelRoute.arrived && now < duelRoute.arrived + 96) {
        move(a);
        aimToward(a, enemyCorner.x, enemyCorner.z);
      } else {
        if (Math.hypot(a.x - enemyCorner.x, a.z - enemyCorner.z) < 1.2) duelRoute.crossed = true;
        const goal = duelRoute.crossed ? enemySpawn : enemyCorner;
        moveBotTo(a, goal.x, goal.z, movementTuning.runSpeed);
        aimToward(a, enemySpawn.x, enemySpawn.z);
      }
      return true;
    }
    // 索敵・被弾反応・プリエイムは通常どおり。指示で変えるのは移動先だけ。
    if (order) {
      if (mapId === "egypt" && order.y > 0 && a.y >= 0 && !cryptOpen()) {
        followRecoveryRoute(a, order, false);
        return;
      }
      const speed = now < a.heardUntil ? movementTuning.walkSpeed : movementTuning.runSpeed;
      moveBotTo(a, order.x, order.z, speed, "ping", order.y);
      return;
    }
    if (post && deploying) {
      if (now - a.seenTick < contactHold) {
        aimToward(a, a.seenX, a.seenZ);
        move(a);
        return true;
      }
      post.sprintTick = now;
      const point = a.navDetourUntil > now || a.navStuckTicks || a.vy ? undefined : sprintWaypoint(a, post, now);
      if (point) moveAlongRoute(a, point.x - a.x, point.z - a.z, movementTuning.runSpeed);
      else moveBotTo(a, post.x, post.z, movementTuning.runSpeed, "ctHold");
      if (a.vx || a.vz) aimToward(a, a.x + a.vx, a.z + a.vz);
      return true;
    }
    predictiveThrow(a);
    if (retaking && pursueObjective(a)) return;
    if (retrieving) {
      moveToDroppedBomb(a);
      return;
    }
    if (a.throwWatch && now < a.throwWatch.until) {
      followThrow(a, a.throwWatch);
      return true;
    }
    botThrow(a);
    if (a.chargeTicks) return;
    if (post && !a.rally) {
      const sound = a.pace.sound;
      const look = alertPoint(a) ?? (sound && now - sound.tick < 2 * 128 ? sound : post.look);
      if (Math.hypot(a.x - post.x, a.z - post.z) > 0.4)
        moveBotTo(a, post.x, post.z, movementTuning.walkSpeed, "ctHold");
      else move(a);
      aimToward(a, look.x, look.z);
      return "holding";
    }
    if (updateQuickSwap(a)) return;
  }
  let shared: EnemySighting | undefined,
    sharedId = -1;
  const teamSightings = enemySightings[a.team];
  const focus = a.knownEnemies?.[0];
  if (!personallyVisible && teamSightings) {
    let best = Infinity;
    for (let j = 0; j < s.count; j++) {
      if (actors[j].team === a.team || actors[j].hp <= 0) continue;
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

  const sniperScoped = isBotScoped(a, now);

  const alert = alertPoint(a);
  const knownId = personallyVisible ? b!.id : focus ? focus.id : shared ? sharedId : now < a.heardUntil ? a.heardTarget : -1,
    known: Known | undefined = knownId < 0 || actors[knownId].hp <= 0 ? undefined : {
      id: knownId,
      x: personallyVisible ? b!.x : focus?.x ?? shared?.x ?? a.heardX,
      z: personallyVisible ? b!.z : focus?.z ?? shared?.z ?? a.heardZ,
    };
  const investigateX = known?.x, investigateZ = known?.z,
    bombObjective = s.bomb && !s.planted,
    route = !personallyVisible ? attackRoute(a) : undefined,
    investigating = !route && investigateX !== undefined && investigateZ !== undefined &&
      !(bombObjective && !personallyVisible && !shared) &&
      !(s.bomb && a.team === 1 && !personallyVisible);
  if (investigating) {
    const part = personallyVisible && b
        ? visiblePoint(a, b, a.aimHead)
        : undefined,
      obscured = part ? (1 - part.exposure) ** 2 : 0,
      seen = near(a, personallyVisible ? b! : { x: investigateX!, y: 0, z: investigateZ! }),
      dx = seen.x - a.x,
      dz = seen.z - a.z,
      distance = Math.hypot(dx, dz),
      // 即着弾なので、予測は追従の遅れだけを補い、現在の可視位置を越えて狙わない。
      trackingLag = (1 - profile.tracking) * (0.12 - 0.06 * profile.prediction),
      aimX = personallyVisible ? (part?.x ?? seen.x) - b!.vx * trackingLag : seen.x,
      aimZ = personallyVisible ? (part?.z ?? seen.z) - b!.vz * trackingLag : seen.z,
      aimDx = aimX - a.x,
      aimDz = aimZ - a.z,
      targetHeight = personallyVisible && b
        ? part?.y ?? seen.y + b.eye - (a.aimHead ? 0.08 : 0.32)
        : a.y + 1.28,
      movingError = personallyVisible && b
        ? Math.hypot(b.vx, b.vz) * (1 - profile.tracking) * 0.014
        : a.heardError * 0.008,
      trueYaw = Math.atan2(aimDx, -aimDz),
      desiredYaw = trueYaw + a.errorYaw,
      desiredPitch = Math.atan2(
        targetHeight - a.y - a.eye,
        Math.hypot(aimDx, aimDz),
      ) + movingError * (Math.random() * 2 - 1) + a.errorPitch;
    a.aimYaw = approachAngle(
      a.aimYaw,
      desiredYaw,
      profile.aimRate * dt,
    );
    const pitchStep = profile.aimRate * dt * 0.36;
    a.aimPitch += clamp(desiredPitch - a.aimPitch, -pitchStep, pitchStep);
    a.yaw = a.aimYaw;
    a.pitch = a.aimPitch;
    if (personallyVisible && a.reaction > 0) {
      // 体の一部しか見えない間は認識が遅れる。見える範囲が広がれば通常の速さに戻る。
      const delay = obscured * (0.10 + profile.reactionSeconds * 0.8);
      a.reaction = Math.max(0, a.reaction - profile.reactionSeconds / (profile.reactionSeconds + delay));
      // 発見直前の進行方向に走り、反応してから停止・しゃがみ・発砲に移る。
      if (deploying) move(a);
      else move(a, a.vx, a.vz, Math.hypot(a.vx, a.vz));
      return;
    }

    const recentShot = !personallyVisible && botNoiseEvents.some((noise) =>
      noise.team !== a.team && isGunshot(noise.id) && now - noise.tick <= 20 &&
      Math.hypot(noise.x - a.x, near(a, { x: noise.x, y: 0, z: noise.z }).z - a.z) <
        (suppressedRange(noise.id) || 100),
    );
    const crouchOpportunity = recentShot ||
        (shared !== undefined && distance < 15) ||
        (now < a.heardUntil && distance < 12),
      wantsCrouch = !personallyVisible && crouchOpportunity && now >= a.crouchCooldown &&
        (now + a.id * 7) % 24 === 0 &&
        Math.random() < 0.18 + profile.crouch * 0.25;
    if (wantsCrouch) {
      a.crouchUntil = now + 42 + Math.round(profile.crouch * 20);
      a.crouchCooldown = a.crouchUntil + 220 + Math.round((1 - profile.crouch) * 80);
    }
    if (personallyVisible && !a.crouchShots && now >= a.strafeUntil && !a.reload && !a.switchTicks) {
      const automatic = isAutomatic(a.gun);
      if (Math.random() < (automatic ? 0.5 : 0.2)) {
        const shots = automatic ? 5 + Math.floor(Math.random() * 4) : a.gun === 2 || a.gun === 6 ? 2 : 1;
        a.crouchShots = Math.min(shots, a.ammo[a.gun]);
      } else a.crouchShots = -1;
      a.crouchUntil = 0;
    }
    const crouching = botCrouching(a);

    if (personallyVisible) {
      if (now < a.strafeUntil) {
        // Use the actual sight line, independent of aim lag and target prediction.
        move(a, -dz * a.strafeSide, dx * a.strafeSide, movementTuning.runSpeed);
        return;
      }

      // Stop before measuring spread. Only a shot can start the next step.
      move(a, 0, 0, 0);
      const aimReady = Math.abs(angleDelta(a.yaw, trueYaw)) <= profile.aimTolerance &&
        Math.abs(a.pitch - (desiredPitch - a.errorPitch)) <= profile.aimTolerance &&
        Math.abs(a.pitch - desiredPitch) <= pitchStep;
      const sniperStable = !isSniper(a.gun) || (sniperScoped &&
        isGrounded(a) && Math.abs(a.vy) <= 0.08);
      const settled = !a.strafeUntil || now >= a.strafeUntil + 10;
      const shotDistance = Math.hypot(distance, targetHeight - a.y - a.eye);
      if (!a.knifeEquipped && settled && aimReady && sniperStable && (!crouching || a.eye < 1.16) &&
          !a.reaction && !a.cool && !a.switchTicks &&
          canShootNow(a) && a.ammo[a.gun] && botSpreadReady(a, shotDistance)) {
        shootBot(a, shotDistance, obscured * (0.012 + profile.initialError * 0.4));
        if (a.crouchShots > 0 && --a.crouchShots > 0 && a.ammo[a.gun]) return;
        a.crouchShots = 0;
        a.strafeSide *= -1;
        const stepTicks = 18 + Math.round(profile.step * 18);
        a.strafeUntil = now + 1 + stepTicks;
      }
      return;
    }

    if (!sniperScoped && updateRally(a, now)) return;
    if (elite(a) && (!sniperScoped || a.stance < 0) && eliteMove(a, known, now)) return;
    if (sniperScoped) move(a, 0, 0, 0);
    else if (s.planted && a.team !== 1) moveBotTo(a, s.bx, s.bz, movementTuning.runSpeed);
    else moveBotTo(a, investigateX!, investigateZ!, movementTuning.runSpeed);
    return;
  }
  const clueX = known?.x ?? alert?.x;
  const clueZ = known?.z ?? alert?.z;
  const hasClue = clueX !== undefined && clueZ !== undefined;
  if (updateRally(a, now)) return;
  if (updateChallenge(a)) return;
  if ((route || pushingSpawn(a)) && updateTAttack(a, now, clueX, clueZ)) return;
  if (elite(a) && eliteMove(a, known, now)) return;
  if (elite(a) && !hasClue && updateAmbush(a, now)) return;
  if (updateCtHold(a, now, hasClue, clueX, clueZ)) return;
  if (a.aimTarget !== -1) {
    a.aimTarget = -1;
    a.target = -1;
  }
  if (s.bomb && !(s.planted && a.team === 2) &&
      s.carrier !== a.id && updateBotPickup(a)) return;
  if (updateTAttack(a, now, clueX, clueZ)) return;

  let [x, z] = patrol[a.goal];
  if (s.bomb) {
    if (s.planted) {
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
    if (!(s.bomb && s.planted && a.team === 2) || distToGoal > 0.65) {
      const hop = next(a.x, a.z, x, z);
      const lookX = hop >= 0 ? px(hop) : x;
      const lookZ = hop >= 0 ? pz(hop) : z;
      if (Math.hypot(lookX - a.x, lookZ - a.z) > 0.25) {
        a.yaw = approachAngle(a.yaw, Math.atan2(lookX - a.x, -(lookZ - a.z)), 10 * dt);
      }
    }
  }

  const patrolSpeed = s.bomb && s.planted && a.team === 2 ? movementTuning.runSpeed : 3.5;

  if (s.bomb && s.planted && a.team === 2 && distToGoal < 1.35) {
    // 解除圏内に入ったら、余計な回り込みを止めてまっすぐ近づく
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
type AssignedRoute = AttackRoute & { passed: boolean };
type TRound = {
  routes?: Map<number, AssignedRoute>;
  go: boolean;
  pusher?: number;
  cleared: Map<string, number>;
  posts?: Pt[];
  look: Map<number, { index: number; x: number; z: number; until: number }>;
};
function newTRound(): TRound {
  return { go: false, cleared: new Map(), look: new Map() };
}
let tRound = newTRound();
// Assign once per round. A casualty must not send the surviving bots back to another lane.
function pushingSpawn(a: Actor) {
  return s.bomb && !s.planted && s.carrier >= 0 && a.id !== s.carrier &&
    a.team === 1 && tRound.pusher === a.id && s.time >= 30 * 128;
}

function attackRoute(a: Actor) {
  if (!s.bomb || a.team !== 1 || s.planted || s.carrier < 0 || a.id === s.carrier ||
      s.time < 30 * 128 || pushingSpawn(a) || levelOf(a, "routeDiversity") <= 1) return;
  if (!tRound.routes) {
    const routes = attackPlan(s.site).routes;
    tRound.routes = new Map();
    const squad = actors.slice(0, s.count).filter(b =>
      !human(b) && b.hp > 0 && b.team === 1 && b.id !== s.carrier && !pushingSpawn(b));
    const thresholds = [2, 5, 7, 10];
    for (let i = 0; i < routes.length && squad.length; i++) {
      // The carrier takes the main approach. Fill the alternate routes first.
      const route = routes[(i + 1) % routes.length];
      // Keep teammates from crossing each other at the spawn exits.
      squad.sort((b, c) => levelOf(c, "routeDiversity") - levelOf(b, "routeDiversity") ||
        Math.hypot(b.x - route.via.x, b.z - route.via.z) -
        Math.hypot(c.x - route.via.x, c.z - route.via.z));
      const bot = squad.shift()!;
      if (levelOf(bot, "routeDiversity") < thresholds[i]) break;
      tRound.routes.set(bot.id, { ...route, passed: false });
    }
  }
  const route = tRound.routes.get(a.id);
  if (route && !route.passed && (s.time < 85 * 128 ||
      Math.hypot(a.x - route.via.x, a.z - route.via.z) < 1.2 ||
      next(a.x, a.z, route.via.x, route.via.z) === -2)) route.passed = true;
  return route;
}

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
    route = attackRoute(a),
    pushing = pushingSpawn(a);
  let goal: Pt;
  if (s.planted) {
    tRound.posts ??= postPlantSpots({ x: s.bx, z: s.bz });
    goal = tRound.posts[order % Math.max(1, tRound.posts.length)] ?? { x: s.bx, z: s.bz };
  } else if (route) {
    goal = route.passed ? route.angle : route.via;
  } else if (pushing) {
    goal = mapInfo.ctSpawn;
    if (Math.hypot(a.x - goal.x, a.z - goal.z) < 3) tRound.pusher = undefined;
  } else if (!tRound.go) {
    goal = plan.entries[order % Math.max(1, plan.entries.length)] ?? plan.site;
    const ready = squad.every((b) => {
      const n = b.id === s.carrier ? 0 : mates.indexOf(b) + 1,
        flank = tRound.routes?.get(b.id),
        spot = flank?.angle ?? plan.entries[n % Math.max(1, plan.entries.length)];
      return pushingSpawn(b) || !spot || Math.hypot(b.x - spot.x, b.z - spot.z) < 1.5;
    });
    if (ready || s.time < (105 - 20) * 128) tRound.go = true;
  } else {
    goal = a.id === s.carrier
      ? plan.site
      : plan.posts[order % Math.max(1, plan.posts.length)] ?? plan.site;
  }

  const arrived = now >= a.crateUntil && Math.hypot(goal.x - a.x, goal.z - a.z) < (route ? 0.15 : 0.55);
  const hop = arrived ? -1 : next(a.x, a.z, goal.x, goal.z),
    ahead = arrived ? plan.site : hop >= 0 ? { x: px(hop), z: pz(hop) } : goal,
    heading = Math.atan2(ahead.x - a.x, -(ahead.z - a.z));

  let look = tRound.look.get(a.id);
  const lookVisible = look
    ? hasLineOfSight(a, look.x, floorAt(look.x, look.z) + 1.5, look.z)
    : false;
  if (a.knownEnemies) look = undefined;
  else if (!look || !lookVisible || now >= look.until) {
    const found = preaimTarget(a, heading,
      (i) => (tRound.cleared.get(a.id + ":" + i) ?? 0) > now);
    look = found && { ...found, until: now + preAimTicks(a) };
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
    rate = profileAimRateForHold(a) * dt;
  a.aimYaw = approachAngle(a.aimYaw, Math.atan2(aimX - a.x, -(aimZ - a.z)) + preAimOffset(a), rate);
  const pitch = navigationPitch(a, aimX, floorAt(aimX, aimZ) + 1.5, aimZ);
  a.aimPitch += clamp(pitch - a.aimPitch, -rate * 0.375, rate * 0.375);
  a.yaw = a.aimYaw;
  a.pitch = a.aimPitch;

  if (arrived) move(a, 0, 0, 0);
  else {
    // 南壁（z=21～24）の出口を抜けるまでは、背後の雪山へ登りに戻らない。
    const leavingSpawn = mapId === "sapporo" && !s.planted && a.z >= 21 - actorRadius && goal.z < 21;
    const deployment = leavingSpawn ? "tSpawn" : route || pushing ? "flank" : undefined;
    if (!moveBotTo(a, goal.x, goal.z, 3.5, deployment)) {
      if (route) tRound.routes?.delete(a.id);
      moveBotTo(a, plan.site.x, plan.site.z, 3.5, deployment);
    }
  }
  return true;
}

function pickCtAngle(a: Actor, now: number): CtAngle | undefined {
  const angles = getCtAngles();
  if (!angles.length) return undefined;

  const alert = alertPoint(a);
  // 北側の建物裏には射線の長い候補が多い。出発位置の並びで左右のサイトを分担する。
  const guardSite = s.bomb && mapId === "sapporo" && !s.planted
    ? mapInfo.sites[a.id % 5 < 3 ? 0 : 1] : undefined;
  const focus = guardSite ?? (s.bomb && s.planted ? { x: s.bx, z: s.bz } : undefined);

  // まだ移動中の味方の持ち場も予約済みとして扱う。同じ座標に複数の射線がある。
  const reserved = actors.flatMap(b =>
    b !== a && b.id < s.count && b.hp > 0 && b.team === a.team && b.ctHoldUntil > now &&
    angles[b.ctAngleIdx] ? [angles[b.ctAngleIdx]] : []);
  let best: CtAngle | undefined;
  let bestValue = -Infinity;

  for (let i = 0; i < angles.length; i++) {
    if (i === a.ctAngleIdx) continue;
    const cand = angles[i];
    if (guardSite && Math.hypot(cand.x - guardSite.x, cand.z - guardSite.z) > 11) continue;
    if (reserved.some(p => Math.hypot(p.x - cand.x, p.z - cand.z) < 1.5)) continue;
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
    const siteRelevance = focus
      ? Math.max(0, 14 - Math.hypot(cand.lookX - focus.x, cand.lookZ - focus.z)) * 0.25
      : Math.max(0, 18 - travelDist) * 0.08;

    const weight = 0.5 + (levelOf(a, "position") / 5) * 0.8;
    const watch = alert ? Math.max(0, 12 - Math.hypot(cand.lookX - alert.x, cand.lookZ - alert.z)) : 0;
    const value =
      cand.score * weight + watch * 0.35 +
      Math.max(0, floorAt(cand.x, cand.z) - groundAt(cand.x, cand.z)) * levelOf(a, "position") * 0.2 +
      siteRelevance -
      travelDist * 0.06 +
      Math.random() * 0.85;

    if (value > bestValue) {
      bestValue = value;
      a.ctAngleIdx = i;
      best = cand;
    }
  }

  if (!best) return undefined;
  const travel = guardSite ? pathLength(a, best) / 3.5 : 0;
  a.ctHoldUntil = now + Math.round((travel + 2.5 + Math.random() * 2.5) * 128);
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
  // 沖縄では、CTのボット2人が海の家のベランダを持ち場にする
  const rank = actors.filter((b) => b.team === 2 && b.id < a.id).length,
    veranda = rank === 1 ? verandaSpots[0] : rank === 3 ? verandaSpots[1] : undefined;
  if (veranda)
    current = { ...current!, x: veranda.x, z: veranda.z, lookX: veranda.x, lookY: 1.5, lookZ: -2 };
  if (!current) return false;

  const distToSpot = Math.hypot(current.x - a.x, current.z - a.z);
  const arrived = now >= a.crateUntil && distToSpot < 0.55 && (!veranda || a.y > 2.6);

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
  const desiredYaw = Math.atan2(lookTargetX - a.x, -(lookTargetZ - a.z)) + preAimOffset(a);
  const desiredPitch = navigationPitch(a, lookTargetX, lookTargetY, lookTargetZ);

  const preAimRate = profileAimRateForHold(a);
  a.aimYaw = approachAngle(a.aimYaw, desiredYaw, preAimRate * dt);
  a.aimPitch += clamp(
    desiredPitch - a.aimPitch,
    -preAimRate * dt * 0.375,
    preAimRate * dt * 0.375,
  );
  a.yaw = a.aimYaw;
  a.pitch = a.aimPitch;

  if (arrived) {
    move(a, 0, 0, 0);
    return true;
  }

  const walkWhenClose = distToSpot < 3.5 && profileOf(a).walk > 0.3;
  const speed = walkWhenClose ? movementTuning.walkSpeed : 3.5;
  // サッポロのCTは、低い箱と建物の間の幅1mの通路で壁避けや寄り道をしない。
  if (!moveBotTo(a, current.x, current.z, speed, s.bomb && mapId === "sapporo" ? "ctHold" : undefined)) {
    a.ctHoldUntil = 0;
  }
  return true;
}

function profileAimRateForHold(a: Actor) {
  const base = profileOf(a).aimRate;
  return base * (0.65 + (levelOf(a, "hold") / 5) * 0.25);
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
const c4SafeDistance = c4MaxRadius + actorRadius + 0.4;

function retreatFromC4(a: Actor) {
  if (!s.bomb || !s.planted || s.time > 10 * 128) return false;
  const bomb = near(a, { x: s.bx, y: s.bombY, z: s.bz });
  const dx = a.x - bomb.x, dz = a.z - bomb.z;
  const distance = Math.hypot(dx, dz);
  if (!a.c4Exit) {
    // このフレームの解除進捗はタイマー減算後に加算される。
    const equip = a.kitEquipped ? a.switchTicks : botItemEquipTicks;
    if (a.team === 2 && a.hasKit && !shouldSave(a) &&
        s.time + 1 >= defuseTicks - a.use + equip +
          Math.max(0, distance - Math.sqrt(4.5)) / movementTuning.runSpeed / dt) return false;
    if (s.time > 0 && s.tick < a.c4Check) return false;
    a.c4Check = s.tick + 16;
    const route = distance < c4SafeDistance ? escapeRoute(a, s.bx, s.bz, c4SafeDistance + 0.2) : undefined;
    const travel = route?.length ?? Math.max(0, c4SafeDistance - distance);
    // 経路の走行時間に、判定間隔とすれ違いの余裕を加える。
    const lead = travel / movementTuning.runSpeed + 0.8;
    if (s.time * dt > lead && !(a.team === 2 && s.time < defuseTicks + equip)) return false;
    a.c4Exit = route?.goal ?? { x: a.x, z: a.z };
    a.crouchShots = a.crouchUntil = a.strafeUntil = a.botJumpUntil = a.crateUntil = 0;
    a.rally = a.duo = undefined;
    resetJumpCharge(a);
    cancelCharge(a);
    clearBotScope(a);
    putAwayItem(a);
  }
  a.pace.urgent = s.tick;
  updateEye(a, a.apexCrouch || a.apexCrouchUsed, 0.22);
  if (distance >= c4SafeDistance) {
    // 境界で立ち止まると後続が通れないので、通路の先まで抜ける。
    if (distance < c4SafeDistance + 3) move(a, dx, dz, movementTuning.runSpeed);
    else move(a);
  } else {
    const goal = a.c4Exit;
    if (Math.hypot(goal.x - a.x, goal.z - a.z) < 0.2) {
      move(a, distance ? dx : 1, dz, movementTuning.runSpeed);
      a.c4Exit = undefined;
    } else if (!moveBotTo(a, goal.x, goal.z, movementTuning.runSpeed, "escape"))
      a.c4Exit = undefined;
    if (a.vx || a.vz) aimToward(a, a.x + a.vx, a.z + a.vz);
  }
  return true;
}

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
  const radius = c4Radius(age), y = bombFloor() + 0.2;
  for (const n of nades)
    if (n.type === REMOTE && Math.hypot(n.x - s.bx, n.y - y, n.z - s.bz) <= radius) n.dud = true;
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (!a.hp) continue;
    // Distance from the expanding sphere's center to the player's cylinder.
    const bomb = near(a, { x: s.bx, y, z: s.bz });
    const horizontal = Math.max(0, Math.hypot(a.x - bomb.x, a.z - bomb.z) - actorRadius);
    const vertical = bomb.y - clamp(bomb.y, a.y, a.y + bodyHeight(a));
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
      input.jump = input.shot = input.zoom = input.reload = input.pickup = input.drop = input.toggleLight = false;
      input.slot = 0;
    } else retreatFromC4(a);
  }
  if (network.active) selectSeat(0);
  resolveActorCollisions();
}

function win(team: number) {
  if (!s.bomb || s.winner || s.matchWinner) return;
  s.winner = team;
  actors.forEach(cancelFinisher);
  mapPings.length = 0;
  s.end = roundEndTicks;
  if (team === 1) s.t++;
  else s.ct++;
  if (s.round <= regulation ? Math.max(s.t, s.ct) >= winRounds
    : blockEnd(s.round) && s.t !== s.ct)
    s.matchWinner = s.t > s.ct ? 1 : 2;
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

export function seesThreat(a: Actor) {
  return actors.some((b, i) => i < s.count && b.team !== a.team && b.hp > 0 &&
    !b.safe && canSee(a, b));
}

function planDefusePickup(a: Actor) {
  if (a.kitEquipped || a.use || a.detourFinished) return;
  if (attackersEliminated() || shouldSave(a)) {
    a.defuseDrop = undefined;
    return;
  }
  const target = a.defuseDrop;
  if (!target && !droppedWeapons.length) return;
  const budget = (s.time - defuseTicks - botItemEquipTicks) * dt - objectiveBuffer;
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
  if (s.bombDrop?.by === a.id && s.tick < s.bombDrop.until) return false;
  const floor = bombFloor();
  return (
    (a.x - s.bx) ** 2 + (a.z - s.bz) ** 2 < 4.5 &&
    Math.abs(a.y - floor) < 1.5 &&
    trace(a.x, a.y + 1.4, a.z, s.bx - a.x, floor + 0.2 - a.y - 1.4, s.bz - a.z) >= 1
  );
}
function canDefuse(a: Actor) {
  if (!s.bomb || !s.planted || s.winner || a.team !== 2 || !a.hp || a.finisher || a.heldBy >= 0)
    return false;
  const floor = bombFloor();
  if (
    (a.x - s.bx) ** 2 + (a.z - s.bz) ** 2 >= 4.5 ||
    Math.abs(a.y - floor) >= 1.3 ||
    !isGrounded(a) ||
    a.vy !== 0 ||
    trace(a.x, a.y + 0.7, a.z, s.bx - a.x, floor - a.y - 0.5, s.bz - a.z) < 1
  ) return false;
  return a.hasKit && (human(a) || (!shouldSave(a) && !a.defuseDrop && !engaged(a)));
}
export function defusing(a: Actor) {
  return a.kitEquipped && usingBomb(a) && canDefuse(a);
}
function prepareBotItem(a: Actor) {
  if (!(s.planted ? canDefuse(a) : canPlant(a))) {
    putAwayItem(a);
    return;
  }
  if (!holdingItem(a)) {
    cancelCharge(a);
    clearBotScope(a);
    toggleItem(a);
  }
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
      resetJumpCharge(a);
      s.carrier = i;
      s.bombDrop = undefined;
      a.recoveredBomb = true;
    }
    const can = s.planted ? a.chargeDodgeTick !== s.tick && defusing(a) : planter === i;
    if (
      can &&
      !a.finisher && a.heldBy < 0 &&
      isGrounded(a) &&
      (s.planted || usingBomb(a))
    ) {
      resetJumpCharge(a);
      if (a.use === 0) sound(a, s.planted ? 16 : 17);
      if (++a.use >= (s.planted ? defuseTicks : plantTicks)) {
        if (s.planted) {
          if (!human(a)) putAwayItem(a);
          replayHooks.event?.("defuse", a.id);
          win(2);
          return;
        }
        if (!human(a)) putAwayItem(a);
        replayHooks.event?.("plant", a.id);
        s.planted = true;
        s.bombY = a.y;
        s.bx = a.x;
        s.bz = a.z;
        s.carrier = -1;
        s.time = 40 * 128;
        a.use = 0;
      }
    } else a.use = 0;
  }
  if (s.planted && s.time > 0 && s.time % (s.time < 640 ? 32 : 128) === 0)
    emitSound(7, s.bx, bombFloor() + 0.2, s.bz, false);
  if (s.planted && s.time <= 0) {
    win(1);
    emitSound(18 + FRAG, s.bx, bombFloor() + 0.2, s.bz, false);
    hitByC4(0);
  } else if (!ct) win(1);
  else if (!s.planted && (!t || s.time <= 0)) win(2);
}
function spectateTargets() {
  const team = p.team === 1 && attackersEliminated() ? 2 : p.team;
  return actors.filter(
    (a) => a !== p && a.id < s.count && a.team === team && a.hp > 0,
  );
}
export const replayHooks: {
  sound?: typeof s.sound;
  viewer?: Actor;
  event?: (kind: "kill" | "buy" | "plant" | "defuse", actor: number, item?: string, victim?: number) => void;
} = {};
export function viewActor() {
  if (replayHooks.viewer) return replayHooks.viewer;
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
function resolveVote(draw: boolean) {
  s.voteMs = s.voteDeadline = s.drawVotes = 0;
  if (draw) {
    s.matchWinner = DRAW;
    s.end = 0;
  } else round();
}
export function vote(id: number, ballot: number, draw: boolean) {
  if (!s.voteMs || ballot !== s.round || typeof draw !== "boolean" ||
      (id !== 0 && !(network.active && id === 5)) || (s.drawVotes & (1 << id))) return;
  if (!draw || Date.now() >= s.voteDeadline) return resolveVote(false);
  s.drawVotes |= 1 << id;
  if (!network.active || s.drawVotes === ((1 << 0) | (1 << 5))) resolveVote(true);
}
export function tick(now?: number) {
  if (s.oneTap && (s.intro || s.winner)) {
    if (!network.active && s.intro) {
      s.intro = Math.max(0, s.intro - 60 * dt);
      clear();
    }
    return;
  }
  if (s.voteMs) {
    s.voteMs = Math.max(0, s.voteDeadline - Date.now());
    if (!s.voteMs) resolveVote(false);
    return;
  }
  if (network.active) {
    const other = screens[1];
    if (other.hit) other.hit--;
    if (other.hurt) other.hurt--;
    if (other.killFx) other.killFx--;
  }
  s.tick++;
  if (mapId === "school") updateDoors();
  updateItems();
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
    if (s.end === 1 && !s.matchWinner && blockEnd(s.round) && s.t === s.ct) {
      // Keep the round closed until the vote resolves, after the C4 blast.
      s.voteMs = 15000;
      s.voteDeadline = Date.now() + s.voteMs;
    } else if (--s.end === 0 && !s.matchWinner) round();
    updateEnemySightings();
    if (!p.hp) s.zoom = viewZoom();
    return;
  }
  if (s.matchWinner) {
    updateEnemySightings();
    if (!p.hp) s.zoom = viewZoom();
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
      if (!p.hp) s.zoom = viewZoom();
      selectSeat(0);
    }
    if (!a.hp) {
      if (!s.bomb && !s.oneTap && --a.dead === 0) spawn(a);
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
    const reloadAllowed = canReload(a);
    if (a.reload && !reloadAllowed) cancelReload(a);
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
    if (reloadAllowed && !a.ammo[a.gun] && a.reserve[a.gun] && !a.reload) startReload(a);
    if (!holdingItem(a) && !a.chargeTicks && a !== p && isEmpty(a, a.gun)) switchFromEmpty(a);
    if (a.finisher) updateFinisher(a);
    if (a.finisher || a.heldBy >= 0) {
      resetJumpCharge(a);
      if (!human(a)) putAwayItem(a);
      cancelCharge(a);
      cancelReload(a);
      a.vx = a.vz = a.use = 0;
      if (human(a)) {
        discardJump();
        input.taps.clear();
        input.mx = input.my = input.slot = 0;
        input.shot = input.jump = input.zoom = input.reload = input.pickup = input.drop = input.toggleLight = false;
      }
      continue;
    }
    if (!human(a) && retreatFromC4(a)) continue;
    if (!human(a) && dodgeCharge(a)) {
      putAwayItem(a);
      if (a.chargeTicks) advanceCharge(a);
      continue;
    }
    if (s.bomb && !human(a)) {
      if (s.planted && a.team === 2) planDefusePickup(a);
      prepareBotItem(a);
    }
    const plant = planting(a),
      locked = plant || defusing(a) || (!human(a) && holdingItem(a));
    if (plant) planter = i;
    if (locked) {
      cancelCharge(a);
      if (!human(a)) clearBotScope(a);
      cancelReload(a);
      a.vx = a.vz = 0;
    }
    if (human(a)) {
      player(locked, now);
      input.slot = 0;
      input.shot = input.jump = input.zoom = input.reload = input.pickup = input.drop = input.toggleLight = false;
    } else if (!locked) {
      updateBot(a);
    }
  }
  resolveActorCollisions();
  if (s.oneTap && (!actors[0].hp || !actors[5].hp)) {
    s.winner = actors[0].hp ? 1 : 2;
    s.end = 1;
  }
  if (s.bomb) objective(planter);
  updateEnemySightings();
  if (!p.hp) s.zoom = viewZoom();
}
export type MapPingKind = "go" | "alert" | "crouch";
export type MapPing = Point3 & {
  id: number;
  team: number;
  kind: MapPingKind;
  goal: Point3;
  until: number;
  bot?: number;
};

export const mapPings: MapPing[] = [];
let nextPingId = 1;

// 壁を指した場合も表示位置はそのままに、移動先だけを同じ階の足場に寄せる。
function pingGoal(x: number, z: number, layer: number): Point3 | undefined {
  for (let r = 0; r <= 5; r += 0.4) {
    const steps = Math.max(1, Math.ceil(r * 12));
    for (let i = 0; i < steps; i++) {
      const angle = i * 2 * Math.PI / steps;
      const tx = x + r * Math.sin(angle), tz = z + r * Math.cos(angle);
      if (Math.max(Math.abs(tx), Math.abs(tz)) >= mapSize / 2 - actorRadius) continue;
      let y = layer === 0 ? groundAt(tx, tz, actorRadius) : mapFloor(tx, tz, layer);
      if (layer === 0 && mapId === "egypt" && jumpCellAt(tx, tz)) y = floorAt(tx, tz);
      if (y === undefined || mapLayer({ x: tx, y, z: tz }) !== layer || blocked(tx, tz, y)) continue;
      return { x: tx, y, z: tz };
    }
  }
}

function assignPing(pin: MapPing) {
  let best = Infinity;
  pin.bot = undefined;
  const goal = pin.goal;
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (human(a) || a.team !== pin.team || a.hp <= 0) continue;
    // 別の階からは階段を経由する。真上のボットを距離ゼロとして扱わない。
    const via = mapLayer(a) !== mapLayer(goal)
      ? verandaStep(a.x, a.z, a.y, goal.x, goal.z, goal.y) : null;
    const distance = via
      ? Math.hypot(a.x - via.x, a.z - via.z) + Math.hypot(via.x - goal.x, via.z - goal.z)
      : Math.hypot(a.x - goal.x, a.z - goal.z);
    if (distance < best) {
      best = distance;
      pin.bot = i;
    }
  }
  if (pin.bot !== undefined) {
    const a = actors[pin.bot];
    a.navDetourUntil = a.crateUntil = a.preAimUntil = 0;
  }
}

export function addMapPing(kind: MapPingKind, x: number, z: number, y = floorAt(x, z), sender = p) {
  if (s.end || s.matchWinner || ![x, y, z].every(Number.isFinite)) return;
  x = clamp(x, -mapSize / 2, mapSize / 2);
  z = clamp(z, -mapSize / 2, mapSize / 2);
  const layer = mapLayer({ x, y, z });
  if (mapFloor(x, z, layer) === undefined) return;
  const goal = pingGoal(x, z, layer);
  if (!goal) return;
  const team = sender.team;
  const pin: MapPing = { id: nextPingId++, kind, x, y, z, goal, team, until: s.tick + 10 / dt };
  if (kind === "go" || kind === "crouch") {
    assignPing(pin);
    // 別のボットへの指示は残し、同じ担当への指示だけ更新する。
    if (pin.bot !== undefined) for (const old of mapPings)
      if (old.bot === pin.bot) old.bot = undefined;
  } else {
    for (const a of actors) {
      if (a.team !== team || human(a) || mapLayer(a) !== layer) continue;
      a.preAimUntil = 0;
      if (a.team === 2) a.ctHoldUntil = 0;
    }
  }
  if (mapPings.length >= 16) mapPings.shift();
  mapPings.push(pin);
  return pin;
}

// 地下への迂回など、表示が消えた後も最大20秒は移動を続ける。
const orderActive = (pin: MapPing) => pin.bot !== undefined && s.tick < pin.until + 20 / dt;
function holdingCrouchPin(a: Actor) {
  for (const pin of mapPings) {
    if (pin.kind !== "crouch" || pin.bot !== a.id || !orderActive(pin)) continue;
    const goal = pin.goal;
    if (Math.abs(goal.y - a.y) >= 0.55) continue;
    const distance = Math.hypot(goal.x - a.x, goal.z - a.z);
    if (distance < 0.22) return true;
    // On the map the cursor initially points at the caller's feet.
    if (distance < diameter + 0.15 && actors.some(b => b !== a && b.id < s.count && b.hp > 0 &&
        bodiesOverlap(a, b) && Math.hypot(goal.x - b.x, goal.z - b.z) < diameter)) {
      // Keep this free spot when the caller jumps out of the way.
      pin.goal = { x: a.x, y: a.y, z: a.z };
      return true;
    }
  }
  return false;
}
function goPing(a: Actor) {
  for (const order of mapPings) {
    if (order.team === a.team && order.bot !== undefined && orderActive(order) && actors[order.bot].hp <= 0)
      assignPing(order);
  }
  const pin = mapPings.find(p => p.bot === a.id && orderActive(p));
  if (!pin) return;
  const goal = pin.goal;
  if (pin.kind === "go" && Math.hypot(goal.x - a.x, goal.z - a.z) < actorRadius * 2 + 0.15 && Math.abs(goal.y - a.y) < 0.55) {
    pin.bot = undefined;
    return;
  }
  return goal;
}

function alertPoint(a: Actor) {
  let best: Point3 | undefined, distance = Infinity;
  for (const pin of mapPings) {
    if (pin.team !== a.team || pin.kind !== "alert" || pin.until <= s.tick) continue;
    const goal = pin.goal;
    if (mapLayer(goal) !== mapLayer(a)) continue;
    const d = Math.hypot(goal.x - a.x, goal.z - a.z);
    if (d >= 1 && d <= distance) { best = goal; distance = d; }
  }
  return best;
}
function hasLineOfSight(a: Actor, tx: number, ty: number, tz: number) {
  const ox = a.x,
    oy = a.y + a.eye,
    oz = a.z;
  return trace(ox, oy, oz, tx - ox, ty - oy, tz - oz) >= 1;
}
function cancelReload(a: Actor) {
  if (a.reload) replayHooks.sound?.(-1, 0, 0, 0, false, false, a.id);
  a.reload = 0;
  s.stopReloadSound(a.id);
}


// Ranked games run in a fresh local world. Keep live audio callbacks and actor identities.
export function matchSnapshot() {
  const { sound, stopReloadSound, ...state } = s;
  return {
    state, actors, droppedWeapons, nextDropId, botNoiseEvents, noiseSerial,
    tRound, rallyPlan, blindPlans, enemySightings, mapPings, nextPingId,
    walls: wallSnapshot(), grenades: grenadeSnapshot(),
  };
}
export function restoreMatch(save: ReturnType<typeof matchSnapshot>, rolls: BotLevels[]) {
  const v = save.state;
  const otBase = 12 + halfOT * Math.floor((v.round - regulation - 1) / fullOT);
  const invalidScore = v.round <= regulation ? Math.max(v.t, v.ct) >= winRounds :
    Math.min(v.t, v.ct) < otBase || (v.end && blockEnd(v.round) && v.t !== v.ct);
  if (v.bomb !== true || v.count !== 10 || v.matchWinner !== 0 || ![v.tick, v.t, v.ct, v.end, v.buyTicks].every(
    n => Number.isSafeInteger(n) && n >= 0) || invalidScore ||
    v.round !== v.t + v.ct + (v.end ? 0 : 1) || v.round < 1 || !Number.isInteger(v.time) ||
    (v.end ? ![1, 2].includes(v.winner) : v.winner !== 0) ||
    !Array.isArray(v.log) || typeof v.planted !== "boolean" || !Number.isInteger(v.carrier) ||
    v.carrier < -1 || v.carrier >= 10 || (v.planted && v.carrier !== -1) ||
    ![v.bx, v.bz].every(Number.isFinite) || v.time < 0 || v.time > 105 * 128 ||
    save.enemySightings.length !== enemySightings.length ||
    !save.enemySightings.every(row => row.length === 10) ||
    !mapInfo.sites[v.site] || save.actors.length !== 10 ||
    ![1, 2].includes(save.actors[0].team) ||
    !(save.tRound.look instanceof Map) ||
    !(save.tRound.cleared instanceof Map) || !(save.blindPlans instanceof Map))
    throw Error("Invalid round");
  for (const [i, a] of save.actors.entries()) {
    if (a.id !== i || a.team !== (i < 5 ? save.actors[0].team : 3 - save.actors[0].team) ||
      ![a.hp, a.x, a.y, a.z, a.yaw, a.pitch, a.armor, a.kills, a.deaths, a.cash, a.damageDealt].every(Number.isFinite) ||
      a.hp < 0 || a.hp > 100 || a.ammo.length !== cap.length || a.reserve.length !== reserveMax.length ||
      !(a.ammo instanceof Int16Array) || !(a.reserve instanceof Int16Array) ||
      !(a.nadeSeen instanceof Map) || !(a.skippedDrops instanceof Set) || !Array.isArray(a.roundDamage))
      throw Error("Invalid actor");
  }
  restoreWalls(save.walls);
  restoreGrenades(save.grenades);
  installBots(rolls);
  Object.assign(s, { voteMs: 0, voteDeadline: 0, drawVotes: 0 }, v);
  if (mapId === "school") setDoors(s.doors, true);
  droppedWeapons.splice(0, droppedWeapons.length, ...save.droppedWeapons);
  botNoiseEvents.splice(0, botNoiseEvents.length, ...save.botNoiseEvents);
  mapPings.splice(0, mapPings.length, ...save.mapPings.filter((pin: MapPing) => pin.goal && (pin.until > s.tick || orderActive(pin))));
  enemySightings.splice(0, enemySightings.length, ...save.enemySightings);
  ({ nextDropId, nextPingId, noiseSerial, tRound, rallyPlan } = save);
  blindPlans.clear();
  save.blindPlans.forEach((plan, id) => blindPlans.set(id, plan));
  for (const a of save.actors) {
    if (a.defuseDrop) a.defuseDrop = droppedWeapons.find(d => d.id === a.defuseDrop!.id);
    if (a.rally && a.rally.plan.serial === rallyPlan?.serial && rallyPlan) a.rally.plan = rallyPlan;
    if (a.duo) {
      const leader = save.actors[a.duo.ids[0]].duo;
      if (leader?.ids[1] === a.id) a.duo = leader;
    }
    Object.assign(actors[a.id], { ctPost: undefined, nadeSound: undefined, allyLoss: undefined,
      heardPositions: [], knownEnemies: undefined, landingTick: 0, landingPower: 0,
      throwWatch: undefined, reserveNade: undefined }, a, { pace: { ...newPace(), ...a.pace } });
    // 旧セーブには購入前の記録がないため、現在額で代用しない。
    actors[a.id].roundStartCash = a.roundStartCash ?? null;
    // 旧セーブで解除装置を落としていたCTにも戻す。
    actors[a.id].hasKit = a.team === 2;
  }
}
