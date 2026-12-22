import {
  actors,
  p,
  input,
  state as s,
  start,
  clear,
  mouse,
  tick,
  spread,
  guns,
  cap,
  names,
} from "./game.ts";
import { draw, resize } from "./view.ts";
import { walls } from "./world.ts";
import { listen, music, selectAudio, titles, unlock, volume } from "./audio.ts";
const el = (id: string) => document.getElementById(id)!;
const menu = document.querySelector("main")!,
  home = el("home"),
  settings = el("settings"),
  scope = el("scope"),
  credits = document.querySelector("details")!;
const primary = el("primary") as HTMLSelectElement,
  side = el("side") as HTMLSelectElement,
  track = el("track") as HTMLSelectElement;
const hud = el("hud") as HTMLCanvasElement,
  c = hud.getContext("2d")!;
let running = false,
  started = false,
  bomb = false,
  team = 1,
  changed = false,
  locking = false;
function size() {
  resize();
  hud.width = innerWidth;
  hud.height = innerHeight;
}
size();
window.addEventListener("resize", size);
function options(show: boolean) {
  home.hidden = show;
  settings.hidden = !show;
  el(show ? "creditSlot" : "footSlot").append(credits);
  el("preferences").textContent = show ? "閉じる" : "⚙　設定";
}
el("preferences").onclick = () => options(settings.hidden);
el("back").onclick = () => options(false);
function choose(b: boolean, t: number) {
  bomb = b;
  team = t;
  el("team").hidden = !b;
  el("ffa").classList.toggle("on", !b);
  el("bomb").classList.toggle("on", b);
  el("t").classList.toggle("on", t === 1);
  el("ct").classList.toggle("on", t === 2);
  changed = started && (bomb !== s.bomb || (bomb && p.team !== team));
  el("play").innerHTML =
    (started && !changed ? "戦闘に戻る" : "出撃する") + " <span>⟶</span>";
}
el("ffa").onclick = () => choose(false, team);
el("bomb").onclick = () => choose(true, team);
el("t").onclick = () => choose(true, 1);
el("ct").onclick = () => choose(true, 2);
for (const id of ["sens", "mult", "vol"]) {
  const slider = el(id) as HTMLInputElement;
  slider.oninput = () => {
    const n = slider.valueAsNumber;
    slider.nextElementSibling!.textContent = slider.value;
    if (id === "vol") volume(n);
    else if (id === "sens") input.sens = n;
    else input.mult = n;
  };
}
for (const name of titles) track.add(new Option(name));
for (const mode of ["auto", "free", "synth", "generate", "redo"]) {
  const button = el(mode) as HTMLButtonElement;
  button.onclick = async () => {
    const paid = mode === "generate" || mode === "redo";
    if (
      paid &&
      !confirm(
        titles[track.selectedIndex] +
          " の生成にはクレジットを消費する場合があります。続けますか？",
      )
    )
      return;
    button.disabled = true;
    const label = button.textContent;
    button.textContent = "処理中…";
    await selectAudio(mode, paid ? track.selectedIndex : -1);
    button.disabled = false;
    button.textContent = label;
  };
}
document.addEventListener("pointerdown", unlock);
el("play").onclick = async () => {
  if (locking) return;
  locking = true;
  el("hint").textContent = "";
  try {
    try {
      await document.body.requestPointerLock({ unadjustedMovement: true });
    } catch {
      await document.body.requestPointerLock();
    }
  } catch {
    el("hint").textContent =
      "マウスのロックが拒否されました。少し待って再度クリックしてください。";
  } finally {
    locking = false;
  }
};
let last = 0,
  acc = 0,
  shop = false;
