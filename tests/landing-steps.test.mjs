import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// The simulation reads the map once at import time.
for (const map of ["sapporo", "ascent", "okinawa", "egypt", "school"]) {
  test(`${map}: walking jumps onto raised surfaces do not emit footsteps`, () => {
    execFileSync(process.execPath, [fileURLToPath(new URL("./landing-steps.mjs", import.meta.url)), map]);
  });
}
