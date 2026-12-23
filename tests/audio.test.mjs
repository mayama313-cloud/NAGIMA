import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { zipSync } from "fflate";
import config from "../vite.config.mjs";
test("proxy origin guard, cache, 402 CC0 fallback and offline synthesis (mock HTTP)", async () => {
  const cwd = process.cwd(),
    dir = await mkdtemp(cwd + "/node_modules/audio-test-");
  const original = global.fetch,
    old = process.env.STABILITY_API_KEY;
  try {
    process.chdir(dir);
    process.env.STABILITY_API_KEY = "mock-only";
    let api,
      hits = 0;
    config.plugins
      .find((p) => p.name === "local-audio")
      .configureServer({
        middlewares: {
          use(path, handler) {
            if (path === "/api/audio") api = handler;
          },
        },
      });
    const call = async (url, origin = "http://127.0.0.1:5173") => {
      let code, data;
      await api(
        {
          url,
          method: "POST",
          headers: { origin, host: "127.0.0.1:5173", "x-nagima": "1" },
        },
        {
          writeHead(status) {
            code = status;
            return this;
          },
          end(raw) {
            data = raw;
          },
        },
      );
      assert.ok(!data?.includes("mock-only"));
      return data ? JSON.parse(data) : code;
    };
    global.fetch = async (url, init) => {
      hits++;
      assert.equal(init.headers.Authorization, "Bearer mock-only");
      return new Response(Buffer.from("ID3" + "0".repeat(600)), {
        headers: { "Content-Type": "audio/mpeg" },
      });
    };
    assert.equal(await call("/generate/0", "https://example.org"), 403);
    assert.equal(await call("/generate/16"), 400);
    assert.equal((await call("/generate/0")).source, "generated");
    assert.equal((await call("/generate/0")).source, "generated");
    assert.equal(hits, 1);
    assert.equal((await readFile("public/audio/generated/0.mp3")).length, 603);
    global.fetch = async (url) =>
      url.startsWith("https://kenney.nl/")
        ? new Response(zipSync({ "impactMetalHeavy.ogg": new Uint8Array([1]) }))
        : new Response(null, { status: 402 });
    const backup = await call("/generate/1");
    assert.equal(backup.source, "free");
    assert.equal(backup.credit.author, "Kenney");
    assert.match(backup.error, /402/);
    global.fetch = async () => {
      throw Error("offline");
    };
    assert.equal((await call("/generate/8")).source, "synth");
  } finally {
    global.fetch = original;
    if (old === undefined) delete process.env.STABILITY_API_KEY;
    else process.env.STABILITY_API_KEY = old;
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
});