function pause(buy: boolean) {
  shop = buy;
  clear();
  document.exitPointerLock();
}
document.addEventListener("pointerlockchange", () => {
  running = document.pointerLockElement === document.body;
  clear();
  menu.hidden = running;
  music(!running);
  if (running) {
    const first = primary.selectedIndex,
      second = side.selectedIndex + 2;
    const replace = first !== s.primary || second !== s.side;
    s.primary = first;
    s.side = second;
    if (!started || changed) {
      start(bomb, team);
      started = true;
      changed = false;
    } else if (replace) {
      p.gun = first;
      p.reload = p.bloom = s.zoom = 0;
      p.cool = 32;
    }
    last = performance.now();
    acc = 0;
  } else {
    scope.style.display = "none";
    c.clearRect(0, 0, hud.width, hud.height);
    choose(s.bomb, p.team);
    options(!shop);
    shop = false;
  }
});
window.addEventListener("blur", () => {
  if (running) pause(false);
});
document.addEventListener("keydown", (e) => {
  if (!running) {
    if (e.code === "Escape") options(false);
    return;
  }
  e.preventDefault();
  if (e.repeat) return;
  if (!p.hp) {
    if (e.code === "Digit1" || e.code === "Digit2")
      s.primary = primary.selectedIndex = Number(e.code === "Digit2");
    if (e.code === "Digit3" || e.code === "Digit4") {
      side.selectedIndex = Number(e.code === "Digit4");
      s.side = 2 + side.selectedIndex;
    }
    if (e.code.startsWith("Digit")) return;
  }
  input.keys.add(e.code);
  switch (e.code) {
    case "Digit1":
      input.slot = 1;
      break;
    case "Digit2":
      input.slot = 2;
      break;
    case "Space":
      input.jump = true;
      break;
    case "KeyR":
      input.reload = true;
      break;
    case "KeyB":
      pause(true);
      break;
    case "Escape":
      pause(false);
      break;
  }
});
document.addEventListener("keyup", (e) => input.keys.delete(e.code));
document.addEventListener(
  "onpointerrawupdate" in window ? "pointerrawupdate" : "mousemove",
  (e) => {
    if (running) {
      const m = e as MouseEvent;
      mouse(m.movementX, m.movementY);
    }
  },
);
document.addEventListener("mousedown", (e) => {
  if (!running) return;
  if (e.button === 0) input.held = input.shot = true;
  if (e.button === 2) input.zoom = true;
});
document.addEventListener("mouseup", (e) => {
  if (!e.button) input.held = false;
});
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("wheel", () => {
  if (running) input.slot = p.gun < 2 ? 2 : 1;
});
const nums = Array.from({ length: 5000 }, (_, i) => String(i)),
  clock = nums.map(
    (_, i) => Math.floor(i / 60) + ":" + String(i % 60).padStart(2, "0"),
  );
const carriers = names.map((n) => "C4　" + n),
  scores = nums.map((n) => n + " KILLS"),
  rates = nums.map((n) => n + " FPS"),
  ticks = nums.map((n) => n + " TICK");
let fps = 0,
  tps = 0,
  count = 0,
  base = performance.now(),
  steps = 0;
const gold = "#ffc252",
  white = "#ffffff",
  small = "bold 14px Arial",
  large = "bold 26px Arial";
function text(
  str: string,
  x: number,
  y: number,
  color = white,
  font = small,
  align: CanvasTextAlign = "left",
) {
  c.font = font;
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(str, x, y);
}
const map = document.createElement("canvas");
map.width = map.height = 144;
const plan = map.getContext("2d")!;
plan.fillStyle = "#09161dc9";
plan.fillRect(0, 0, 144, 144);
plan.fillStyle = "#7d8c91";
for (const b of walls)
  plan.fillRect(
    72 + (b.x - b.w / 2) * 3,
    72 + (b.z - b.d / 2) * 3,
    b.w * 3,
    b.d * 3,
  );
