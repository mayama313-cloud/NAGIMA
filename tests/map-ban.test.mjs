import test from "node:test";
import assert from "node:assert/strict";
import { Room } from "../server/room.mjs";
import { rankedMaps, drawMap } from "../src/mapBan.ts";

test("every pair of bans leaves exactly the unbanned maps in the draw", () => {
  for (const a of rankedMaps) for (const b of rankedMaps) {
    const pool = rankedMaps.filter(id => id !== a && id !== b);
    assert.equal(pool.length, a === b ? 3 : 2);
    assert.deepEqual(pool.map((_, i) => drawMap([a, b], () => (i + 0.5) / pool.length)), pool);
  }
});

function lobby(t) {
  const created = [];
  const room = new Room(map => { created.push(map); return {}; });
  t.after(() => clearTimeout(room.timer));
  function join(token) {
    const log = [];
    const ws = Object.assign(new EventTarget(), {
      readyState: 1,
      send: data => log.push(JSON.parse(data)),
      close: () => ws.dispatchEvent(new Event("close")),
    });
    assert.ok(room.join(ws, token));
    return {
      log, close: ws.close,
      send: (type, map) => ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type, map, load: map }) })),
      get latest() { return log.findLast(info => !info.waiting); },
    };
  }
  return { created, join };
}

for (const other of ["egypt", "okinawa"]) test("mandatory bans and loads survive reconnects with second ban " + other, t => {
  const { created, join } = lobby(t);
  let a = join("host");
  assert.equal(a.latest.draft.paired, false);
  const b = join("peer");
  assert.equal(a.latest.draft.paired, true);
  const count = b.log.length;
  a.send("selectLoad", "スタンダード");
  a.send("ban", "school");
  a.send("confirmMap");
  assert.equal(a.latest.draft.mine, undefined);
  a.send("ban", "egypt");
  a.send("ban", "ascent");
  assert.equal(b.log.length, count);
  a.close();
  a = join("host");
  assert.deepEqual(a.latest.draft, { paired: true, mine: "egypt" });
  assert.deepEqual(b.latest.draft, { paired: true });
  assert.deepEqual(created, []);
  b.send("ban", other);
  const { map } = a.latest.draft;
  assert.ok(rankedMaps.includes(map) && map !== "egypt" && map !== other);
  assert.deepEqual(a.latest.draft, { paired: true, mine: "egypt", theirs: other, map });
  assert.deepEqual(b.latest.draft, { paired: true, mine: other, theirs: "egypt", map });
  b.send("confirmMap");
  assert.equal(b.latest.map, map);
  a.close();
  a = join("host");
  assert.equal(a.latest.draft.map, map);
  a.send("confirmMap");
  assert.equal(a.latest.map, map);
  assert.deepEqual(created, []);
  assert.equal(a.latest.bots.length, 4);
  b.send("selectLoad", "スナイパー");
  a.send("selectLoad", "invalid");
  assert.deepEqual(created, []);
  a.send("selectLoad", "スタンダード");
  assert.deepEqual(created, [map]);
  a.send("selectLoad", "スナイパー");
  const bots = a.latest.bots;
  a.close();
  a = join("host");
  assert.equal(a.latest.load, "スタンダード");
  assert.deepEqual(a.latest.bots, bots);
  assert.deepEqual(created, [map]);
});
