import test from "node:test";
import { execFileSync } from "node:child_process";

// world.ts selects its map at import time. Isolate each map from the shared test process.
for (const arena of ["okinawa", "school"]) {
  test(`smoke stays between floors in ${arena}`, () => {
    execFileSync(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      globalThis.location = { search: "?arena=${arena}" };
      const { SMOKE, zones, smokeHeight, smokeBlocks, inSmoke } = await import("./src/grenade.ts");
      const school = "${arena}" === "school";
      const x = school ? 0 : -22, z = school ? 27 : -17;
      const upperZ = school ? z - 16 : z, upperY = school ? 0 : 2.7;
      const smoke = { type: SMOKE, x, y: 0, z, r: 3, age: 100, life: 2304 };
      zones.push(smoke);
      const check = (height, row, expected) => {
        assert.equal(inSmoke(x, height, row), expected);
        assert.equal(smokeBlocks(x - 4, height, row, x + 4, height, row), expected);
      };
      assert.equal(smokeHeight(smoke), school ? 3 : 2.4);
      check(1.6, z, true);
      check(upperY + 0.3, upperZ, false);
      assert.ok(smokeBlocks(x, 1, z, x, upperY + 1, upperZ));
      Object.assign(smoke, { y: upperY, z: upperZ });
      check(1.7, z, false);
      check(upperY + 1.6, upperZ, true);
      smoke.clearedUntil = 120;
      check(upperY + 1.6, upperZ, false);
    `], { cwd: new URL("../", import.meta.url) });
  });
}
