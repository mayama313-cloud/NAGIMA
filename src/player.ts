import { Reader, Playhead, speeds, hz } from "./replay.ts";
import { recording, clock } from "./history.ts";
import { draw, resize } from "./view.ts";
import { actors, state, guns } from "./game.ts";
import { inSmoke, nadeNames } from "./grenade.ts";

export async function play(id: string) {
  const [entry, blob] = await recording(id);
  if (!entry || !blob) throw Error("履歴が削除されたかデータがありません");
  const t = entry.tape,
    reader = new Reader(t, new Uint8Array(await blob.arrayBuffer()));
  const head = new Playhead(t.frames);
  let seat = entry.seat;
  const bar = document.createElement("div");
  bar.id = "transport";
  bar.innerHTML = `
    <div class="transportInfo"><b>REPLAY</b> 全員の視点・装備・イベントを公開中（ロード非表示）
    <output id="replayTime"></output></div>
    <div id="trackMarks"></div>
    <input type="range" id="seekReplay" min="0" value="0" step="1" aria-label="再生位置">
    <div class="transportActions">
      <select id="pov" aria-label="視点"></select>
      <button id="jumpBack">−5秒</button><button id="prevTick">−1 tick</button>
      <button id="reverse">逆再生</button><button id="pauseReplay" class="yellow">一時停止</button>
      <button id="nextTick">+1 tick</button><button id="jumpNext">+5秒</button>
      <select id="rate" aria-label="再生速度"></select><button id="exitReplay">履歴に戻る</button>
    </div>`;
  const status = document.createElement("div");
  status.id = "watchStatus";
  const tint = document.createElement("div");
  tint.id = "watchTint";
  document.body.append(bar, status, tint);
  document.getElementById("preflight")!.hidden = true;
  const el = (id: string) => document.getElementById(id)!;
  const pov = el("pov") as HTMLSelectElement,
    rate = el("rate") as HTMLSelectElement;
  for (const [i, name] of t.names.entries())
    pov.add(new Option(name + (i === entry.seat ? "（自分）" : ""), String(i)));
  pov.value = String(seat);
  for (const v of speeds) rate.add(new Option(v + "×", String(v)));
  rate.value = "1";
  const seek = el("seekReplay") as HTMLInputElement,
    marks = el("trackMarks");
  seek.max = String(head.end);
  const percent = (n: number) => (100 * n) / Math.max(1, head.end) + "%";
  for (const { frame, round } of t.rounds) {
    const line = document.createElement("span");
    line.style.left = percent(frame);
    line.textContent = round ? "R" + round : "DM";
    marks.append(line);
  }
  const labels = { kill: "キル", plant: "設置", defuse: "解除", buy: "購入" };
  const events = t.events.map((e) => ({
    frame: e.tick - t.start,
    kind: e.kind,
    actor: e.actor,
    label:
      t.names[e.actor] +
      " " +
      labels[e.kind] +
      " " +
      (e.victim === undefined ? "" : t.names[e.victim]) +
      " " +
      (e.item ?? ""),
  }));
  let last = performance.now(),
    dirty = true;
  function update() {
    dirty = true;
    last = performance.now();
  }
  const jump = (frame: number) => {
    head.move(frame);
    update();
  };
  const lanes: number[] = [];
  for (const e of events) {
    if (e.kind !== "kill") continue;
    const mark = document.createElement("button");
    if (e.actor === entry.seat) mark.className = "mine";
    mark.style.left = percent(e.frame);
    const x = (e.frame / Math.max(1, head.end)) * marks.clientWidth;
    let lane = lanes.findIndex((last) => x - last >= 9);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = x;
    mark.style.bottom = lane * 8 + "px";
    mark.title = clock(e.frame) + " " + e.label;
    mark.setAttribute("aria-label", mark.title);
    mark.onclick = () => {
      head.playing = false;
      jump(e.frame);
    };
    marks.append(mark);
  }
  marks.style.height = 16 + 8 * lanes.length + "px";
  pov.onchange = () => {
    seat = +pov.value;
    update();
  };
  rate.onchange = () => {
    head.rate = +rate.value;
    update();
  };
  seek.oninput = () => jump(+seek.value);
  let resume = false;
  seek.onpointerdown = () => {
    resume = head.playing;
    head.playing = false;
    update();
  };
  seek.onpointerup = seek.onpointercancel = () => {
    head.playing = resume;
    update();
  };
  el("jumpBack").onclick = () => {
    head.skip(-1);
    update();
  };
  el("jumpNext").onclick = () => {
    head.skip(1);
    update();
  };
  el("prevTick").onclick = () => {
    head.step(-1);
    update();
  };
  el("nextTick").onclick = () => {
    head.step(1);
    update();
  };
  el("reverse").onclick = () => {
    head.direction *= -1;
    head.playing = true;
    update();
  };
  el("pauseReplay").onclick = () => {
    if (!head.playing && head.frame === (head.direction > 0 ? head.end : 0))
      head.move(head.direction > 0 ? 0 : head.end);
    head.playing = !head.playing;
    update();
  };
  const exit = () => parent.postMessage("replayExit", location.origin);
  el("exitReplay").onclick = exit;
  window.onkeydown = (e) => {
    if (e.key === "Escape") exit();
  };
  window.onresize = () => {
    resize();
    update();
  };
  function render() {
    reader.seek(head.frame, seat);
    const a = actors[seat];
    const held = a.bombEquipped
      ? "C4"
      : a.kitEquipped
        ? "解除キット"
        : a.knifeEquipped
          ? "ナイフ"
          : a.nadeEquipped
            ? nadeNames[a.nade]
            : guns[a.gun] + " " + a.ammo[a.gun] + "/" + a.reserve[a.gun];
    const action = a.use
      ? "　" +
        (state.planted ? "解除" : "設置") +
        " " +
        Math.floor((a.use * 100) / ((state.planted ? 5 : 3) * hz)) +
        "%"
      : "";
    const recent = events
      .filter((e) => e.frame <= head.frame && head.frame - e.frame < 3 * hz)
      .slice(-3);
    status.textContent =
      t.names[seat] +
      "　HP " +
      a.hp +
      "　防具 " +
      a.armor +
      "　" +
      held +
      action +
      (state.bomb
        ? "　T " +
          state.t +
          " − " +
          state.ct +
          " CT　R" +
          state.round +
          (state.planted ? "　C4 " : "　") +
          clock(Math.max(0, state.buyTicks || state.time))
        : "") +
      "\n" +
      recent.map((e) => e.label).join("\n");
    tint.style.background = a.blind
      ? "rgba(255,255,255," + Math.min(1, a.blind / 160) + ")"
      : inSmoke(a.x, a.y + a.eye, a.z)
        ? "#aab2b4f2"
        : "transparent";
    el("scope").style.display = state.zoom ? "block" : "none";
    tint.classList.toggle(
      "aim",
      a.hp > 0 && !a.blind && !a.knifeEquipped && !a.nadeEquipped && !a.bombEquipped && !a.kitEquipped,
    );
    seek.value = String(head.frame);
    el("replayTime").textContent = clock(head.frame) + " / " + clock(head.end) + "　tick " + state.tick;
    el("pauseReplay").textContent = head.playing ? "一時停止" : "再生";
    el("reverse").textContent = head.direction === 1 ? "逆再生" : "順再生";
    draw(false, 0);
    dirty = false;
  }
  render();
  last = performance.now();
  function frame(now: number) {
    head.advance(Math.max(0, now - last));
    last = now;
    try {
      if (dirty || head.frame !== reader.frame) render();
      requestAnimationFrame(frame);
    } catch (e) {
      status.textContent = "再生を続けられません　" + String(e);
    }
  }
  requestAnimationFrame(frame);
}
