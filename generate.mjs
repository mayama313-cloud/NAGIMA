import { prompts, stable } from "./vite.config.mjs";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
const key = process.env.STABILITY_API_KEY;
if (!key) throw Error("STABILITY_API_KEY missing");
const dir = "public/audio/generated";
await mkdir(dir, { recursive: true });
for (const [id, prompt] of prompts.entries()) {
  const path = dir + "/" + id + ".mp3";
  if (id === 8 || existsSync(path)) continue;
  console.log(id, prompt);
  try {
    const { data } = await stable(id, key);
    await writeFile(path + ".tmp", data);
    await rename(path + ".tmp", path);
  } catch (err) {
    console.error(err.message, err.cause?.code ?? "");
    process.exitCode = 1;
    break;
  }
}
