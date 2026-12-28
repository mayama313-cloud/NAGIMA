import { existsSync, readFileSync } from "node:fs";
import { loadEnv } from "vite";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { unzipSync } from "fflate";
import { setTimeout as sleep } from "node:timers/promises";
export const prompts = [
  "One AK assault rifle shot, dry metallic crack with tight low punch",
  "One powerful bolt action sniper shot, thunderous bass, long outdoor echo",
  "One light 9mm pistol shot, sharp short snap",
  "One heavy magnum pistol shot, deep bark and metallic slide",
  "Single boot footstep on concrete",
  "Short metallic arcade hit confirmation ping",
  "Rifle magazine replacement and bolt click",
  "Single short electronic timer beep",
  "Loopable minimal atmospheric electronic instrumental, distant harbor bells, low pulse, 90 BPM",
  "Short metal weapon draw and safety switch click",
  "One heavy boot landing on concrete with gear rattle",
  "Brief cloth swish and boot push off for jump",
  "Short muffled ballistic vest impact",
  "Clean bright rising two note elimination chime",
  "Triumphant five note crystalline victory fanfare",
  "One boot step on hollow steel loading dock",
];
const packs = [
  ["impact-sounds", "87b4ddecda-1677589768"],
  ["interface-sounds", "fa43c1dd4d-1677589452"],
  ["music-jingles", "f37e530b9e-1677590399"],
];
const patterns = [
  /impactMetalHeavy/i,
  /impactMetalHeavy/i,
  /impactMetalMedium/i,
  /impactMetalHeavy/i,
  /footstep|impactSoft|impactWood/i,
  /impactGlass/i,
  /impactMetalLight/i,
  /confirmation|select|click/i,
  /sci.?fi|steel|hit/i,
];
const root = "public/audio/",
  downloads = new Map(),
  pending = new Map();
