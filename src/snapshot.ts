import * as g from "./game.ts";
import { loads } from "./loads.ts";
import * as grenades from "./grenade.ts";
import * as world from "./world.ts";
export { g, grenades, world };
export { Recorder } from "./replay.ts";

const actorFields =
  "team x y z vx vy vz bufferedJump jumpCharge jumpPace airSeconds landingTick landingPower yaw pitch eye hp armor dead kills deaths damageDealt gun primaryGun sideGun cool switchTicks knifeOwned knifeEquipped nade nadeEquipped chargeTicks blind nadeBought knifeCooldown knifeSwing reload bloom burst recoilPitch recoilYaw recoilTicks step runSeconds runLead safe tag use flash finisher finisherTarget heldBy apexCrouch apexCrouchUsed sniperScopeTarget sniperScopeUntil bombEquipped kitEquipped hasKit".split(
    " ",
  );
const chargeFields = "x y z dx dy dz".split(" ");
const matchFields =
  "tick time round buyTicks t ct carrier bx bz bombY planted site end winner matchWinner voteMs drawVotes intro".split(
    " ",
  );
const uiFields = "zoom spectate kills killFx ace hit hurt head".split(" ");
const effects = [g.tracers, g.impacts, g.bloodHits, grenades.blasts];
const effectFields = effects.map((list) => Object.keys(list[0]));
const booleanFields = new Set(
  "knifeOwned knifeEquipped bombEquipped kitEquipped hasKit nadeEquipped nadeBought apexCrouch apexCrouchUsed planted ace head dud".split(
    " ",
  ),
);
export type Cue = number[];
// Symmetric layout for the float delta stream. Keep frequently changing
// variable-length lists after fixed fields to avoid shifting actor offsets.
export function snapshot(id: number, cues: Cue[], source?: number[]) {
  const values = source ?? [];
  let cursor = 0;
  function num(value = 0) {
    if (source) return source[cursor++];
    values.push(value);
    return value;
  }
  function fields(row: any, keys: string[]) {
    for (const key of keys) {
      const v = num(Number(row[key] ?? 0));
      if (source) row[key] = booleanFields.has(key) ? !!v : v;
    }
  }
  function list(items: any[], keys: string[]) {
    const n = num(items.length);
    if (source) items.length = n;
    for (let i = 0; i < n; i++) fields((items[i] ??= {}), keys);
  }
  const s = g.state;
  const round = s.round;
  fields(s, matchFields);
  if (world.mapId === "school") {
    const lights = num(g.actors.reduce((bits, a) => bits | (+a.lightOn << a.id), 0));
    if (source) for (const a of g.actors) a.lightOn = !!(lights & (1 << a.id));
    const mask = num(s.doors);
    const positions = world.doorPos.map(pos => num(pos));
    if (source) {
      s.doors = mask;
      world.setDoors(mask, positions);
    }
  }
  fields(source || !id ? s : g.screens[1], uiFields);
  for (const a of g.actors) {
    fields(a, actorFields);
    fields(a.chargeRay, chargeFields);
    for (const block of [a.ammo, a.reserve])
      for (let i = 0; i < block.length; i++) {
        const v = num(block[i]);
        if (source) block[i] = v;
      }
    for (let i = 1; i <= Math.max(25, s.round); i++) {
      const v = num(a.roundDamage[i]);
      if (source) a.roundDamage[i] = v;
    }
  }
  // 全員の所属を復元してから読む。陣営交代時も送信先の味方だけに現在額とロードを送る。
  for (const a of g.actors) {
    if (a.team === g.actors[id].team) {
      const cash = num(a.cash);
      const load = num(loads.findIndex(item => item.name === a.loadId));
      if (source) {
        a.cash = cash;
        a.loadId = loads[load]?.name ?? null;
        a.roundStartCash = null;
      }
    } else {
      const initial = num(a.roundStartCash ?? -1);
      if (source) {
        a.cash = 0;
        a.loadId = null;
        a.roundStartCash = initial < 0 ? null : initial;
      }
    }
  }
  for (let k = 0; k < effects.length; k++) {
    const pool = effects[k];
    for (let i = 0; i < pool.length; i++) {
      const e = pool[i];
      const serial = num(e.serial);
      if (serial) fields(e, effectFields[k]);
      else if (source) e.serial = 0;
    }
  }
  const count = num(world.brokenList.length);
  if (source && (round !== s.round || count < world.brokenList.length))
    world.resetWalls();
  for (let i = 0; i < count; i++) {
    const at = num(world.brokenList[i]);
    if (source && i >= world.brokenList.length) {
      world.brokenList.push(at);
      world.broken[at] = 255;
      const grid = world.mapSize / world.VOXEL;
      const wall = world.wallAtVoxel(
        at % grid,
        Math.floor(at / grid) % world.LEVELS,
        Math.floor(at / grid / world.LEVELS),
      );
      world.wallDamage.version++;
      if (wall) {
        wall.carved = true;
        wall.version = world.wallDamage.version;
      }
    }
  }
  list(g.droppedWeapons, "id gun nade x y z ammo reserve".split(" "));
  list(grenades.nades, "id type owner team x y z vx vy vz age dud stuck fuse".split(" "));
  list(grenades.zones, "type owner x y z age life r clearedUntil".split(" "));
  const logs = num(s.log.length);
  if (source) s.log.length = 0;
  for (let i = 0; i < logs; i++) {
    const item = s.log[i];
    const killer = num(g.names.indexOf(item?.killer)),
      victim = num(g.names.indexOf(item?.victim));
    const weapon = item?.weapon ?? "";
    const len = num(weapon.length);
    let label = "";
    for (let j = 0; j < len; j++)
      label += String.fromCharCode(num(weapon.charCodeAt(j)));
    const head = !!num(+item?.head),
      expiry = num(item?.expiry);
    if (source)
      s.log.push({
        killer: g.names[killer],
        victim: g.names[victim],
        weapon: label,
        head,
        expiry,
        ally: g.actors[killer]?.team === g.p.team,
      });
  }
  const sounds = num(cues.length);
  for (let i = 0; i < sounds; i++) {
    const cue = cues[i];
    const [sound, x, y, z, actor] = [0, 1, 2, 3, 4].map((j) => num(cue?.[j]));
    if (source && (actor === id || ![5, 12, 13, 14, g.jumpChargeSound].includes(sound)))
      s.sound(
        sound,
        x,
        y,
        z,
        actor === id,
        g.actors[actor]?.team === g.p.team,
        actor,
      );
  }
  return values;
}
