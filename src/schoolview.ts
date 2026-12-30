// ミッドナイトの中学校の見た目。座標はすべて「帯の座標」で作り、頂点シェーダーで各階を積み重ねる
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { schoolDoors, doorKinds, doorLeaves, schoolLayout, sinkColumns, rooms, stairs, schoolInfo, surfaceAt, covered,
  bandOfZ, bandRow, lift, CEILING, FLOOR, DOOR_HEIGHT } from "./school.ts";
import { doorPos, wallDamage } from "./world.ts";
import { zones, MOLOTOV } from "./grenade.ts";
import { actors, tracers, impacts, viewActor, flashlight, state as s } from "./game.ts";

// ---- 階の積み重ねと、距離で真っ暗になる霧 ----
export function installSchoolShader() {
  T.ShaderChunk.project_vertex = T.ShaderChunk.project_vertex.replace(
    "mvPosition = modelViewMatrix * mvPosition;",
    `#ifdef NO_LIFT
  mvPosition = modelViewMatrix * mvPosition;
#else
  vec4 schoolPos = modelMatrix * mvPosition;
  float floorNo = clamp(3.0 - floor((schoolPos.z + 32.0) / 16.0), 0.0, 3.0);
  schoolPos.y += floorNo * ${FLOOR.toFixed(1)};
  schoolPos.z += floorNo * 16.0 - 23.0;
  mvPosition = viewMatrix * schoolPos;
#endif`);
  // 影の参照位置にも頂点描画と同じ階の変換を適用する。
  T.ShaderChunk.worldpos_vertex = T.ShaderChunk.worldpos_vertex.replace(
    "worldPosition = modelMatrix * worldPosition;",
    `#ifdef NO_LIFT
      worldPosition = modelMatrix * worldPosition;
    #else
      worldPosition = schoolPos;
    #endif`);
  // 奥行きでなく実際の距離で暗くする（画面の端だけ遠くが見えないように）
  T.ShaderChunk.fog_vertex = "#ifdef USE_FOG\n  vFogDepth = length(mvPosition.xyz);\n#endif";
}
// 視点に付いている物（手・武器）は積み重ねない
export function noLift(root: T.Object3D) {
  root.traverse((o) => {
    const mesh = o as T.Mesh;
    if (!mesh.isMesh) return;
    const copy = (m: T.Material) => {
      const c = m.clone() as T.ShaderMaterial;
      c.defines = { ...c.defines, NO_LIFT: 1 };
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
  });
}

// ---- 模様 ----
function canvasTexture(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void, repeat = true) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext("2d")!);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function speckle(c: CanvasRenderingContext2D, n: number, colors: string[], size = 2) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = colors[i % colors.length];
    c.fillRect(rand() * c.canvas.width, rand() * c.canvas.height, size, size);
  }
}
const lambert = (map: T.Texture, color = 0xffffff) => new T.MeshLambertMaterial({ map, color });
function makeMaterials() {
  // 1枚の模様が2m四方
  const wood = canvasTexture(256, 256, (c) => {
    for (let i = 0; i < 16; i++) {
      c.fillStyle = ["#a8783f", "#b08046", "#9d6f3a", "#b8894e"][(i * 7) % 4];
      c.fillRect(i * 16, 0, 16, 256);
      c.fillStyle = "#5d3f20";
      c.fillRect(i * 16, 0, 1, 256);
      c.fillRect(i * 16, (i * 83) % 256, 16, 1);
      c.strokeStyle = "#8b5f30";
      c.beginPath();
      c.moveTo(i * 16 + 4 + rand() * 8, 0);
      c.bezierCurveTo(i * 16 + rand() * 16, 80, i * 16 + rand() * 16, 170, i * 16 + 4 + rand() * 8, 256);
      c.stroke();
    }
  });
  const lino = canvasTexture(256, 256, (c) => {
    c.fillStyle = "#9fae9b";
    c.fillRect(0, 0, 256, 256);
    speckle(c, 2200, ["#8d9c8a", "#b3c0ae", "#7f8b7c"]);
    c.fillStyle = "#7b8878";
    c.fillRect(0, 0, 256, 1);
    c.fillRect(0, 0, 1, 256);
  });
  const concrete = canvasTexture(256, 256, (c) => {
    c.fillStyle = "#8c8d8a";
    c.fillRect(0, 0, 256, 256);
    speckle(c, 2600, ["#7c7d7a", "#9b9c98", "#6f716e"]);
    c.fillStyle = "#5c5e5b";
    c.fillRect(0, 0, 256, 2);
    c.fillRect(0, 0, 2, 256);
  });
  const tile = canvasTexture(256, 256, (c) => {
    c.fillStyle = "#77746c";
    c.fillRect(0, 0, 256, 256);
    speckle(c, 1500, ["#6a675f", "#88847b"]);
    c.fillStyle = "#4d4b45";
    for (let i = 0; i < 256; i += 32) {
      c.fillRect(i, 0, 2, 256);
      c.fillRect(0, i, 256, 2);
    }
  });
  const plaster = canvasTexture(256, 256, (c) => {
    c.fillStyle = "#e6e0cc";
    c.fillRect(0, 0, 256, 256);
    speckle(c, 1400, ["#dcd5bf", "#efe9d7"]);
  });
  const wainscot = canvasTexture(256, 128, (c) => {
    for (let i = 0; i < 16; i++) {
      c.fillStyle = i % 3 ? "#9a7248" : "#8e6840";
      c.fillRect(i * 16, 0, 16, 128);
      c.fillStyle = "#5c4329";
      c.fillRect(i * 16, 0, 1, 128);
    }
    c.fillStyle = "#5c4329";
    c.fillRect(0, 0, 256, 8);
    c.fillRect(0, 118, 256, 10);
  });
  const ceiling = canvasTexture(256, 256, (c) => {
    c.fillStyle = "#d9d9d2";
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = "#9a9a94";
    for (let x = 8; x < 256; x += 16) for (let y = 8; y < 256; y += 16) c.fillRect(x, y, 2, 2);
    c.fillRect(0, 0, 256, 2);
    c.fillRect(0, 0, 2, 256);
    c.fillRect(128, 0, 2, 256);
  });
  return {
    wood: lambert(wood), lino: lambert(lino), concrete: lambert(concrete), tile: lambert(tile),
    plaster: lambert(plaster), wainscot: lambert(wainscot), ceiling: lambert(ceiling),
  };
}

// ---- 形を素材ごとにまとめる ----
const flat = new Map<number, T.MeshLambertMaterial>();
const colorMaterial = (color: number) =>
  flat.get(color) ?? flat.set(color, new T.MeshLambertMaterial({ color })).get(color)!;
