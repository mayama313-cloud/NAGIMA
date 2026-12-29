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

function lobby(t, rp) {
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
    assert.ok(room.join(ws, token, "sapporo", false, token === "host" ? rp : 0));
    return {
      log, close: ws.close,
      send: (type, map) => ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type, map }) })),
      get latest() { return log.findLast(info => !info.waiting); },
    };
  }
  return { created, join };
}

test("a room below Ruby keeps its original map without a draft", t => {
  const { created, join } = lobby(t, 599);
  assert.equal(join("host").latest.map, "sapporo");
  assert.equal(join("peer").latest.map, "sapporo");
  assert.deepEqual(created, ["sapporo"]);
});

for (const rp of [600, 700]) test("private bans survive reconnects at " + rp + " RP", t => {
  const { created, join } = lobby(t, rp);
  let a = join("host");
  assert.equal(a.latest.draft.paired, false);
  const b = join("peer");
  assert.equal(a.latest.draft.paired, true);
  const count = b.log.length;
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
  const other = rp === 600 ? "okinawa" : "egypt";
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
  assert.deepEqual(created, [map]);
});
