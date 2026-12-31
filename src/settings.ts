import { input } from "./game.ts";
import { selectAudio, volume, localAudio } from "./audio.ts";
const el = (id: string) => document.getElementById(id)!;
const labels: Record<string, string> = {
  KeyW: "前進",
  KeyS: "後退",
  KeyA: "左移動",
  KeyD: "右移動",
  Space: "ジャンプ",
  ControlLeft: "しゃがみ",
  ShiftLeft: "歩き",
  KeyR: "リロード",
  KeyF: "武器を拾う",
  KeyG: "銃・投げもの・C4を落とす",
  Mouse0: "射撃",
  Mouse2: "AWP・Boriiik ズーム",
  WheelUp: "前の武器",
  WheelDown: "次の武器",
  Digit1: "メイン武器",
  Digit2: "サブ武器",
  Digit3: "ナイフ",
  Digit4: "投げもの",
  Digit5: "スコアボード",
  KeyE: "設置 / 解除",
  KeyV: "ドアの開閉（中学校）",
  KeyL: "懐中電灯（中学校）",
  KeyM: "全体マップ",
  KeyB: "装備",
  KeyP: "設定",
};
const dead: Record<string, string> = {
  Digit1: "復帰時 AK",
  Digit2: "復帰時 AWP",
  Digit3: "復帰時 Pistol",
  Digit4: "復帰時 Deagle",
  Digit5: "復帰時 BirdStone",
  Digit6: "復帰時 M4A1",
  Digit7: "復帰時 Quarten",
  Digit8: "復帰時 Bowctre",
  Digit9: "復帰時 Boriiik",
};
const defaults = {
  sens: 1,
  mult: 0.75,
  vol: 0.45,
  color: "#78ffdb",
  shape: "十字",
  length: 9,
  width: 2,
  gap: 4,
  outline: true,
  border: 1,
  dot: false,
  dynamic: true,
  scale: 1,
  mode: "auto",
  track: 0,
  fullscreen: false,
  sgcircle: false,
  toxic: false,
  darkness: 1,
};
const cfg = { ...defaults };
const groups = [labels, dead];
const bindings = groups.map((g) =>
  Object.fromEntries(Object.keys(g).map((k) => [k, k])),
);
const storage = "nagima.settings.v2";
function save() {
  try {
    localStorage.setItem(storage, JSON.stringify({ cfg, bindings }));
  } catch {
    el("storage").textContent = "保存できないため、今回のみ有効です";
  }
}
export function cross(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  error: number,
) {
  const gap = cfg.gap + (cfg.dynamic ? error * cfg.scale : 0);
  c.save();
  c.translate(x, y);
  for (const extra of cfg.outline ? [cfg.border, 0] : [0]) {
    c.fillStyle = c.strokeStyle = extra ? "#061115" : cfg.color;
    c.lineWidth = cfg.width + extra * 2;
    if (cfg.shape === "円") {
      c.beginPath();
      c.arc(0, 0, gap + cfg.length / 2, 0, Math.PI * 2);
      c.stroke();
    } else {
      for (let i = 0; i < 4; i++) {
        if (i !== 3 || cfg.shape !== "T")
          c.fillRect(
            gap - extra,
            -cfg.width / 2 - extra,
            cfg.length + 2 * extra,
            c.lineWidth,
          );
        c.rotate(Math.PI / 2);
      }
    }
    if (cfg.dot)
      c.fillRect(
        -cfg.width / 2 - extra,
        -cfg.width / 2 - extra,
        c.lineWidth,
        c.lineWidth,
      );
  }
  c.restore();
}
el("reticle").innerHTML =
  '<canvas id="preview" width="400" height="130"></canvas>' +
  [
    ["色", "color"],
    ["形状", "shape"],
    ["長さ", "length", 1, 18],
    ["太さ", "width", 1, 8],
    ["中央の隙間", "gap", 0, 18],
    ["輪郭", "outline"],
    ["輪郭の太さ", "border", 1, 4],
    ["中央ドット", "dot"],
    ["射撃・移動で拡大", "dynamic"],
    ["拡大量", "scale", 0, 2],
  ]
    .map(
      ([label, id, min, max]) =>
        "<label>" +
        label +
        (id === "shape"
          ? '<select id="shape"><option>十字</option><option>T</option><option>円</option></select>'
          : '<input id="' +
            id +
            '" type="' +
            (id === "color" ? "color" : max ? "range" : "checkbox") +
            '" ' +
            (max
              ? 'min="' +
                min +
                '" max="' +
                max +
                '" step="' +
                (id === "scale" ? 0.1 : 1) +
                '"'
              : "") +
            ">" +
            (max ? "<output></output>" : "")) +
        "</label>",
    )
    .join("");