const batches = new Map<T.Material, T.BufferGeometry[]>();
function put(m: T.Material, g: T.BufferGeometry) {
  (batches.get(m) ?? batches.set(m, []).get(m)!).push(g);
}
function cuboid(color: number | T.Material, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
  const g = new T.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  if (ry) g.rotateY(ry);
  put(typeof color === "number" ? colorMaterial(color) : color, g.translate(x, y, z));
}
function rod(color: number, x: number, y: number, z: number, radius: number, h: number, segments = 10) {
  put(colorMaterial(color), new T.CylinderGeometry(radius, radius, h, segments).translate(x, y, z));
}
// 向き：0=+z（南）を向く、π=北、π/2=東、-π/2=西。模様は実寸で繰り返す
function wallFace(m: T.Material, x: number, y: number, z: number, w: number, h: number, ry: number, tile = 2) {
  const g = new T.PlaneGeometry(w, h).rotateY(ry).translate(x, y, z),
    pos = g.getAttribute("position"), uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++)
    uv.setXY(i, (Math.abs(Math.sin(ry)) > 0.5 ? pos.getZ(i) : pos.getX(i)) / tile, m === mats.wainscot ? uv.getY(i) : pos.getY(i) / tile);
  put(m, g);
}
function flatFace(m: T.Material, x: number, y: number, z: number, w: number, d: number, down = false) {
  const g = new T.PlaneGeometry(w, d).rotateX(down ? Math.PI / 2 : -Math.PI / 2).translate(x, y, z),
    pos = g.getAttribute("position"), uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2, pos.getZ(i) / 2);
  put(m, g);
}
// 文字や絵を貼った板
function poster(x: number, y: number, z: number, w: number, h: number, ry: number,
  paint: (c: CanvasRenderingContext2D, W: number, H: number) => void, glow = 0) {
  const W = 512, H = Math.max(64, Math.round((512 * h) / w)),
    map = canvasTexture(W, H, (c) => paint(c, W, H), false);
  const m = glow ? new T.MeshBasicMaterial({ map, color: new T.Color().setScalar(glow), side: T.DoubleSide })
    : new T.MeshLambertMaterial({ map, alphaTest: 0.5 });
  put(m, new T.PlaneGeometry(w, h).rotateY(ry).translate(x, y, z));
  return m;
}
const words = (bg: string, fg: string, lines: string[], border = "") =>
  (c: CanvasRenderingContext2D, W: number, H: number) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    if (border) {
      c.strokeStyle = border;
      c.lineWidth = 18;
      c.strokeRect(9, 9, W - 18, H - 18);
    }
    c.fillStyle = fg;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const size = Math.min((H * 0.8) / lines.length, (W * 0.9) / Math.max(...lines.map((l) => l.length)));
    c.font = `bold ${size}px sans-serif`;
    lines.forEach((l, i) => c.fillText(l, W / 2, (H * (i + 0.5)) / lines.length, W * 0.94));
  };
// 夜の窓。月明かりは設定と関係なく一定
function nightWindow(x: number, y: number, z: number, w: number, h: number, ry: number) {
  const nx = Math.sin(ry), nz = Math.cos(ry), along = Math.abs(nz) > 0.5;
  poster(x + nx * 0.012, y, z + nz * 0.012, w, h, ry, (c, W, H) => {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0b1530");
    g.addColorStop(1, "#22365c");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    speckle(c, 50, ["#cfd8ff", "#8d9cc8"], 2);
    c.fillStyle = "#060a14";
    for (let i = 0; i < W; i += 40) c.fillRect(i, H * (0.78 + rand() * 0.14), 40, H);
    for (let i = 0; i < 14; i++) {
      c.fillStyle = "#ffd56a";
      c.fillRect(rand() * W, H * (0.93 + rand() * 0.06), 3, 3);
    }
  }, 0.55).name = "nightWindow";
  const bar = (dx: number, dy: number, bw: number, bh: number) =>
    cuboid(0xaeb4b8, x + (along ? dx : 0) + nx * 0.035, y + dy, z + (along ? 0 : dx) + nz * 0.035,
      along ? bw : 0.05, bh, along ? 0.05 : bw);
  for (const dx of [-w / 2, -w / 6, w / 6, w / 2]) bar(dx, 0, 0.05, h);
  for (const dy of [-h / 2, h / 4, h / 2]) bar(0, dy, w + 0.05, 0.05);
  bar(0, -h / 2 - 0.05, w + 0.2, 0.07); // 窓台
}

let mats: ReturnType<typeof makeMaterials>;

