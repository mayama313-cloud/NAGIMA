import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { connect } from "./room.mjs";
import { createMatch } from "../server/match.mjs";
import { engineFor } from "../server/engine.mjs";
import { tickMs } from "../src/wire.ts";

assert.equal(tickMs, 1000 / 60);
await connect(createMatch, async (room, clients) => {
  async function until(check, limit = 5000) {
    const deadline = Date.now() + limit;
    while (!check()) {
      assert.ok(Date.now() < deadline, String(check));
      await wait(10);
    }
  }
  await until(() => clients.every(c => c.values));
  const { state, DRAW } = room.game.g;
  const views = clients.map(() => engineFor(room.map));
  const both = check => clients.every(({id, values}, i) => {
    views[i].snapshot(id, [], values);
    return check(views[i].g.state);
  });
  const send = (i, round, draw) => clients[i].ws.send(JSON.stringify({
    type: "vote", id: clients[1-i].id, round, draw,
  }));
  for (const round of [24, 30, 36]) {
    Object.assign(state, { round, t: round/2, ct: round/2, end: 1, winner: 2, buyTicks: 0 });
    await until(() => both(s => s.round === round && s.voteMs > 0));
    const frozen = state.tick, deadline = state.voteDeadline;
    const first = round === 30 ? 1 : 0;
    send(first, round, true);
    send(first, round, false);
    send(1-first, round - 6, true);
    await until(() => both(s => s.drawVotes === (1 << clients[first].id)));
    await wait(100);
    assert.equal(state.tick, frozen);
    if (round === 24) send(1, round, false);
    if (round === 36) {
      send(1, round, true);
      await until(() => both(s => s.matchWinner === DRAW));
    } else {
      await until(() => both(s => s.round === round + 1 && !s.voteMs), 17000);
      if (round === 30) assert.ok(Date.now() >= deadline);
    }
    console.log("2/2 clients", round, state.round, state.matchWinner, "elapsed ms", Date.now() - deadline + 15000);
  }
});
