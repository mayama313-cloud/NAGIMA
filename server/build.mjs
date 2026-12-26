import { rollup } from "rollup";
import { stripTypeScriptTypes } from "node:module";
import { writeFile } from "node:fs/promises";

// Bundle the same simulation as the browser. Allocate module state once per
// match, since Workers can share one isolate between multiple Durable Objects.
const bundle = await rollup({
  input: "src/snapshot.ts",
  plugins: [
    {
      name: "typescript",
      transform(code, id) {
        if (id.endsWith(".ts")) return stripTypeScriptTypes(code);
      },
    },
  ],
});
const {
  output: [{ code }],
} = await bundle.generate({ format: "iife", name: "engine" });
await writeFile(
  "server/engine.mjs",
  `export function engineFor(map){
 const location={search:'?arena='+map}
 ${code}
 return engine
}`,
);
await bundle.close();