// ---- 壊せる家具（当たり判定の箱と同じ大きさで描く） ----
type Add = (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => void;
export function paintSchoolWall(b: { x: number; z: number; w: number; d: number; h: number; kind?: string }, add: Add) {
  const k = bandOfZ(b.z), x0 = b.x - b.w / 2, z0 = b.z - b.d / 2, kind = b.kind;
  if (kind === "#" || kind === "U" || kind === "R") return;
  const cells = (paint: (x: number, z: number, i: number) => void) => {
    for (let i = 0; i < b.w; i++)
      for (let j = 0; j < b.d; j++) paint(x0 + i + 0.5, z0 + j + 0.5, Math.abs(Math.round((x0 + i) * 7 + (z0 + j) * 13)));
  };
  const legs = (x: number, z: number, w: number, d: number, h: number, color: number, t = 0.035) => {
    for (const u of [-1, 1]) for (const v of [-1, 1]) add(x + (u * w) / 2, h / 2, z + (v * d) / 2, t, h, t, color);
  };
  const bagColors = [0x1f2a44, 0x2b2b2b, 0x6b2f36, 0x2f4a3a];
  if (kind === "d") cells((x, z, i) => {
    // 机は黒板（東）側、椅子は後ろ
    add(x + 0.17, 0.72, z, 0.46, 0.04, 0.68, 0xc9975a);
    add(x + 0.19, 0.64, z, 0.38, 0.11, 0.6, 0x7d858a);
    legs(x + 0.17, z, 0.38, 0.6, 0.7, 0x8a9399);
    add(x - 0.25, 0.43, z, 0.38, 0.04, 0.4, 0xb9854a);
    legs(x - 0.25, z, 0.3, 0.32, 0.42, 0x8a9399, 0.03);
    for (const v of [-0.17, 0.17]) add(x - 0.44, 0.6, z + v, 0.03, 0.34, 0.03, 0x8a9399);
    add(x - 0.43, 0.71, z, 0.035, 0.14, 0.4, 0xb9854a);
    if (i % 3) {
      add(x + 0.14, 0.42, z + 0.4, 0.3, 0.3, 0.11, bagColors[i % 4]);
      add(x + 0.14, 0.63, z + 0.36, 0.03, 0.14, 0.08, 0x404044);
    }
    if (i % 4 === 1) {
      add(x + 0.14, 0.755, z - 0.1, 0.2, 0.025, 0.27, 0xd9e4ee);
      add(x + 0.2, 0.748, z + 0.17, 0.02, 0.015, 0.19, 0x2d6cc0);
    }
  });
  else if (kind === "t") cells((x, z) => {
    add(x, 0.96, z, 0.96, 0.08, 0.96, 0x8a5c32);
    add(x, 0.46, z, 0.86, 0.92, 0.9, 0x6f4a2a);
    for (const y of [0.3, 0.55, 0.8]) add(x - 0.44, y, z, 0.02, 0.02, 0.6, 0x3c2716);
    add(x, 1.025, z - 0.22, 0.26, 0.05, 0.34, 0x243a5e);
    add(x + 0.1, 1.04, z + 0.22, 0.22, 0.08, 0.28, 0xe9e5d6);
  });
  else if (kind === "V") cells((x, z, i) => {
    add(x - 0.1, 0.5, z, 0.8, 1, 0.98, 0xa87a48);
    add(x + 0.31, 0.5, z, 0.02, 0.04, 0.98, 0x6b4a2a);
    for (const v of [-0.245, 0.245]) for (const y of [0.25, 0.74]) {
      add(x + 0.305, y, z + v, 0.02, 0.4, 0.42, 0x3a2a1a);
      if ((i + (v > 0 ? 1 : 0) + (y > 0.5 ? 2 : 0)) % 3 === 0) add(x + 0.34, y - 0.05, z + v, 0.1, 0.28, 0.33, bagColors[i % 4]);
    }
  });
  else if (kind === "Z") cells((x, z) => {
    if (k === 3) {
      add(x, 0.8, z, 0.9, 1.6, 0.9, 0x8d9698);
      add(x, 1.76, z, 1, 0.28, 1, 0x6c7678);
      return;
    }
    add(x, 0.95, z, 0.9, 1.9, 0.92, 0x9aa9a0);
    add(x + 0.455, 0.95, z, 0.01, 1.8, 0.02, 0x55625a);
    for (let y = 1.55; y < 1.8; y += 0.07) add(x + 0.458, y, z, 0.01, 0.025, 0.6, 0x55625a);
  });
  else if (kind === "M") cells((x, z, i) => {
    add(x, 1.88, z, 1, 0.05, 1, 0x8c6a44);
    add(x, 0.94, z, 0.12, 1.84, 0.98, 0x8c6a44);
    for (const y of [0.1, 0.46, 0.82, 1.18, 1.54]) {
      add(x, y - 0.06, z, 0.96, 0.035, 0.98, 0xa98456);
      for (const side of [-1, 1]) for (const v of [-0.24, 0.24]) {
        const full = (i + side + Math.round(y * 9) + Math.round(v * 9)) % 4;
        if (!full) continue;
        for (const q of [-0.08, 0.08]) {
          add(x + side * 0.27, y + 0.005, z + v + q, 0.28, 0.09, 0.11, 0xe8e8e2);
          add(x + side * 0.39, y + 0.015, z + v + q, 0.05, 0.1, 0.115, [0xc0392b, 0x2e6fb7, 0x2f8f5b][k % 3]);
        }
      }
    }
    for (const v of [-0.49, 0, 0.49]) add(x, 0.94, z + v, 0.96, 1.84, 0.025, 0x8c6a44);
  });
  else if (kind === "D") {
    // 標本棚の枠と背板
    for (const y of [0.035, 1.915]) add(b.x, y, b.z, 0.96, 0.07, 0.96, 0x694b31);
    for (const dx of [-0.45, 0.45]) for (const dz of [-0.45, 0.45])
      add(b.x + dx, 0.975, b.z + dz, 0.06, 1.81, 0.06, 0x694b31);
    add(b.x - 0.45, 0.975, b.z, 0.05, 1.81, 0.9, 0xa58760);
    // 棚と標本を同じ破壊対象にする。
    const { x, z } = b;
    if (z < rowZ(k, 4)) {
      add(x, 0.94, z - 0.06, 0.03, 1.74, 0.03, 0x55595c);
      add(x, 1.72, z, 0.2, 0.2, 0.2, 0xe6e0cc);
      for (const u of [-0.04, 0.04]) add(x + u, 1.73, z + 0.105, 0.04, 0.035, 0.02, 0x16140f);
      add(x, 1.52, z, 0.44, 0.04, 0.08, 0xe6e0cc);
      for (let i = 0; i < 6; i++) add(x, 1.45 - i * 0.065, z, 0.3 - i * 0.022, 0.022, 0.14, 0xe6e0cc);
      add(x, 0.98, z, 0.26, 0.1, 0.12, 0xe6e0cc);
      for (const u of [-0.09, 0.09]) add(x + u, 0.5, z, 0.05, 0.86, 0.05, 0xe6e0cc);
      for (const u of [-0.2, 0.2]) add(x + u, 1.16, z, 0.04, 0.68, 0.04, 0xe6e0cc);
    } else {
      add(x, 0.435, z, 0.4, 0.73, 0.4, 0x6f4a2a);
      add(x, 1.15, z, 0.24, 0.7, 0.34, 0xd6a98a);
      add(x + 0.125, 1.17, z - 0.075, 0.015, 0.55, 0.14, 0xa8453c);
      for (const [y, dz, color] of [[1.32, 0.07, 0xc85b50], [1.14, 0.09, 0x8a4a3a], [0.96, 0.07, 0xd99a86]])
        add(x + 0.13, y, z + dz, 0.03, 0.14, 0.13, color);
      add(x, 1.62, z, 0.2, 0.24, 0.2, 0xd6a98a);
    }
  }
  else if (kind === "F") {
    add(b.x, 0.45, b.z, b.w, 0.9, 0.96, 0xc9cfd2);
    for (const u of [-0.96, 0.96]) add(b.x + u, 1.48, b.z, 0.08, 1.16, 0.96, 0xc9cfd2);
    add(b.x, 2.13, b.z, b.w, 0.14, 0.96, 0xc9cfd2);
    add(b.x, 1.48, b.z - 0.44, b.w - 0.16, 1.16, 0.08, 0x41525a);
  }
  else if (kind === "G") cells((x, z, i) => {
    add(x + 0.3, 0.95, z, 0.36, 1.9, 0.98, 0x6d767c);
    for (const y of [0.1, 0.55, 1, 1.45, 1.86]) add(x, y, z, 0.9, 0.04, 0.98, 0x8b949a);
    for (const v of [-0.48, 0.48]) add(x, 0.95, z + v, 0.9, 1.9, 0.03, 0x6d767c);
    for (let n = 0; n < 12; n++)
      add(x - 0.25 + (n % 2) * 0.22, 0.22 + Math.floor(n / 4) * 0.45 + ((n + i) % 3) * 0.015, z - 0.33 + (n % 4) * 0.22, 0.11, 0.2 + ((n + i) % 3) * 0.03, 0.11,
        [0x7a4a22, 0x3d7a63, 0xb9c9d2, 0x2f5b8f][(n + i) % 4]);
  });
  else if (kind === "L") {
    add(b.x, 0.87, b.z, b.w, 0.06, b.d, 0x1c2023);
    add(b.x, 0.42, b.z, b.w - 0.16, 0.84, b.d - 0.2, 0x9b6f43);
    for (let x = x0 + 0.5; x < x0 + b.w; x += 0.5) add(x, 0.44, b.z + b.d / 2 - 0.095, 0.02, 0.7, 0.01, 0x55391f);
    add(b.x, 0.902, b.z, 0.42, 0.006, 0.34, 0x8f9a9f); // 流し
    add(b.x, 0.907, b.z, 0.34, 0.006, 0.26, 0x4c575d);
    add(b.x, 0.99, b.z - 0.22, 0.04, 0.18, 0.04, 0xbcc6ca);
    add(b.x, 1.07, b.z - 0.15, 0.04, 0.035, 0.16, 0xbcc6ca);
    for (const u of [-0.7, 0.7]) add(b.x + u, 0.93, b.z, 0.05, 0.06, 0.05, 0xc9a227); // ガス栓
    for (let n = 0; n < 3; n++) add(x0 + 0.3 + n * 0.11, 0.98, b.z + 0.22, 0.06, 0.15, 0.06, 0x9fd0d8);
  } else if (kind === "A") {
    add(b.x + 0.2, 0.86, b.z, b.w - 0.5, 0.3, b.d, 0x0d0d10);
    add(b.x + 0.2, 1.04, b.z, b.w - 0.56, 0.06, b.d - 0.06, 0x17171c);
    for (const [u, v] of [[-0.9, -0.8], [-0.9, 0.8], [1.3, 0]]) add(b.x + u, 0.36, b.z + v, 0.12, 0.72, 0.12, 0x0d0d10);
    add(x0 + 0.3, 0.76, b.z, 0.34, 0.1, b.d - 0.1, 0x0d0d10);
    add(x0 + 0.24, 0.815, b.z, 0.19, 0.02, b.d - 0.25, 0xf1eee4);
    for (let n = 0; n < 26; n++) if (![2, 6].includes(n % 7)) add(x0 + 0.28, 0.835, b.z - 0.82 + n * 0.064, 0.11, 0.02, 0.028, 0x111111);
    add(x0 - 0.02, 0.45, b.z, 0.32, 0.08, 0.7, 0x141418); // 椅子
    add(x0 - 0.02, 0.22, b.z, 0.08, 0.42, 0.5, 0x141418);
  } else if (kind === "m") cells((x, z) => {
    add(x - 0.2, 0.43, z, 0.38, 0.05, 0.4, 0xb9854a);
    legs(x - 0.2, z, 0.3, 0.32, 0.42, 0x555b60, 0.03);
    add(x - 0.39, 0.63, z, 0.04, 0.34, 0.38, 0xb9854a);
    add(x + 0.26, 0.38, z, 0.025, 0.76, 0.025, 0x222529);
    add(x + 0.26, 0.82, z, 0.03, 0.26, 0.42, 0x222529);
    add(x + 0.242, 0.83, z, 0.006, 0.21, 0.32, 0xece8da);
  });
  else if (kind === "w") {
    add(b.x, 0.79, b.z + 0.1, b.w, 0.12, 0.8, 0xc3cbce);
    add(b.x, 0.845, b.z + 0.08, b.w - 0.2, 0.015, 0.52, 0x7e898f);
    add(b.x, 0.37, b.z + 0.2, b.w - 0.1, 0.74, 0.55, 0x9aa4a8);
    for (let x = x0 + 0.5; x < x0 + b.w; x++) {
      add(x, 0.98, b.z + 0.38, 0.04, 0.26, 0.04, 0xdfe6e9);
      add(x, 1.1, b.z + 0.28, 0.04, 0.04, 0.22, 0xdfe6e9);
      add(x + 0.22, 0.9, b.z + 0.4, 0.11, 0.1, 0.09, 0xd9d46a); // せっけん
    }
  } else if (kind === "H") {
    if (b.x < -2) {
      // 貯水タンク
      for (let n = 0; n < 8; n++) {
        const half = (b.w / 2) * Math.cos(((n - 3.5) / 8.5) * Math.PI * 0.8);
        add(b.x, 0.5 + n * 0.21, b.z, half * 2, 0.21, half * 2, n % 3 ? 0xbfc3b4 : 0x9da192);
      }
      add(b.x, 0.36, b.z, 3.5, 0.1, 3.5, 0x54585a);
      legs(b.x, b.z, 3, 3, 0.32, 0x54585a, 0.2);
    } else
      for (const u of [-1, 1]) for (const v of [-1, 1]) {
        add(b.x + u, 1.1, b.z + v, 1.8, 2.2, 1.8, 0x9aa19c);
        for (let y = 0.3; y < 2; y += 0.16) add(b.x + u, y, b.z + v + 0.91, 1.4, 0.05, 0.02, 0x3d4442);
      }
  } else {
    add(b.x, 0.45, b.z, b.w, 0.08, 0.6, 0x8a6a45);
    for (const dx of [-0.8, 0.8]) add(b.x + dx, 0.6, b.z - 0.27, 0.045, 0.38, 0.045, 0x4c5254);
    add(b.x, 0.82, b.z - 0.3, b.w, 0.16, 0.08, 0x8a6a45);
    for (const u of [-b.w / 2 + 0.15, b.w / 2 - 0.15]) add(b.x + u, 0.22, b.z, 0.08, 0.44, 0.5, 0x4c5254);
  }
}

// ---- 校舎 ----
const rowZ = (k: number, r: number) => bandRow(k) - 32 + r; // 教室の最初の行から r 行目の北の端
function buildShell() {
  const at = (c: number, r: number) => schoolLayout[r]?.[c] ?? "#";
  for (let r = 0; r < 64; r++)
    for (let c = 0; c < 64; c++) {
      const x = c - 31.5, z = r - 31.5, k = bandOfZ(z), ch = at(c, r);
      if (ch !== "#") {
        if (ch === "U") continue;
        const surface = surfaceAt(x, z);
        if (surface !== "stair")
          flatFace(mats[surface === "wood" ? "wood" : surface === "lino" ? "lino" : surface === "entrance" ? "tile" : "concrete"], x, 0.001, z, 1, 1);
        if (covered(x, z)) flatFace(mats.ceiling, x, CEILING - 0.001, z, 1, 1, true);
        continue;
      }
      for (const [dc, dr, ry] of [[1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2], [0, 1, 0], [0, -1, Math.PI]]) {
        if (c + dc < 0 || c + dc > 63 || r + dr < 0 || r + dr > 63 || bandOfZ(z + dr) !== k || at(c + dc, r + dr) === "#") continue;
        const fx = x + dc * 0.5, fz = z + dr * 0.5;
        const boundary = c === 0 || c === 63 || (r % 16 === 0) || r % 16 >= 14;
        if (k === 3 && boundary) {
          wallFace(mats.concrete, fx, 0.55, fz, 1, 1.1, ry);
          cuboid(0x70736f, fx, 1.13, fz, dc ? 0.16 : 1, 0.09, dc ? 1 : 0.16);
          // フェンス
          for (const y of [1.6, 2.1, 2.55]) cuboid(0x6f7a7c, fx, y, fz, dc ? 0.035 : 1, 0.035, dc ? 1 : 0.035);
          for (let t = -0.375; t < 0.5; t += 0.25) cuboid(0x6f7a7c, fx + (dr ? t : 0), 1.86, fz + (dc ? t : 0), 0.018, 1.44, 0.018);
          continue;
        }
        const outside = k === 3;
        wallFace(outside ? mats.concrete : mats.wainscot, fx, 0.5, fz, 1, 1, ry);
        wallFace(outside ? mats.concrete : mats.plaster, fx, 2, fz, 1, 2, ry);
        wallFace(mats.concrete, fx, 3.25, fz, 1, 0.5, ry);
        cuboid(0x4f3a24, fx + dc * 0.015, 0.06, fz + dr * 0.015, dc ? 0.03 : 1, 0.12, dc ? 1 : 0.03); // 巾木
      }
    }
  // 塔屋の屋根
  for (const { c, k } of stairs)
    if (k === 2) cuboid(mats.concrete, c - 30.5, 3.25, rowZ(3, 4), 5, 0.12, 8);
}
function buildStairs() {
  for (const { c, k } of stairs) {
    const x = c - 32, south = rowZ(k, 8), north = rowZ(k, 4);
    for (let i = 0; i < 10; i++) {
      const low = (1.75 * (i + 1)) / 10, high = 1.75 + low;
      // 上り（左）と、踊り場からの折り返し（右）
      for (const [cx, top, z, edge] of [[x + 0.5, low, south - 0.4 * i - 0.2, 0.18], [x + 2.5, high, north + 0.4 * i + 0.2, -0.18]]) {
        const tall = Math.min(top, 0.36);
        cuboid(mats.concrete, cx, top - tall / 2, z, 1, tall, 0.4);
        cuboid(0x3f4a47, cx, top + 0.004, z + edge, 0.96, 0.012, 0.055); // 滑り止め
      }
    }
    cuboid(mats.concrete, x + 1.5, 1.6, rowZ(k, 3), 3, 0.3, 2);
    // 中央の壁の両側と、外側の壁の手すり
    const slope = Math.atan(1.75 / 4), length = Math.hypot(4, 1.75);
    for (const [hx, y, rx] of [[x + 1 - 0.07, 1.78, slope], [x + 0.07, 1.78, slope], [x + 2 + 0.07, 3.52, -slope], [x + 3 - 0.07, 3.52, -slope]])
      cuboid(0x6b4426, hx, y, (south + north) / 2, 0.06, 0.06, length, rx);
    // 折り返しの下の物入れ
    wallFace(mats.wainscot, x + 2.5, 1.5, south - 0.02, 1, 3, 0);
    cuboid(0x74553a, x + 2.5, 1, south - 0.01, 0.82, 2, 0.02);
    cuboid(0xc9b25a, x + 2.22, 1, south + 0.012, 0.05, 0.14, 0.03);
    poster(x + 2.5, 2.3, south + 0.005, 0.75, 0.26, 0, words("#f2efe2", "#222", ["物入れ"]));
    // 上の階の吹き抜けの手すりと床の端（上の階の帯に置く）
    const uz1 = rowZ(k + 1, 8);
    for (let t = 0.04; t < 1; t += 0.23) cuboid(0x59636a, x + t, 0.55, uz1 - 0.04, 0.04, 1.1, 0.04);
    cuboid(0x6b4426, x + 0.5, 1.12, uz1 - 0.04, 1, 0.07, 0.08);
    wallFace(mats.concrete, x + 1.5, 3.25, south, 3, 0.5, Math.PI);
    for (const [band, label] of [[k, `${k + 1}F → ${k === 2 ? "屋上" : `${k + 2}F`}`], [k + 1, `↓ ${k + 1}F`]] as const)
      if (band < 3) poster(x + 1.5, 2.55, rowZ(band, 2) + 0.012, 1.3, 0.42, 0, words("#22543d", "#fff", [label]), 0.45);
  }
}
function buildDoorFrames() {
  schoolDoors.forEach(([x, z, w, d], i) => {
    const across = w >= d, len = Math.max(w, d), face = 0.5 * Math.min(w, d);
    const part = (dx: number, y: number, length: number, h: number, thick: number, color: number | T.Material, out = 0) =>
      cuboid(color, x + (across ? dx : out), y, z + (across ? out : dx), across ? length : thick, h, across ? thick : length);
    // 欄間
    part(0, (DOOR_HEIGHT + CEILING) / 2, len, CEILING - DOOR_HEIGHT, Math.min(w, d) - 0.02, mats.plaster);
    part(0, 3.25, len, 0.5, Math.min(w, d), mats.concrete);
    for (const side of [-1, 1]) {
      part(0, 2.66, len - 0.3, 0.42, 0.02, 0x7b93a0, side * face);
      for (const t of [-len / 4, 0, len / 4]) part(t, 2.66, 0.05, 0.46, 0.04, 0x6b4a2a, side * face);
      part(side * (len / 2 - 0.03), DOOR_HEIGHT / 2, 0.08, DOOR_HEIGHT, 0.08, 0x6b4a2a, face);
    }
    part(0, DOOR_HEIGHT + 0.04, len, 0.1, 0.16, 0x6b4a2a, face);
    if (doorKinds[i].kind === "slide") {
      // 敷居と、戸が滑っていく側のレール
      const dir = doorKinds[i].dir;
      part((dir * len) / 2, 0.012, len * 2, 0.012, 0.035, 0xaab0b3, face + 0.07);
      part((dir * len) / 2, DOOR_HEIGHT + 0.02, len * 2, 0.04, 0.05, 0x8a9093, face + 0.07);
    }
  });
}

// ---- 教室と廊下の備品 ----
const E = Math.PI / 2, W = -Math.PI / 2, S = 0, N = Math.PI; // 板が向く方角
function ceilingLights(x0: number, x1: number, zs: number[]) {
  for (let x = x0 + 1.5; x < x1 - 1; x += 3)
    for (const z of zs) {
      cuboid(0xc4c7c2, x, CEILING - 0.045, z, 1.25, 0.08, 0.26);
      cuboid(0x9fa6a8, x, CEILING - 0.095, z, 1.18, 0.03, 0.09);
    }
}
function clockFace(c: CanvasRenderingContext2D, Wd: number, H: number) {
  const r = Wd / 2;
  c.clearRect(0, 0, Wd, H);
  c.fillStyle = "#222";
  c.beginPath();
  c.arc(r, r, r - 2, 0, 7);
  c.fill();
  c.fillStyle = "#f4f2e8";
  c.beginPath();
  c.arc(r, r, r - 24, 0, 7);
  c.fill();
  c.strokeStyle = "#111";
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    c.lineWidth = i % 3 ? 6 : 14;
    c.beginPath();
    c.moveTo(r + Math.sin(a) * r * 0.72, r - Math.cos(a) * r * 0.72);
    c.lineTo(r + Math.sin(a) * r * 0.84, r - Math.cos(a) * r * 0.84);
    c.stroke();
  }
  // 針は真夜中の少し前
  for (const [a, len, w] of [[-0.12, 0.48, 18], [-0.52, 0.72, 11]]) {
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(r, r);
    c.lineTo(r + Math.sin(a) * r * len, r - Math.cos(a) * r * len);
    c.stroke();
  }
}
function blackboard(x: number, z: number, lines: string[], staff: boolean, facing: number) {
  const dir = facing === E ? 1 : -1;
  cuboid(0x8a6a45, x + dir * 0.02, 1.55, z, 0.04, 1.42, 4.16);
  poster(x + dir * 0.045, 1.55, z, 4, 1.28, facing, (c, Wd, H) => {
    c.fillStyle = "#1f4a38";
    c.fillRect(0, 0, Wd, H);
    speckle(c, 500, ["#2a5744", "#1b4232"], 3);
    c.strokeStyle = c.fillStyle = "#dfe8df";
    if (staff) {
      c.lineWidth = 1.5;
      for (const top of [30, 95]) for (let i = 0; i < 5; i++) c.strokeRect(20, top + i * 8, Wd - 40, 0);
      for (let i = 0; i < 14; i++) {
        c.beginPath();
        c.ellipse(70 + i * 29, 46 + ((i * 3) % 7) * 4, 5, 4, -0.4, 0, 7);
        c.fill();
        c.fillRect(74 + i * 29, 22 + ((i * 3) % 7) * 4, 1.5, 24);
      }
    }
    c.font = "26px sans-serif";
    lines.forEach((l, i) => c.fillText(l, 24, staff ? H - 14 : 34 + i * 36));
    c.font = "18px sans-serif";
    c.fillText("十二月二十八日（月）", Wd - 205, 26);
    c.fillText("日直　佐藤・鈴木", Wd - 165, H - 16);
  });
  cuboid(0x8a6a45, x + dir * 0.09, 0.84, z, 0.14, 0.04, 4.1); // 粉受け
  for (const [dz, color] of [[-0.8, 0xf4f4f0], [-0.66, 0xf2e066], [-0.5, 0xe57373], [-0.2, 0xf4f4f0]])
    cuboid(color, x + dir * 0.1, 0.875, z + dz, 0.025, 0.025, 0.085);
  cuboid(0x3d5a80, x + dir * 0.09, 0.9, z + 0.9, 0.08, 0.075, 0.22); // 黒板消し
}
function buildRooms() {
  for (const room of rooms) {
    const { c1, c2, k, type, name } = room, x0 = c1 - 32, x1 = c2 - 31, z0 = rowZ(k, 0), z1 = rowZ(k, 8),
      cz = (z0 + z1) / 2;
    ceilingLights(x0, x1, [z0 + 2, z0 + 5.5]);
    // 北の外窓とカーテン
    const firstWindow = type === "prep" ? 4.5 : type === "science" ? 2.5 : 1.6;
    for (let x = x0 + firstWindow; x + 1.3 < x1; x += 2.7) {
      nightWindow(x, 1.72, z0, 2.3, 1.55, S);
      for (const side of [-1, 1]) for (let f = 0; f < 3; f++)
        cuboid(f % 2 ? 0xbfae86 : 0xd3c29a, x + side * (1.18 - f * 0.07), 1.66, z0 + 0.1 + (f % 2) * 0.035, 0.08, 1.82, 0.06);
      cuboid(0x8a9093, x, 2.6, z0 + 0.11, 2.55, 0.03, 0.03);
    }
    // 廊下側は内壁。理科室だけ東側が準備室に通じるため西向きに授業を行う。
    const front = type === "science" ? x0 : x1, facing = type === "science" ? E : W, dir = Math.sin(facing);
    if (type !== "prep") blackboard(front, cz, type === "music" ? ["合唱コンクール　パート練習"] : type === "science" ? ["実験　酸とアルカリの中和", "・保護めがねを着用", "・薬品は静かに注ぐ"] : ["今日のめあて", "一次方程式を解こう", "x + 5 = 12"], type === "music", facing);
    poster(front + dir * 0.015, 2.55, cz, 0.46, 0.46, facing, clockFace);
    cuboid(0x5d6367, front + dir * 0.07, 2.55, cz - 2.6, 0.14, 0.34, 0.34); // 放送スピーカー
    cuboid(0x2d3235, front + dir * 0.145, 2.55, cz - 2.6, 0.01, 0.22, 0.22);
    if (type === "class") {
      poster(x1 - 0.015, 2.55, cz + 1.9, 1.7, 0.4, W, words("#f3ecd2", "#1d1d1d", [k === 2 ? "一致団結" : "挑戦する心"], "#8a6a45"));
      // 後ろの掲示板と習字
      cuboid(0xa8864f, x0 + 0.02, 1.95, cz - 0.5, 0.03, 1.25, 5.2);
      ["希望", "友情", "初日の出", "夢", "努力", "信念", "飛躍", "平和", "感謝", "冬休み"].forEach((t, i) =>
        poster(x0 + 0.045, 2.27 - Math.floor(i / 5) * 0.6, cz - 2.5 + (i % 5) * 1.0, 0.34, 0.52, E, (c, Wd, H) => {
          c.fillStyle = "#f5f2e6";
          c.fillRect(0, 0, Wd, H);
          c.fillStyle = "#141414";
          c.font = `bold ${Math.min(Wd * 0.5, (H * 0.8) / t.length)}px serif`;
          c.textAlign = "center";
          c.textBaseline = "middle";
          [...t].forEach((ch, j) => c.fillText(ch, Wd * 0.56, (H * (j + 0.5)) / t.length));
        }));
      poster(x1 - 0.015, 1.6, z1 - 0.8, 0.9, 0.65, W, words("#fffef5", "#223", ["時間割", "国 数 理 社 英", "体 音 美 技 家"], "#4a78b5"));
      poster(x0 + 4.4, 2.45, z1 - 0.012, 0.9, 0.38, N, words("#e8f4e0", "#1d5030", ["給食当番表"]));
      cuboid(0xd8dcda, x0 + 1.2, 2.8, z0 + 0.14, 1.1, 0.26, 0.26); // エアコン
    } else if (type === "science") {
      poster(x1 - 0.012, 1.8, cz + 2.5, 2.5, 1.25, W, (c, Wd, H) => {
        c.fillStyle = "#f4f1e4";
        c.fillRect(0, 0, Wd, H);
        c.fillStyle = "#222";
        c.font = "24px sans-serif";
        c.fillText("元素の周期表", 16, 30);
        for (let r = 0; r < 7; r++) for (let q = 0; q < 18; q++) {
          if ((r === 0 && q > 0 && q < 17) || (r < 3 && q > 1 && q < 12)) continue;
          c.fillStyle = q < 2 ? "#f3a6a0" : q > 11 ? "#a9d3f0" : "#f5de8c";
          c.fillRect(8 + q * 27.5, 44 + r * 29, 25, 27);
        }
      });
    } else if (type === "prep") {
      poster(x0 + 0.012, 1.9, z0 + 1.3, 1.1, 0.5, E, words("#f7d51d", "#111", ["薬品注意", "火気厳禁"], "#111"));
    } else {
      // 有孔ボードの壁と作曲家の肖像（人影だけの絵）
      ["バッハ", "モーツァルト", "ベートーベン", "ショパン", "滝廉太郎"].forEach((n, i) => {
        const x = x0 + 4.4 + i * 1.55;
        poster(x, 2.58, z1 - 0.02, 0.42, 0.5, N, (c, Wd, H) => {
          c.fillStyle = "#4a3624";
          c.fillRect(0, 0, Wd, H);
          c.fillStyle = "#d9cdb0";
          c.fillRect(30, 30, Wd - 60, H - 60);
          c.fillStyle = ["#3b3b3b", "#55402f", "#333a48", "#4b2f2f", "#2f3d35"][i];
          c.beginPath();
          c.ellipse(Wd / 2, H * 0.36, Wd * 0.17, H * 0.15, 0, 0, 7);
          c.fill();
          c.beginPath();
          c.ellipse(Wd / 2, H * 0.78, Wd * 0.3, H * 0.25, 0, Math.PI, 0);
          c.fill();
          c.fillStyle = "#1c130b";
          c.font = "bold 52px sans-serif";
          c.textAlign = "center";
          c.fillText(n, Wd / 2, H - 44, Wd - 70);
        });
      });
      for (let x = x0 + 4.4; x < x1 - 4.4; x += 1.4)
        poster(x, 1.35, z1 - 0.012, 1.3, 1.75, N, (c, Wd, H) => {
          c.fillStyle = "#b9a47f";
          c.fillRect(0, 0, Wd, H);
          c.fillStyle = "#5b4b34";
          for (let i = 16; i < Wd; i += 32) for (let j = 16; j < H; j += 32) c.fillRect(i, j, 8, 8);
        });
    }
    // 出入口の室名札（廊下に突き出す）
    poster(x0 + 1 - 0.02, 2.62, z1 + 1.36, 0.66, 0.24, W, words("#fdfbf1", "#181818", [name], "#6b4a2a"), 0.4);
    poster(x0 + 1 + 0.02, 2.62, z1 + 1.36, 0.66, 0.24, E, words("#fdfbf1", "#181818", [name], "#6b4a2a"), 0.4);
    cuboid(0x6b4a2a, x0 + 1, 2.62, z1 + 1.36, 0.03, 0.27, 0.7);
  }
}
function extinguisher(x: number, z: number, toSouth: number) {
  cuboid(0x772322, x, 0.04, z + toSouth * 0.14, 0.26, 0.08, 0.26);
  rod(0xc62828, x, 0.3, z + toSouth * 0.12, 0.09, 0.45);
  rod(0x222222, x, 0.57, z + toSouth * 0.12, 0.03, 0.09);
  cuboid(0x222222, x + 0.08, 0.57, z + toSouth * 0.12, 0.13, 0.02, 0.03);
  poster(x, 0.95, z + toSouth * 0.014, 0.28, 0.2, toSouth > 0 ? S : N, words("#c62828", "#fff", ["消火器"]), 0.4);
}
function buildCorridors() {
  const posters = [
    ["廊下は", "走らない"], ["あいさつ", "運動"], ["手洗い", "うがい"], ["図書だより", "12月号"], ["火の用心"],
    ["冬休みの", "過ごし方"], ["部活動", "部員募集"],
  ];
  for (let k = 0; k < 3; k++) {
    const north = rowZ(k, 9), south = rowZ(k, 13), mid = (north + south) / 2;
    ceilingLights(-31, 31, [mid]);
    // 南の窓の列
    for (let x = -28.5; x <= 28.5; x += 3.8) {
      const sink = Math.abs(x - (sinkColumns[k] - 30)) < 3.55;
      if (!sink && Math.abs(x - 4.5) > 1.9 && Math.abs(x - 12.5) > 1.7) nightWindow(x, 1.75, south, 2.8, 1.5, N);
    }
    // 北の壁の掲示物（扉や階段を避けた所）
    const tracks = schoolDoors.flatMap(([, z], i) =>
      doorKinds[i].kind === "slide" && z === north - 0.5 ? doorLeaves(i, 1) : []);
    let n = k * 2;
    for (let x = -29.5; x < 30; x += 1) {
      const c = Math.floor(x + 32), r = bandRow(k) + 8;
      if ([-1, 0, 1].every((o) => schoolLayout[r][c + o] === "#") && n++ % 5 === 0) {
        if (tracks.some(leaf => Math.abs(x - leaf.x) < leaf.len / 2 + 0.75)) continue;
        const lines = posters[(n / 5 | 0) % posters.length];
        cuboid(0x9c7a45, x, 1.6, north + 0.012, 1.5, 0.95, 0.02);
        poster(x - 0.34, 1.62, north + 0.027, 0.6, 0.75, S, words("#fbf8ea", "#1f3b6f", lines, "#c0392b"));
        poster(x + 0.36, 1.62, north + 0.027, 0.6, 0.75, S, words(["#e3f2e1", "#fdeccb", "#e2ecfb"][n % 3], "#333", ["学年だより", "・・・・・・", "・・・・・"]));
      }
    }
    extinguisher(-21.5, north, 1);
    extinguisher(12.5, south, -1);
    // 消火栓（赤い表示灯は常に点く）
    cuboid(0xb32424, 4.5, 0.85, south - 0.07, 0.72, 1.05, 0.14);
    poster(4.5, 0.95, south - 0.145, 0.5, 0.24, N, words("#b32424", "#fff", ["消火栓"]), 0.45);
    put(new T.MeshBasicMaterial({ color: 0xff3b30 }), new T.SphereGeometry(0.06, 10, 8).translate(4.5, 1.52, south - 0.08));
    // 行き止まりの壁ではなく、下り階段と昇降口の上に誘導灯を付ける。
    const exits = k === 0 ? [-26.5] : stairs.filter(s => s.k === k - 1).map(s => s.c - 29.5);
    for (const x of exits) {
      cuboid(0xe5e6d8, x, 2.79, north + 0.25, 0.8, 0.4, 0.12);
      poster(x, 2.79, north + 0.315, 0.72, 0.3, S, words("#0f9d58", "#fff", ["非常口 ↓"]), 0.8);
    }
    // 手洗い場の鏡
    const c = sinkColumns[k];
    for (let i = 0; i < 4; i++) {
      cuboid(0x9aa4a8, c - 31.5 + i, 1.55, south - 0.012, 0.7, 0.66, 0.02);
      cuboid(0x3a4d5c, c - 31.5 + i, 1.55, south - 0.025, 0.62, 0.58, 0.01);
    }
  }
  // 昇降口：すのこ、傘立て、外への扉
  const z0 = rowZ(0, 0);
  for (const x of [-27.5, -24.5]) for (let z = z0 + 2.1; z < z0 + 7; z += 0.19) cuboid(0xb58a55, x, 0.026, z, 0.96, 0.05, 0.14);
  for (let i = 0; i < 8; i++) {
    const x = -30.7 + (i % 4) * 0.13, z = z0 + 0.25 + Math.floor(i / 4) * 0.18;
    if (i % 3) rod([0x2d4a7a, 0x333333, 0x8a2f3a][i % 3], x, 0.5, z, 0.028, 0.85, 6);
  }
  for (const dx of [-0.3, 0.3]) for (const dz of [0.16, 0.52]) rod(0x6d767c, -30.5 + dx, 0.31, z0 + dz, 0.02, 0.62);
  for (const y of [0.05, 0.62]) cuboid(0x6d767c, -30.5, y, z0 + 0.34, 0.65, 0.03, 0.42);
  for (const dz of [2, 4.6, 7.2]) {
    nightWindow(-31, 1.34, z0 + dz, 2.2, 2.1, E);
    cuboid(0x838f96, -30.96, 0.14, z0 + dz, 0.08, 0.28, 2.25);
    for (const side of [-1, 1]) cuboid(0xadb5b9, -30.91, 1.08, z0 + dz + side * 0.09, 0.06, 0.42, 0.04);
  }
  poster(-26, 2.6, z0 + 0.015, 2.2, 0.45, S, words("#f3ecd2", "#2a2a2a", ["昇降口"], "#6b4a2a"), 0.35);
}
function buildRoofAndSites() {
  const z = rowZ(3, 0);
  // 東塔屋の屋根にアンテナ、屋上床に排水口
  rod(0x8d9598, 13.5, 5.51, z + 4, 0.04, 4.4);
  for (let i = 0; i < 5; i++) cuboid(0x8d9598, 13.5, 6.31 + i * 0.3, z + 4, 0.9 - i * 0.1, 0.025, 0.025);
  for (let x = -26; x < 28; x += 9) cuboid(0x555957, x, 0.012, z + 10.5, 0.7, 0.012, 0.7);
  // 爆弾を置く場所は床に塗る
  schoolInfo.sites.forEach((site, i) => {
    const color = [0xca4929, 0x267580, 0x267580][i], size = site.half * 2;
    for (const j of [-site.half, site.half]) {
      cuboid(color, site.x + j, 0.008, site.z, 0.1, 0.008, size);
      cuboid(color, site.x, 0.008, site.z + j, size, 0.008, 0.1);
    }
    const g = new T.PlaneGeometry(1.8, 1.8).rotateX(-Math.PI / 2).translate(site.x, 0.02, site.z);
    const map = canvasTexture(128, 128, (c) => {
      c.font = "900 108px Arial";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = i ? "#3ba6b5" : "#e2633f";
      c.fillText("ABC"[i], 64, 70);
    }, false);
    put(new T.MeshLambertMaterial({ map, transparent: true, depthWrite: false }), g);
  });
}