async function download(pack) {
  const [name, id] = packs[pack];
  const r = await fetch(
    "https://kenney.nl/media/pages/assets/" +
      name +
      "/" +
      id +
      "/kenney_" +
      name +
      ".zip",
    { signal: AbortSignal.timeout(12000) },
  );
  if (!r.ok) throw Error("CC0 HTTP " + r.status);
  const data = new Uint8Array(await r.arrayBuffer());
  if (data.length > 24000000) throw Error("archive size");
  return unzipSync(data, {
    filter: (f) =>
      f.originalSize < 8000000 &&
      /\.ogg$/i.test(f.name) &&
      !f.name.includes("__MACOSX"),
  });
}
async function free(i) {
  if (i > 8) throw Error("No CC0 mapping");
  const pack = i < 7 ? 0 : i - 7 + 1;
  if (!downloads.has(pack))
    downloads.set(
      pack,
      download(pack).catch((e) => {
        downloads.delete(pack);
        throw e;
      }),
    );
  const files = await downloads.get(pack);
  let names = Object.keys(files).filter((n) => patterns[i].test(n));
  if (!names.length) names = Object.keys(files);
  if (!names.length) throw Error("empty archive");
  const name = names[i % names.length],
    url = "https://kenney.nl/assets/" + packs[pack][0];
  return {
    data: files[name],
    credit: {
      title: name.split("/").pop(),
      author: "Kenney",
      license: "CC0 1.0",
      url,
    },
  };
}
export async function stable(i, key) {
  const body = new FormData(),
    base = "https://api.stability.ai/v2beta/audio/";
  const headers = { Authorization: "Bearer " + key, Accept: "audio/*" };
  for (const [k, v] of Object.entries({
    prompt:
      prompts[i] +
      (i === 8
        ? ""
        : ", isolated dry game sound effect, immediate onset, no music"),
    model: "stable-audio-3",
    duration: i === 8 ? "30" : i === 14 ? "4" : "2",
    steps: "8",
    cfg_scale: "1",
    output_format: "mp3",
  }))
    body.set(k, v);
  const signal = AbortSignal.timeout(150000);
  let r = await fetch(base + "stable-audio/text-to-audio", {
    method: "POST",
    headers,
    body,
    signal,
    redirect: "error",
  });
  if (!r.ok) {
    const detail = (await r.text()).replaceAll(key, "[redacted]").slice(0, 300);
    if (process.env.AUDIO_DIAGNOSTICS === "1") console.error(detail);
    throw Error("Stable HTTP " + r.status);
  }
  if (!r.headers.get("content-type")?.startsWith("audio/")) {
    const { id } = await r.json();
    if (typeof id !== "string" || !/^[\w-]+$/.test(id))
      throw Error("invalid generation id");
    do {
      await sleep(3000, undefined, { signal });
      r = await fetch(base + "results/" + id, {
        headers,
        signal,
        redirect: "error",
      });
    } while (r.status === 202);
  }
  if (!r.ok) throw Error("Stable HTTP " + r.status);
  const data = Buffer.from(await r.arrayBuffer());
  if (
    data.length < 512 ||
    !(
      data.toString("ascii", 0, 3) === "ID3" ||
      (data[0] === 255 && (data[1] & 224) === 224)
    )
  )
    throw Error("invalid MP3");
  return { data };
}
async function save(path, data) {
  await writeFile(path + ".tmp", data);
  await rename(path + ".tmp", path);
}
async function resolveAudio(i, mode, key) {
  let error = "";
  for (const source of ["generated", "free"]) {
    if (mode === "free" && source === "generated") continue;
    const folder = root + source + "/",
      path = folder + i + (source === "generated" ? ".mp3" : ".ogg");
    try {
      await mkdir(folder, { recursive: true });
      let credit;
      try {
        if (mode === "redo" && source === "generated") throw Error();
        if (!(await readFile(path)).length) throw Error();
        if (source === "free")
          credit = JSON.parse(await readFile(path + ".json", "utf8"));
      } catch {
        if (source === "generated" && (!key || mode === "auto")) {
          error = key ? "未生成" : "キー未設定";
          continue;
        }
        const out =
          source === "generated" ? await stable(i, key) : await free(i);
        if (out.credit) {
          credit = out.credit;
          await save(path + ".json", JSON.stringify(credit));
        }
        await save(path, out.data);
      }
      return { source, credit, error, url: "/" + path.slice(7) };
    } catch (e) {
      error +=
        " " +
        (e.message.startsWith("Stable HTTP")
          ? e.message
          : source + " 取得失敗");
    }
  }
  return { source: "synth", error };
}
function install(server) {
  const key =
    process.env.STABILITY_API_KEY ||
    loadEnv("development", process.cwd(), "STABILITY_API_KEY")
      .STABILITY_API_KEY;
  server.middlewares.use("/audio", async (req, res, next) => {
    if (
      !/^\/(generated\/(?:[0-9]|1[0-5])\.mp3|free\/(?:[0-9]|1[0-5])\.ogg)$/.test(
        req.url,
      )
    )
      return next();
    try {
      const data = await readFile(root + req.url.slice(1));
      res
        .writeHead(200, {
          "Content-Type": req.url.endsWith(".mp3") ? "audio/mpeg" : "audio/ogg",
          "Cache-Control": "no-store",
        })
        .end(data);
    } catch {
      next();
    }
  });
  server.middlewares.use("/api/audio", async (req, res) => {
    const host = req.headers.host;
    if (
      req.method !== "POST" ||
      !/^127\.0\.0\.1:\d+$/.test(host) ||
      req.headers.origin !== "http://" + host ||
      req.headers["x-nagima"] !== "1"
    ) {
      res.writeHead(403).end();
      return;
    }
    const match = /^\/(auto|free|generate|redo)\/((?:[0-9]|1[0-5]))$/.exec(
      req.url,
    );
    if (!match) {
      res.writeHead(400).end();
      return;
    }
    const [, mode, id] = match;
    if (!pending.has(id))
      pending.set(
        id,
        resolveAudio(+id, mode, key).finally(() => pending.delete(id)),
      );
    const result = await pending.get(id);
    res
      .writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      .end(JSON.stringify(result));
  });
}
import ts from "typescript";
import { fileURLToPath } from "node:url";
export default {
  resolve: {
    preserveSymlinks: true,
    alias: { "./mapData.ts": fileURLToPath(new URL("./src/browserMaps.ts", import.meta.url)) },
  },
  esbuild: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  build: { target: "esnext", minify: false },
  server: {
    host: "127.0.0.1",
    cors: false,
    watch: { ignored: ["**/public/audio/**"] },
  },
  preview: { host: "127.0.0.1", cors: false },
  plugins: [
    {
      name: "typescript",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith(".ts"))
          return ts.transpileModule(code, {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.ESNext,
            },
          }).outputText;
      },
    },
    {
      name: "local-audio",
      resolveId(id) {
        if (id === "virtual:audio-files") return "\0" + id;
      },
      load(id) {
        if (id === "\0virtual:audio-files")
          return (
            "export const local=" +
            !!this.meta.watchMode +
            "; export default " +
            JSON.stringify(
              prompts.map((_, i) => {
                const generated = "audio/generated/" + i + ".mp3",
                  free = "audio/free/" + i + ".ogg";
                return {
                  generated: existsSync("public/" + generated)
                    ? "/" + generated
                    : "",
                  free:
                    existsSync("public/" + free) &&
                    existsSync("public/" + free + ".json")
                      ? "/" + free
                      : "",
                  credit: existsSync("public/" + free + ".json")
                    ? JSON.parse(
                        readFileSync("public/" + free + ".json", "utf8"),
                      )
                    : null,
                };
              }),
            )
          );
      },
      configureServer: install,
      configurePreviewServer: install,
    },
  ],
};