plan.font = "bold 15px Arial";
plan.fillStyle = "#ffb164";
plan.fillText("A", 22, 49);
plan.fillStyle = "#78e3ee";
plan.fillText("B", 112, 49);
function radar() {
  const x = 91 + p.x * 3,
    y = 118 + p.z * 3;
  c.drawImage(map, 19, 46);
  if (s.bomb) {
    c.fillStyle = "#77edfa";
    for (let j = 1; j < 5; j++) {
      const other = actors[j];
      if (other.hp) c.fillRect(89 + other.x * 3, 116 + other.z * 3, 4, 4);
    }
    if (s.planted || (s.carrier < 0 && p.team === 1)) {
      c.fillStyle = gold;
      c.fillRect(87 + s.bx * 3, 114 + s.bz * 3, 8, 8);
    }
  }
  c.fillStyle = white;
  c.fillRect(x - 3, y - 3, 6, 6);
  c.strokeStyle = white;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + Math.sin(p.yaw) * 11, y - Math.cos(p.yaw) * 11);
  c.stroke();
}
function overlay() {
  const w = hud.width,
    h = hud.height,
    x = w / 2,
    y = h / 2;
  c.clearRect(0, 0, w, h);
  c.fillStyle = "#06121bd9";
  c.fillRect(x - 152, 14, 304, 64);
  c.fillRect(22, h - 85, 218, 60);
  c.fillRect(w - 238, h - 85, 216, 60);
  text("HP", 40, h - 46, gold);
  text(nums[p.hp], 70, h - 45, white, large);
  text("AR", 142, h - 46, gold);
  text(nums[p.armor], 172, h - 45, white, large);
  text(guns[p.gun], w - 220, h - 46, gold);
  text(nums[p.ammo[p.gun]], w - 126, h - 45, white, large);
  text(nums[cap[p.gun]], w - 70, h - 46);
  text(rates[fps], 20, 28);
  text(ticks[tps], 102, 28, gold);
  if (!s.zoom) radar();
  if (s.bomb) {
    text(nums[s.t], x - 124, 47, gold, large);
    text(nums[s.ct], x + 100, 47, "#71dded", large);
    text(
      clock[Math.max(0, Math.ceil(s.time / 128))],
      x,
      45,
      white,
      large,
      "center",
    );
    text(
      s.planted
        ? "C4 設置済み　E 長押しで解除"
        : s.carrier < 0
          ? "C4 回収"
          : carriers[s.carrier],
      x,
      67,
      gold,
      small,
      "center",
    );
    if (s.carrier === 0)
      text("A / B 内で E 長押し", x, 105, white, small, "center");
    if (p.use) {
      c.fillStyle = gold;
      c.fillRect(x - 80, y + 56, (160 * p.use) / (s.planted ? 640 : 384), 5);
    }
  } else {
    text("DEATHMATCH", x, 40, gold, small, "center");
    text(scores[p.kills], x, 66, white, large, "center");
  }
  for (let j = 0; j < 4; j++)
    if (s.expiry[j] > s.tick) {
      c.fillStyle = "#07161dbb";
      c.fillRect(w - 251, 20 + j * 29, 230, 26);
      text(s.log[j], w - 32, 39 + j * 29, white, small, "right");
    }
  if (s.hurt) {
    c.strokeStyle = "#ff382985";
    c.lineWidth = s.hurt;
    c.strokeRect(0, 0, w, h);
  }
  if (s.end || !p.hp) {
    text(
      s.end
        ? s.winner === 1
          ? "T WIN"
          : "CT WIN"
        : s.bomb
          ? "次のラウンドを待機中"
          : "リスポーン中",
      x,
      y - 50,
      gold,
      large,
      "center",
    );
    if (!p.hp) {
      c.fillStyle = "#091518dc";
      c.fillRect(x - 216, y - 18, 432, 76);
      text(
        "次の装備　 1 AK　 2 AWP　 3 Pistol　 4 Deagle",
        x,
        y + 8,
        white,
        small,
        "center",
      );
      text(guns[s.primary], x - 55, y + 40, gold, small, "center");
      text(guns[s.side], x + 55, y + 40, gold, small, "center");
    }
    return;
  }
  if (p.reload) text("RELOADING", x, y + 85, gold, small, "center");
  if (s.zoom) {
    c.fillStyle = "black";
    c.fillRect(0, y, w, 1);
    c.fillRect(x, 0, 1, h);
  } else {
    const gap = 4 + spread(p) * h * 0.58;
    c.fillStyle = "#78ffdb";
    c.fillRect(x - gap - 9, y - 1, 9, 2);
    c.fillRect(x + gap, y - 1, 9, 2);
    c.fillRect(x - 1, y - gap - 9, 2, 9);
    c.fillRect(x - 1, y + gap, 2, 9);
  }
  if (s.hit) {
    c.fillStyle = s.head ? gold : white;
    for (let i = -1; i <= 1; i += 2)
      for (let j = -1; j <= 1; j += 2) c.fillRect(x + i * 7, y + j * 7, 3, 3);
  }
}
function simulate() {
  if (!running) return;
  const now = performance.now();
  acc += Math.min(125, now - last);
  last = now;
  while (acc >= 7.8125) {
    tick();
    steps++;
    acc -= 7.8125;
  }
}
setInterval(simulate, 4);
let scoped = false;
function frame(now: number) {
  if (running) {
    simulate();
    listen();
    overlay();
    count++;
    if (scoped !== !!s.zoom || (s.zoom && scope.style.display !== "block")) {
      scoped = !!s.zoom;
      scope.style.display = scoped ? "block" : "none";
    }
    if (now - base >= 1000) {
      fps = Math.round((count * 1000) / (now - base));
      tps = Math.round((steps * 1000) / (now - base));
      base = now;
      count = steps = 0;
    }
  }
  draw(!started);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