// ---- 扉（当たり判定と同じ板の位置で動かす） ----
type DoorMesh = { leaves: T.Group[]; last: number };
const doors: DoorMesh[] = [];
function buildDoors(world: T.Scene) {
  const mesh = (g: T.Group, color: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), colorMaterial(color));
    m.position.set(x, y, z);
    g.add(m);
  };
  schoolDoors.forEach((_, i) => {
    const slide = doorKinds[i].kind === "slide";
    const leaves = doorLeaves(i, 0).map((leaf, n) => {
      const g = new T.Group(), len = leaf.len;
      if (slide) {
        mesh(g, 0xb58a55, 0, 0.54, 0, len, 1.08, 0.09);
        mesh(g, 0xb58a55, 0, 2.185, 0, len, 0.23, 0.09);
        for (const x of [-len / 2 + 0.07, 0, len / 2 - 0.07]) mesh(g, 0xa87d4a, x, 1.57, 0, x ? 0.14 : 0.07, 1.02, 0.09);
        mesh(g, 0x8fb0bb, 0, 1.57, 0, len - 0.2, 1.02, 0.02); // すりガラス
        mesh(g, 0xa87d4a, 0, 1.57, 0, len, 0.05, 0.07);
        for (const z of [-0.047, 0.047]) mesh(g, 0x3d2c1c, -doorKinds[i].dir * (len / 2 - 0.16), 1.05, z, 0.055, 0.19, 0.012); // 引き手
        for (const x of [-len / 3, len / 3]) mesh(g, 0x555b60, x, 0.035, 0, 0.1, 0.055, 0.05); // 戸車
      } else {
        // 音楽室の防音扉と準備室の扉
        mesh(g, 0x6d3f38, 0, DOOR_HEIGHT / 2, 0, len, DOOR_HEIGHT, 0.11);
        const toward = leaf.len / 2 - 0.13;
        for (const z of [-0.075, 0.075]) mesh(g, 0xcfd3d6, toward, 1.08, z, 0.05, 0.34, 0.035);
        for (const z of [-0.06, 0.06]) {
          mesh(g, 0xb9c0c4, 0, 1.66, z, 0.34, 0.34, 0.012);
          mesh(g, 0x1b2a36, 0, 1.66, z * 1.12, 0.26, 0.26, 0.012);
          mesh(g, 0x8a9094, 0, 0.14, z, len, 0.22, 0.008);
        }
        for (const y of [0.35, 1.9]) mesh(g, 0x777d80, -leaf.len / 2 + 0.03, y, 0, 0.06, 0.14, 0.14); // 蝶番
      }
      g.name = "door" + i + "-" + n;
      g.traverse(o => { if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true; });
      world.add(g);
      return g;
    });
    doors.push({ leaves, last: -1 });
  });
}

