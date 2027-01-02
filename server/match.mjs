import { duelPositions } from "../src/duel.ts";
import { engineFor } from "./engine.mjs";
import { rollRoomBots } from "./botLevels.mjs";
import { keys } from "../src/wire.ts";
const clamp = (x, max) => Math.min(max, Math.max(0, x));
const poseFields = ["x", "y", "z", "vx", "vz", "yaw", "eye", "step"];
export function createMatch(map, teamLoads, botAverage = 3, oneTap = false) {
  const { Recorder, g, snapshot, grenades, world } = engineFor(map);
  const { actors, state, network } = g;
  const history = [],
    cues = [];
  let fraction = 0,
    round = 0;
  network.active = true;
  g.names[0] = "P1";
  g.names[5] = "P2";
  const recorder = oneTap ? null : new Recorder("オンライン");
  if (oneTap) {
    g.startOneTap(duelPositions(world));
  } else {
    world.getCtAngles();
    g.start(true, 1, rollRoomBots(botAverage, g.botStats), teamLoads?.slice(1));
    if (teamLoads) actors[0].loadId = teamLoads[0];
    recorder.capture();
  }
  state.sound = (id, x, y, z, _self, _ally, actor = -1) =>
    cues.push([id, x, y, z, actor]);
  const lag = [];
  function past(a, ms) {
    if (!history.length) return a;
    const offset = clamp(ms * 0.128, history.length - 1);
    const n = Math.floor(offset),
      t = offset - n;
    const b = history[n][a.id],
      c = history[n + 1]?.[a.id] ?? b;
    const out = {};
    for (const key of poseFields) out[key] = b[key] + (c[key] - b[key]) * t;
    return out;
  }
  network.pose = (a, b) => (a.team === b.team ? b : past(b, lag[a.id].shot));
  network.launch = (a, n) => {
    const age = lag[a.id].launch;
    const origin = past(a, age);
    n.x = origin.x;
    n.y = origin.y + origin.eye - 0.1;
    n.z = origin.z;
    n.vx += (origin.vx - a.vx) * 0.6;
    n.vz += (origin.vz - a.vz) * 0.6;
    let seconds = age / 1000;
    while (seconds > 0) {
      const dt = Math.min(g.dt, seconds);
      if (g.stepProjectile(n, dt)) return true;
      seconds -= dt;
    }
    return false;
  };
  function control(seat, now) {
    const c = seat.command;
    g.selectSeat(seat.id);
    const { input, p } = g;
    const event = c.events.find((e) => e.id === seat.ack + 1);
    const fresh = now - seat.last < 300;
    const mask = fresh ? c.mask : 0;
    input.keys.clear();
    keys.forEach((key, i) => {
      if (mask & (1 << i)) input.keys.add(key);
    });
    input.held = !!(mask & 512);
    // Use the packet clock as a reference so wall-clock skew cancels.
    const age = event
      ? clamp(c.time - event.time + now - (c.received ?? seat.last), 250)
      : 0;
    lag[p.id] = {
      shot: clamp(seat.rtt + age, 250),
      launch: clamp(seat.rtt / 2 + age, 250),
    };
    const aim = event ?? c;
    // Cumulative mouse travel survives skipped commands without cancelling recoil.
    if (
      seat.aim &&
      p.hp &&
      ((!state.end && !state.matchWinner) || g.escapingC4()) &&
      !p.finisher &&
      p.heldBy < 0
    ) {
      input.sens = 1;
      const gain =
        0.002 *
        (state.zoom === 3
          ? input.mult * 0.55
          : state.zoom
            ? input.mult / (state.zoom * 2)
            : 1);
      input.mx = (aim.yaw - seat.aim.yaw) / gain;
      input.my = (seat.aim.pitch - aim.pitch) / gain;
    }
    if (c.seq) seat.aim = aim;
    if (!event) return;
    seat.ack = event.id;
    const k = event.kind;
    if (
      !Number.isInteger(k) ||
      (!p.hp && k !== 1) ||
      !fresh ||
      ((state.end || state.matchWinner) && !(k === 3 && g.escapingC4()))
    )
      return;
    if (k === 1) input.shot = true;
    if (k === 2) input.zoom = true;
    if (k === 3) input.jump = true;
    if (k === 4) input.reload = true;
    if (k === 5) input.pickup = true;
    if (k === 6) input.drop = true;
    if (k === 7) input.toggleLight = true;
    if (k >= 11 && k <= 14) input.slot = k - 10;
    if (k >= 20 && k < 20 + g.guns.length) g.buyWeapon(k - 20);
    if (k >= 30 && k < 30 + grenades.nadeNames.length) g.buyNade(k - 30);
    if (k === 40) g.buyArmor();
    if (k === 41) g.buyBruteArmor();
    if (k === 42) g.buyCrackArmor();
  }
  return {
    g,
    world,
    grenades,
    step(seats, now) {
      cues.length = 0;
      if (oneTap && state.winner) return;
      if (state.intro) {
        // Consume pre-start inputs without firing or moving on the first live frame.
        for (const seat of seats) {
          seat.aim = seat.command;
          for (const e of seat.command.events) if (e.id === seat.ack + 1) seat.ack++;
        }
        state.intro--;
        return;
      }
      if (state.voteMs) {
        g.tick(now);
        return;
      }
      // Movement uses one fixed 60 Hz step. Keep weapon, AI and objective
      // clocks on their original 128 Hz timeline.
      network.moveThisStep = true;
      fraction += 128;
      while (fraction >= 60) {
        fraction -= 60;
        if (round !== state.round) {
          history.length = 0;
          round = state.round;
        }
        history.unshift(
          actors.map(({ x, y, z, vx, vz, yaw, eye, step }) => ({
            x,
            y,
            z,
            vx,
            vz,
            yaw,
            eye,
            step,
          })),
        );
        if (history.length > 34) history.pop();
        for (const seat of seats) control(seat, now);
        g.selectSeat(0);
        g.tick(now);
        if (recorder && !this.recording) {
          recorder.capture();
          if (state.matchWinner && !g.escapingC4()) this.recording = recorder.finish();
        }
        network.moveThisStep = false;
        if (state.voteMs || (oneTap && state.winner)) break;
      }
    },
    snapshot: (id) => snapshot(id, cues),
  };
}