el("reticle").insertAdjacentHTML(
  "beforebegin",
  '<label>フルスクリーン<input id="fullscreen" type="checkbox"></label>',
);
el("reticle").insertAdjacentHTML(
  "beforebegin",
  '<label>ミッドナイトのとある学校の暗さ<input id="darkness" type="range" min="0" max="1" step="0.1"><output></output></label>',
);
el("reticle").insertAdjacentHTML(
  "beforebegin",
  '<label>SG所持中は拡散範囲の円にする<input id="sgcircle" type="checkbox"></label>',
);
el("reticle").insertAdjacentHTML(
  "beforebegin",
  '<label>トキシックコメント（チャットの煽り）<input id="toxic" type="checkbox"></label>',
);
export const toxicEnabled = () => cfg.toxic;
// 設定がONならBirdStoneの散弾が収まる円を描いて true を返す
export function spreadCircle(
  c: CanvasRenderingContext2D, x: number, y: number, radius: number,
) {
  if (!cfg.sgcircle) return false;
  c.save();
  for (const [width, color] of [[cfg.width + 2, "#061115"], [cfg.width, cfg.color]] as const) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.beginPath();
    c.arc(x, y, radius, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
  return true;
}
export function applyFullscreen() {
  if (cfg.fullscreen && !document.fullscreenElement)
    document.documentElement.requestFullscreen?.().catch(() => {});
}
el("fullscreen").addEventListener("change", () => {
  cfg.fullscreen = (el("fullscreen") as HTMLInputElement).checked;
  applyFullscreen();
});
const preview = (el("preview") as HTMLCanvasElement).getContext("2d")!;
function refresh() {
  input.sens = cfg.sens;
  input.mult = cfg.mult;
  input.darkness = cfg.darkness;
  volume(cfg.vol);
  if (!cfg.fullscreen && document.fullscreenElement)
    document.exitFullscreen().catch(() => {});
  preview.clearRect(0, 0, 400, 130);
  cross(preview, 100, 60, 0);
  cross(preview, 300, 60, 14);
  preview.fillStyle = "#eee";
  preview.textAlign = "center";
  preview.fillText("静止", 100, 122);
  preview.fillText("移動・射撃例", 300, 122);
  for (const mode of ["auto", "free", "synth"])
    el(mode).classList.toggle("on", cfg.mode === mode);
}
let waiting: { group: number; key: string } | undefined;
const display = (key: string) =>
  key
    .replace(/^Key|^Digit/, "")
    .replace("Mouse0", "左クリック")
    .replace("Mouse2", "右クリック");
function render() {
  el("capture").hidden = !waiting;
  el("keys").replaceChildren();
  groups.forEach((g, group) =>
    Object.entries(g).forEach(([key, title]) => {
      const row = document.createElement("div"),
        b = document.createElement("button");
      row.textContent = title;
      b.textContent =
        waiting?.group === group && waiting.key === key
          ? "入力待ち…"
          : keyName(key, group);
      b.onclick = () => {
        waiting = { group, key };
        render();
      };
      row.append(b);
      el("keys").append(row);
    }),
  );
  el("guide").textContent =
    [
      "KeyW",
      "KeyA",
      "KeyS",
      "KeyD",
      "Space",
      "ShiftLeft",
      "ControlLeft",
      "KeyR",
      "KeyF",
      "KeyG",
      "KeyE",
      "KeyV",
      "KeyM",
      "KeyB",
      "Digit3",
      "Digit4",
    ]
      .map((k) => keyName(k) + " " + labels[k])
      .join("　") + "　Esc 設定";
}
export function cancelCapture() {
  waiting = undefined;
  render();
}
export function action(code: string, isDead = false) {
  const map = bindings[+isDead];
  return (
    Object.keys(map).find((k) => map[k] === code) ??
    (code === "ShiftRight" && map.ShiftLeft === "ShiftLeft"
      ? "ShiftLeft"
      : (code === "ControlRight" || code === "KeyC") && map.ControlLeft === "ControlLeft"
        ? "ControlLeft"
        : "")
  );
}
function capture(e: Event, code: string) {
  if (!waiting) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e instanceof KeyboardEvent && e.repeat) return;
  const { group, key } = waiting,
    map = bindings[group];
  if (code !== "Escape") {
    const old = Object.keys(map).find((k) => map[k] === code);
    if (old) map[old] = map[key];
    map[key] = code;
    save();
  }
  cancelCapture();
}
document.addEventListener("keydown", (e) => capture(e, e.code), true);
document.addEventListener(
  "mousedown",
  (e) => capture(e, "Mouse" + e.button),
  true,
);
document.addEventListener(
  "wheel",
  (e) => {
    if (e.deltaY) capture(e, e.deltaY < 0 ? "WheelUp" : "WheelDown");
  },
  { capture: true, passive: false },
);
document.addEventListener("contextmenu", (e) => {
  if (
    !el("settings").hidden &&
    (el("keys").contains(e.target as Node) || e.target === el("capture"))
  )
    e.preventDefault();
});
function resetKeys() {
  bindings.forEach((map) => Object.keys(map).forEach((k) => (map[k] = k)));
  cancelCapture();
  save();
}
function apply(saved: Record<string, unknown>) {
  for (const id of Object.keys(defaults) as (keyof typeof cfg)[]) {
    const val = saved[id];
    if (id === "mode") {
      cfg.mode =
        typeof val === "string" && ["auto", "free", "synth"].includes(val)
          ? val
          : "auto";
      continue;
    }
    const field = el(id) as HTMLInputElement;
    if (id === "track") {
      const track = field as unknown as HTMLSelectElement;
      track.selectedIndex =
        typeof val === "number" &&
        Number.isInteger(val) &&
        val >= 0 &&
        val < track.length
          ? val
          : 0;
      cfg.track = track.selectedIndex;
      track.onchange = () => {
        cfg.track = track.selectedIndex;
        save();
      };
      continue;
    }
    const def = defaults[id];
    if (typeof def === "boolean")
      field.checked = typeof val === "boolean" ? val : def;
    else if (typeof def === "number")
      field.value = String(
        typeof val === "number" && val >= +field.min && val <= +field.max
          ? val
          : def,
      );
    else
      field.value =
        typeof val === "string" &&
        (id === "shape"
          ? ["十字", "T", "円"].includes(val)
          : /^#[\da-f]{6}$/i.test(val))
          ? val
          : def;
    function sync() {
      const value =
        typeof def === "boolean"
          ? field.checked
          : typeof def === "number"
            ? field.valueAsNumber
            : field.value;
      Object.assign(cfg, { [id]: value });
      if (field.type === "range")
        field.nextElementSibling!.textContent = field.value;
    }
    sync();
    field.oninput = () => {
      sync();
      refresh();
      save();
    };
  }
  refresh();
  render();
  selectAudio(cfg.mode);
}
export function source(mode: string) {
  cfg.mode = mode;
  save();
  refresh();
}
export function initSettings() {
  let saved: {
    bindings?: Record<string, string>[];
    cfg?: Record<string, unknown>;
  } | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(storage) || "null");
  } catch {}
  bindings.forEach((map, i) => {
    const g = saved?.bindings?.[i];
    // 後から増えた操作は、保存がなくても他の設定を残して初期値を使う
    const values = Object.keys(map).map((k) => g?.[k] ?? k);
    if (
      values.every(
        (v) =>
          typeof v === "string" &&
          /^[A-Za-z0-9]{1,32}$/.test(v) &&
          v !== "Escape",
      ) &&
      new Set(values).size === values.length
    )
      for (const k in map) map[k] = g?.[k] ?? k;
  });
  apply(saved?.cfg ?? {});
  el("resetKeys").onclick = resetKeys;
  el("reset").onclick = () => {
    apply(defaults);
    resetKeys();
  };
  if (!localAudio) el("generation").hidden = true;
}
export function keyName(key: string, group = 0) {
  const code = bindings[group][key];
  if (!group && key === "ControlLeft" && code === "ControlLeft")
    return action("KeyC") === key ? "C / Ctrl" : "Ctrl";
  return display(code);
}