import assert from "node:assert/strict";

const map = process.argv[2];
globalThis.location = { search: "?arena=" + map };
const { start, state, p, tick, input, network, movementTuning, footstepTuning, botNoiseEvents } =
  await import("../src/game.ts");
const { floorAt, mapId } = await import("../src/world.ts");
assert.equal(mapId, map);

// Start x, z, yaw and minimum rise. Approach the cars from the side and downhill.
const courses = {
  sapporo: [[-25.15, -15.5, Math.PI / 2, 0.99], [21.5, -17.15, Math.PI, 0.7]],
  ascent: [[11.85, -19.5, Math.PI / 2, 1.09]],
  okinawa: [[12.85, -26.5, Math.PI / 2, 1.09]],
  egypt: [[16.5, -13.85, 0, 1.09]],
  school: [[-5.15, -23.5, Math.PI / 2, 0.89]],
};

for (const online of [false, true]) {
  network.active = online;
  for (const [x, z, yaw, rise] of courses[map]) {
    start(false, 1);
    state.count = 1;
    const y = floorAt(x, z);
    const { walkSpeed } = movementTuning;
    // Simulate a previous sprint with enough stride accumulated to make the next run audible.
    Object.assign(p, { x, y, z, yaw, vx: Math.sin(yaw) * walkSpeed, vz: -Math.cos(yaw) * walkSpeed,
      step: footstepTuning.stepDistance, runSeconds: footstepTuning.quietSeconds,
      runLead: footstepTuning.quietLead });
    const heard = [];
    state.sound = id => heard.push(id);
    input.keys.clear();
    input.keys.add("KeyW");
    input.keys.add(online ? "ShiftRight" : "ShiftLeft");
    input.jump = true;
    tick();
    assert.ok(p.vy > 0);
    for (let i = 1; i < 128 && p.vy; i++) {
      // Tuck the legs in flight to clear the taller crates while still holding walk.
      if (map !== "sapporo" && i === (online ? 8 : 17)) input.keys.add("ControlLeft");
      tick();
    }
    const context = JSON.stringify({ map, online, x, z, y, landed: p.y });
    assert.equal(p.vy, 0, context);
    assert.ok(p.y - y >= rise, context);
    for (let i = 0; i < 5; i++) tick();
    const movementSound = id => [4, 15, 10, 11].includes(id);
    assert.deepEqual(heard.filter(movementSound), [], context);
    assert.deepEqual(botNoiseEvents.filter(e => e.actor === p.id && movementSound(e.id)), [], context);

    // Walk back off the edge without jumping. There is no jumpPace on this descent.
    input.keys.delete("ControlLeft");
    input.keys.delete("KeyW");
    input.keys.add("KeyS");
    let falling = false;
    for (let i = 0; i < 160; i++) {
      tick();
      falling ||= p.vy < 0;
      if (falling && !p.vy) break;
    }
    assert.ok(falling && !p.vy && p.y < y + 0.3, context);
    assert.deepEqual(heard.filter(movementSound), [], context);
    assert.deepEqual(botNoiseEvents.filter(e => e.actor === p.id && movementSound(e.id)), [], context);
  }

  if (map === "ascent") {
    // A long fall still has its own impact sound. Running afterwards resumes the stride.
    start(false, 1);
    state.count = 1;
    Object.assign(p, { x: -4.5, y: 5, z: 11, yaw: 0, step: footstepTuning.stepDistance,
      runSeconds: footstepTuning.quietSeconds, runLead: footstepTuning.quietLead });
    input.keys.clear();
    input.keys.add("KeyW");
    input.keys.add("ShiftLeft");
    for (let i = 0; i < 130 && p.y > 0; i++) tick();
    assert.equal(p.y, 0);
    assert.deepEqual(botNoiseEvents.map(e => e.id), [10]);
    input.keys.delete("ShiftLeft");
    for (let i = 0; i < 25; i++) tick();
    assert.deepEqual(botNoiseEvents.map(e => e.id), [10, 4]);
  }
}
