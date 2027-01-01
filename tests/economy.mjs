import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { connect } from "./room.mjs";
import { createMatch } from "../server/match.mjs";
import { engineFor } from "../server/engine.mjs";
import { loads } from "../src/loads.ts";

await connect(createMatch, async (room, clients) => {
  async function until(check) {
    const end = Date.now() + 5000;
    while (!check()) {
      assert.ok(Date.now() < end, String(check));
      await wait(10);
    }
  }
  await until(() => clients.every(c => c.values));
  const views = clients.map(() => engineFor(room.map));
  const { actors, state } = room.game.g;
  assert.ok(actors.every(a => a.roundStartCash === 1500));
  assert.ok(actors.some(a => a.id % 5 && a.cash < a.roundStartCash));
  for (const seat of room.seats) {
    assert.equal(actors[seat.id].loadId, "スタンダード");
    assert.deepEqual(actors.slice(seat.id + 1, seat.id + 5).map(a => a.loadId), seat.bots);
  }
  for (const { id } of clients) {
    const before = room.game.snapshot(id);
    for (const enemy of actors.filter(a => a.team !== actors[id].team)) {
      const { cash, loadId } = enemy;
      enemy.cash = 987654;
      enemy.loadId = loads.find(l => l.name !== loadId).name;
      assert.deepEqual(room.game.snapshot(id), before);
      Object.assign(enemy, { cash, loadId });
    }
  }
  function synced(round) {
    return clients.every(({ id, values }, i) => {
      const view = views[i];
      view.snapshot(id, [], values);
      return view.g.state.round === round && view.g.actors[id].cash === actors[id].cash &&
        view.g.actors[id].loadId === actors[id].loadId;
    });
  }
  function verify() {
    for (const [i, { id }] of clients.entries()) {
      for (const a of actors) {
        const seen = views[i].g.actors[a.id];
        if (a.team === actors[id].team) {
          assert.equal(seen.loadId, a.loadId);
          assert.equal(seen.cash, a.cash);
        } else {
          assert.equal(seen.loadId, null);
          assert.equal(seen.cash, 0);
          assert.equal(seen.roundStartCash, a.roundStartCash);
        }
      }
    }
  }
  await until(() => synced(1));
  verify();
  for (const c of clients)
    c.events.push({ id: 1, kind: 30, time: Date.now(), yaw: c.yaw, pitch: 0 });
  await until(() => clients.every(c => actors[c.id].cash === 1300) && synced(1));
  verify();
  const nextCash = actors.map(a => a.cash + 1000);
  state.end = 1;
  await until(() => synced(2));
  assert.deepEqual(actors.map(a => a.roundStartCash), nextCash);
  verify();
  state.round = 12;
  state.end = 1;
  await until(() => synced(13));
  assert.equal(actors[0].team, 2);
  assert.ok(actors.every(a => a.roundStartCash === 1500));
  verify();
});
console.log("Two WebSocket clients: team economy, purchases, round change and side swap OK");
