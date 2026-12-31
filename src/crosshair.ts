import { type actors, shotgunCone, spread } from "./game.ts";
import { nadeTuning } from "./grenade.ts";

export const crosshairDefaults = {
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
  sgcircle: false,
};
export type Crosshair = typeof crosshairDefaults;
export const settingsKey = "nagima.settings.v2";

export function crosshairSnapshot(source: Partial<Crosshair>): Crosshair {
  const result = { ...crosshairDefaults };
  for (const key of Object.keys(result) as (keyof Crosshair)[]) {
    const value = source[key];
    if (typeof value !== typeof result[key]) continue;
    if (typeof value === "number" && (!Number.isFinite(value) || value < 0 || value > 18)) continue;
    if (key === "color" && !/^#[0-9a-f]{6}$/i.test(String(value))) continue;
    Object.assign(result, { [key]: value });
  }
  return result;
}

export function replayCrosshair(saved?: Crosshair) {
  if (saved) return crosshairSnapshot(saved);
  try {
    return crosshairSnapshot(JSON.parse(localStorage.getItem(settingsKey) || "null")?.cfg ?? {});
  } catch {
    return { ...crosshairDefaults };
  }
}

export function cross(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  error: number,
  cfg: Crosshair,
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

function spreadCircle(
  c: CanvasRenderingContext2D, x: number, y: number, radius: number, cfg: Crosshair,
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

export function drawCrosshair(
  c: CanvasRenderingContext2D, v: (typeof actors)[number], zoom: number, cfg: Crosshair,
) {
  const { width: w, height: h } = c.canvas;
  const x = w / 2, y = h / 2;
  if (zoom && zoom !== 3) {
    c.fillStyle = "black";
    c.fillRect(0, y, w, 1);
    c.fillRect(x, 0, 1, h);
  } else if (zoom !== 3 && v.blind <= 0) {
    if (v.nadeEquipped) {
      // グレネード所持時：大きな十字クロスヘア
      const gap = 14;
      const len = 36;
      c.save();
      c.lineCap = "round";

      // 縁取り
      c.strokeStyle = "#000000a6";
      c.lineWidth = 4.5;
      c.beginPath();
      c.moveTo(x - gap - len, y); c.lineTo(x - gap, y);
      c.moveTo(x + gap, y);       c.lineTo(x + gap + len, y);
      c.moveTo(x, y - gap - len); c.lineTo(x, y - gap);
      c.moveTo(x, y + gap);       c.lineTo(x, y + gap + len);
      c.stroke();

      // 十字本体
      c.strokeStyle = "#ffc252";
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(x - gap - len, y); c.lineTo(x - gap, y);
      c.moveTo(x + gap, y);       c.lineTo(x + gap + len, y);
      c.moveTo(x, y - gap - len); c.lineTo(x, y - gap);
      c.moveTo(x, y + gap);       c.lineTo(x, y + gap + len);
      c.stroke();

      if (v.chargeTicks) {
        const beats = Math.ceil(v.chargeTicks / nadeTuning.chargeBeatTicks);
        c.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          c.strokeStyle = i <= 3 - beats ? (beats === 1 ? "#ffbe49" : "#71fff2") : "#0009";
          c.beginPath();
          const angle = -Math.PI / 2 + i * Math.PI * 2 / 3;
          c.arc(x, y, 24, angle + 0.09, angle + Math.PI * 2 / 3 - 0.09);
          c.stroke();
        }
      }
      // 中心ドット
      c.fillStyle = "#ffffff";
      c.beginPath();
      c.arc(x, y, 2, 0, Math.PI * 2);
      c.fill();
      c.restore();
    } else {
      // 画角76度で、角度(ラジアン)を画面上の半径(px)に直す
      if (v.gun !== 4 || v.knifeEquipped ||
          !spreadCircle(c, x, y, (Math.tan(shotgunCone(v)) * h) / 2 / Math.tan((38 * Math.PI) / 180), cfg))
        cross(c, x, y, spread(v) * h * 0.58, cfg);
    }
  }
}
