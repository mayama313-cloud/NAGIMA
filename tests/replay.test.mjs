import test from "node:test";
import assert from "node:assert/strict";
import { Recorder, Reader, Playhead, speeds } from "../src/replay.ts";
import { autoSave, visible, eviction } from "../src/history.ts";
import { actors, state, start, viewActor, replayHooks, tick, network, input, shoot } from "../src/game.ts";
import { nades } from "../src/grenade.ts";
import { walls, carve, brokenList, mapInfo } from "../src/world.ts";

test("128 Hz transport: exact steps, jumps, reverse and all speeds", () => {
  const h = new Playhead(10000);
  assert.deepEqual(speeds, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  for (const rate of speeds) {
    h.rate = rate;
    h.move(1000);
    h.playing = true;
    h.direction = 1;
    h.advance(1000);
    assert.equal(h.frame, 1000 + 128 * rate);
    h.direction = -1;
    h.advance(1000);
    assert.equal(h.frame, 1000);
    h.step(1);
    h.advance(500);
    assert.equal(h.frame, 1001);
    h.step(-1);
    h.skip(-1);
    assert.equal(h.frame, 360);
    h.skip(1);
    assert.equal(h.frame, 1000);
  }
});

test("history defaults, combined filters, oldest first, protected favourites", () => {
  assert.equal(autoSave("デスマッチ"), false);
  for (const m of ["爆破", "ランク", "オンライン"]) assert.equal(autoSave(m), true);
  const rows = [3, 1, 2].map((date) => ({
    date,
    size: 100,
    heart: date === 1,
    tape: { mode: date === 2 ? "爆破" : "ランク" },
  }));
  assert.deepEqual(eviction(rows, 90, 300), [rows[2]]);
  assert.deepEqual(eviction(rows, 190, 300), [rows[2], rows[0]]);
  assert.throws(() => eviction(rows, 210, 300));
  assert.deepEqual(
    rows.filter((r) => visible(r, "ランク", true)),
    [rows[1]],
  );
  assert.deepEqual(
    rows.filter((r) => visible(r, "爆破", false)),
    [rows[2]],
  );
  assert.deepEqual(
    rows.filter((r) => visible(r, "爆破", true)),
    [],
  );
});

test("random access across keys restores exact ticks, all cameras, walls, grenades and C4", () => {
  network.active = false;
  const rec = new Recorder("爆破");
  start(true, 1);
  let holes;
  try {
    for (let i = 0; i < 1100; i++) {
      state.tick = i;
      state.round = i < 700 ? 1 : 2;
      state.planted = i >= 550 && i < 700;
      if (i === 520) {
        const w = walls.find((w) => w.material.soft > 0);
        carve(w.x, 0.5, w.z, 0.8, 100);
        holes = brokenList.slice();
        assert.ok(holes.length);
      }
      if (i === 700) brokenList.length = 0;
      if (i === 513) nades.push({ x: 2.125, y: 1, z: 1, type: 0, id: 1, age: 2 });
      if (i === 515) nades.length = 0;
      for (const a of actors) {
        a.x = i / 1000 + a.id;
        a.yaw = i / 10000;
        a.hp = i % 100;
      }
      rec.capture();
    }
    const { parts, tape } = rec.finish();
    assert.deepEqual(tape.rounds, [
      { frame: 0, round: 1 },
      { frame: 700, round: 2 },
    ]);
    const bytes = Buffer.concat(parts);
    assert.throws(() => new Reader({ ...tape, version: 99 }, bytes), /v99/);
    const reader = new Reader(tape, bytes);
    for (const i of [1099, 555, 554, 553, 514, 513, 512, 511, 512, 699, 700, 699, 0]) {
      for (let id = 0; id < 10; id++) {
        reader.seek(i, id);
        assert.equal(state.tick, i);
        assert.equal(viewActor().id, id);
        assert.equal(viewActor().x, (i + id * 1000) / 1000);
        assert.equal(viewActor().yaw, i / 10000);
        assert.equal(viewActor().hp, i % 100);
        assert.equal(!!state.planted, i >= 550 && i < 700);
        assert.deepEqual(brokenList, i >= 520 && i < 700 ? holes : []);
        assert.equal(nades.length, i === 513 || i === 514 ? 1 : 0);
      }
    }
  } finally {
    replayHooks.viewer = undefined;
    replayHooks.event = undefined;
    start(false, 1);
  }
});

test("kill markers follow the actual kill log and purchases include tick zero", () => {
  const rec = new Recorder("爆破");
  start(true, 1);
  rec.capture();
  assert.ok(rec.tape.events.some((e) => e.kind === "buy" && e.tick === 0));
  for (let i = 0; i < 18000 && !state.log.length; i++) {
    tick();
    rec.capture();
  }
  const { tape } = rec.finish();
  const kill = tape.events.find((e) => e.kind === "kill");
  assert.ok(kill);
  assert.equal(kill.tick, state.tick);
  assert.equal(tape.names[kill.victim], state.log[0].victim);
  assert.equal(tape.names[kill.actor], state.log[0].killer);
});

test("a shotgun volley plays once from either recorded audio or legacy tracers", () => {
  for (const legacy of [false, true]) {
    start(true, 1);
    const rec = new Recorder("爆破");
    if (legacy) replayHooks.sound = undefined;
    const a = actors[0];
    Object.assign(a, { gun: 4, switchTicks: 0 });
    rec.capture();
    const split = rec.checkpoint().tail.length;
    state.tick++;
    shoot(a);
    rec.capture();
    const { parts, tape } = rec.finish();
    let bytes = Buffer.concat(parts);
    if (legacy) {
      // Both frames end with an empty audio count. Strip those bytes for V1.
      bytes = Buffer.concat([bytes.subarray(0, split - 1), bytes.subarray(split, -1)]);
      tape.bytes = bytes.length;
      delete tape.audioFrom;
    }
    const reader = new Reader(tape, bytes);
    try {
      reader.seek(0, 5);
      reader.seek(1, 5, true);
      assert.equal(reader.sounds.filter(s => s.actor === 0 && s.id === 3).length, 1);
    } finally {
      replayHooks.viewer = undefined;
    }
  }
});

test("audio keeps world positions and actor ids across keys, skips, reverse and POV changes", () => {
  start(true, 1);
  const rec = new Recorder("爆破");
  for (let frame = 0; frame <= 1200; frame++) {
    state.tick = frame;
    if (frame === 511) replayHooks.sound(4, -1.25, 0.08, 12, false, true, 5);
    actors[5].bloom = frame === 512 ? 0.015 : 0;
    if (frame === 512) replayHooks.sound(21, 0, 1, -7, false);
    if (frame === 513) replayHooks.sound(16, 1, 2, 3, true, true, 0);
    if (frame === 900) replayHooks.sound(0, 1, 2, 3, true, true, 0);
    rec.capture();
  }
  const { parts, tape } = rec.finish();
  assert.equal(replayHooks.sound, undefined);
  const reader = new Reader(tape, Buffer.concat(parts));
  try {
    reader.seek(510, 0);
    reader.seek(514, 0, true);
    assert.deepEqual(reader.sounds, [
      { frame: 511, id: 4, actor: 5, x: -1.25, y: 0.08, z: 12 },
      { frame: 512, id: 21, actor: -1, x: 0, y: 1, z: -7 },
      { frame: 513, id: 16, actor: 0, x: 1, y: 2, z: 3 },
    ]);
    reader.seek(514, 5, true);
    assert.equal(reader.sounds.length, 0);
    reader.seek(512, 5, true);
    assert.equal(viewActor().bloom, 0.015);
    assert.equal(reader.sounds.length, 0);
    reader.seek(513, 5);
    assert.equal(viewActor().bloom, 0);
    assert.equal(reader.sounds.length, 0);
    reader.seek(1153, 5, true);
    assert.equal(reader.sounds.length, 0);
    reader.seek(899, 5);
    reader.seek(900, 5, true);
    assert.equal(reader.sounds[0].id, 0);
  } finally {
    replayHooks.viewer = undefined;
  }
});

test("rank checkpoint joins consecutive ticks and rejects stale saves", () => {
  const rec = new Recorder("ランク");
  start(true, 1);
  rec.capture();
  for (let n = 1; n < 600; n++) {
    state.tick = n;
    actors[0].x = n / 1000;
    rec.capture();
  }
  const copy = rec.checkpoint(),
    next = new Recorder("ランク");
  next.capture();
  state.tick++;
  assert.equal(next.resume(copy, rec.parts), false);
  state.tick--;
  assert.equal(next.resume(copy, rec.parts), true);
  state.tick++;
  actors[0].x = 0.601;
  next.capture();
  const { parts, tape } = next.finish();
  const reader = new Reader(tape, Buffer.concat(parts));
  reader.seek(600, 0);
  assert.equal(actors[0].x, 0.601);
  reader.seek(599, 0);
  assert.equal(actors[0].x, 0.599);
  replayHooks.viewer = undefined;
});

test("plant and defuse events use the objective completion tick", () => {
  for (const team of [1, 2]) {
    const rec = new Recorder("爆破");
    start(true, team);
    const { x, z } = mapInfo.sites[0];
    Object.assign(state, {
      carrier: team === 1 ? 0 : -1,
      planted: team === 2,
      bx: x,
      bz: z,
      bombY: 0,
      buyTicks: 0,
    });
    Object.assign(actors[0], {
      x,
      z,
      y: 0,
      vy: 0,
      hasKit: true,
      bombEquipped: team === 1,
      kitEquipped: team === 2,
      use: (team === 1 ? 3 : 5) * 128 - 1,
    });
    input.held = true;
    rec.capture();
    tick();
    rec.capture();
    input.held = false;
    const event = rec.finish().tape.events.at(-1);
    assert.equal(event.kind, team === 1 ? "plant" : "defuse");
    assert.equal(event.tick, 1);
  }
  start(false, 1);
});