// ---- 演出 ----
type Puff = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; color: T.Color; size: number };
const puffs: Puff[] = [], PUFFS = 500, MOTES = 260;
const puffMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1),
  new T.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }), PUFFS);
const motePositions = new Float32Array(MOTES * 3), moteColors = new Float32Array(MOTES * 3);
const motes = new T.Points(new T.BufferGeometry(),
  new T.PointsMaterial({ size: 0.011, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
const moteSeeds = Array.from({ length: MOTES * 3 }, () => rand() * 7);
const flashes = [0, 1].map(() => ({ light: new T.PointLight(0xffc36b, 0, 8, 1.3), until: 0 }));
let lastTracer = 0, lastImpact = 0, clock = 0, previous = 0;
function puff(x: number, y: number, z: number, color: number, n: number, speed: number, size: number) {
  const c = new T.Color(color);
  for (let i = 0; i < n; i++) {
    if (puffs.length >= PUFFS) puffs.shift();
    puffs.push({ x, y, z, vx: (rand() - 0.5) * speed, vy: rand() * speed * 0.6, vz: (rand() - 0.5) * speed,
      life: 0, max: 0.4 + rand() * 0.7, color: c, size: size * (0.5 + rand()) });
  }
}
function buildEffects(world: T.Scene) {
  puffMesh.count = 0;
  puffMesh.setColorAt(0, new T.Color());
  motes.geometry.setAttribute("position", new T.BufferAttribute(motePositions, 3));
  motes.geometry.setAttribute("color", new T.BufferAttribute(moteColors, 3));
  world.add(puffMesh, motes, ...flashes.map((f) => f.light));
}

// 人数やスイッチの変化でシェーダーを再コンパイルしないよう、光源を使い回す。
const beams = actors.slice(1).map(() =>
  new T.SpotLight(0xfff1d0, 0, flashlight.range, flashlight.angle * Math.PI / 180, 0.35, 1.2));
const fires = Array.from({ length: 10 }, () => new T.PointLight(0xff7625, 0, flashlight.fireRange, 1.5));
export const closeLight = new T.PointLight(0xa4b4cf, 0, flashlight.near, 1);

export function setupShadow(light: T.SpotLight | T.PointLight) {
  light.castShadow = true;
  light.shadow.mapSize.set(256, 256);
  light.shadow.camera.near = 0.08;
  light.shadow.bias = -0.0003;
  light.shadow.normalBias = 0.025;
  light.shadow.autoUpdate = false;
}

let shadowVersion = -1;
const direction = new T.Vector3();
export function updateLights(title: boolean, intensity: number) {
  // 影を落とすのは校舎・扉・遮蔽物だけ。静止中のライトや炎の影を再利用する。
  const changed = shadowVersion !== wallDamage.version || doors.some((door, i) => door.last !== doorPos[i]);
  shadowVersion = wallDamage.version;
  const viewer = viewActor(), lit = title || (viewer.hp > 0 && viewer.lightOn);
  closeLight.intensity = lit ? 0 : 0.22;
  let n = 0;
  for (const a of actors) {
    if (title || a === viewer || a.id >= s.count || a.hp <= 0 || !a.lightOn) continue;
    const beam = beams[n++], at = lift(a.x, a.y + a.eye - flashlight.drop, a.z);
    direction.set(Math.sin(a.yaw) * Math.cos(a.pitch), Math.sin(a.pitch),
      -Math.cos(a.yaw) * Math.cos(a.pitch)).add(at);
    beam.shadow.needsUpdate = changed || !beam.intensity ||
      !beam.position.equals(at) || !beam.target.position.equals(direction);
    beam.position.copy(at);
    beam.target.position.copy(direction);
    beam.intensity = intensity;
  }
  for (; n < beams.length; n++) beams[n].intensity = 0;
  let i = 0;
  for (const zone of zones) {
    if (title || zone.type !== MOLOTOV || i >= fires.length) continue;
    const light = fires[i++], at = lift(zone.x, zone.y + flashlight.fireHeight, zone.z);
    light.shadow.needsUpdate = changed || !light.intensity || !light.position.equals(at);
    light.position.copy(at);
    light.intensity = (11 + 1.2 * Math.sin(zone.age * 0.23)) * Math.min(1, (zone.life - zone.age) / 128);
  }
  for (; i < fires.length; i++) fires[i].intensity = 0;
  return lit;
}

export function buildSchool(world: T.Scene) {
  closeLight.position.y = -0.5;
  for (const beam of beams) {
    setupShadow(beam);
    world.add(beam, beam.target);
  }
  // 影用のテクスチャ数を制限する。通常の同時着火は2か所まで影を描く。
  fires.slice(0, 2).forEach(setupShadow);
  world.add(...fires);
  mats = makeMaterials();
  buildShell();
  buildStairs();
  buildDoorFrames();
  const structure = new Set(batches.keys());
  buildRooms();
  buildCorridors();
  buildRoofAndSites();
  for (const [material, list] of batches) {
    const merged = new T.Mesh(mergeGeometries(list), material);
    merged.receiveShadow = true;
    merged.castShadow = structure.has(material);
    merged.matrixAutoUpdate = false;
    world.add(merged);
    for (const g of list) g.dispose();
  }
  batches.clear();
  buildDoors(world);
  buildEffects(world);
}

export function updateSchool(seconds: number, lit: boolean) {
  motes.visible = lit;
  const dt = Math.max(0, Math.min(0.05, seconds)), now = performance.now() / 1000;
  clock += dt;
  doors.forEach((door, i) => {
    const p = doorPos[i], moving = door.last >= 0 && p !== door.last, slide = doorKinds[i].kind === "slide";
    doorLeaves(i, p).forEach((leaf, n) => {
      const g = door.leaves[n];
      g.position.set(leaf.x, 0, leaf.z);
      g.rotation.set(0, Math.atan2(-leaf.uz, leaf.ux), 0);
      if (moving && slide && p > 0 && p < 1) {
        // ガラガラと揺れながら滑る
        g.position.y = Math.abs(Math.sin(now * 70)) * 0.012;
        g.rotation.z = Math.sin(now * 53) * 0.004;
        if (Math.random() < 0.6) puff(leaf.x + (Math.random() - 0.5) * leaf.len, 0.03, leaf.z, 0x9b8f78, 1, 0.35, 0.012);
      } else if (moving && door.last === (p > door.last ? 0 : 1))
        puff(leaf.x, 0.05, leaf.z, 0x9b8f78, 14, 0.8, 0.014);
    });
    door.last = p;
  });
  // 弾が当たった所の粉
  for (const mark of impacts) {
    if (mark.serial <= lastImpact) continue;
    const chalk = rooms.some((r) => Math.abs(mark.x - (r.c2 - 31)) < 0.15 && mark.y > 0.8 && mark.y < 2.3 && Math.abs(mark.z - rowZ(r.k, 4)) < 2.1);
    puff(mark.x + mark.nx * 0.04, mark.y + mark.ny * 0.04, mark.z + mark.nz * 0.04, chalk ? 0xe9f0e9 : mark.chip, chalk ? 16 : 7, 1.1, chalk ? 0.022 : 0.015);
  }
  lastImpact = Math.max(lastImpact, ...impacts.map((m) => m.serial));
  // 銃口の光が一瞬まわりを照らす
  for (const t of tracers) {
    if (t.serial <= lastTracer || s.tick - t.tick > 8) continue;
    const slot = flashes.reduce((a, b) => (a.until < b.until ? a : b));
    const at = lift(t.x + (t.endX - t.x) * 0.03, t.y, t.z + (t.endZ - t.z) * 0.03);
    slot.light.position.set(at.x, at.y, at.z);
    slot.until = now + 0.07;
  }
  lastTracer = Math.max(lastTracer, ...tracers.map((t) => t.serial));
  for (const f of flashes) f.light.intensity = Math.max(0, f.until - now) * 110;
  const matrix = new T.Matrix4();
  for (let i = puffs.length - 1; i >= 0; i--) if ((puffs[i].life += dt) >= puffs[i].max) puffs.splice(i, 1);
  puffs.forEach((q, i) => {
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.z += q.vz * dt;
    q.vx *= 1 - dt * 3;
    q.vz *= 1 - dt * 3;
    q.vy = q.vy * (1 - dt * 3) - dt * 0.5;
    const size = q.size * (1 - q.life / q.max);
    puffMesh.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(q.x, q.y, q.z));
    puffMesh.setColorAt(i, q.color);
  });
  puffMesh.count = puffs.length;
  puffMesh.instanceMatrix.needsUpdate = true;
  if (puffMesh.instanceColor) puffMesh.instanceColor.needsUpdate = true;
  // 懐中電灯の光に浮かぶほこり
  const v = viewActor(), eye = v.y + v.eye,
    fx = Math.sin(v.yaw) * Math.cos(v.pitch), fy = Math.sin(v.pitch), fz = -Math.cos(v.yaw) * Math.cos(v.pitch),
    cone = Math.cos((flashlight.angle * Math.PI) / 180),
    wrap = (n: number) => ((n % 7) + 7) % 7 - 3.5;
  for (let i = 0; i < MOTES; i++) {
    const x = v.x + wrap(moteSeeds[i * 3] + Math.sin(clock * 0.21 + i) * 0.2 - v.x),
      y = eye + wrap(moteSeeds[i * 3 + 1] - clock * 0.025 - eye) * 0.45,
      z = v.z + wrap(moteSeeds[i * 3 + 2] + Math.cos(clock * 0.17 + i) * 0.2 - v.z),
      d = Math.hypot(x - v.x, y - eye, z - v.z) || 1,
      facing = ((x - v.x) * fx + (y - eye) * fy + (z - v.z) * fz) / d,
      light = facing > cone && d > 0.5 ? Math.max(0, 1 - d / 4.5) * 0.55 : 0;
    motePositions.set([x, y, z], i * 3);
    moteColors.set([light, light * 0.93, light * 0.8], i * 3);
  }
  motes.geometry.attributes.position.needsUpdate = true;
  motes.geometry.attributes.color.needsUpdate = true;
}
