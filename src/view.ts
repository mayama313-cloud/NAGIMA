import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { walls, platforms, floorAt } from "./world.ts";
import {
  cameraPosition,
  viewActor,
  finisherTicks,
  finisherCutAt,
  actors,
  p,
  state as s,
  input,
  knifeStats,
  equipTicks,
  droppedWeapons,
  tracers,
} from "./game.ts";

const renderer = new T.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
document.body.prepend(renderer.domElement);
const world = new T.Scene(),
  cam = new T.PerspectiveCamera(76, 1, 0.035, 210);
cam.rotation.order = "YXZ";
world.add(cam);
world.fog = new T.FogExp2(0xf8cfad, 0.016);
const sky = new T.Mesh(
  new T.SphereGeometry(145, 40, 24),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader:
      "varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 v;void main(){
 vec3 n=normalize(v);float sun=distance(n,normalize(vec3(.31,.22,-1.)));
 vec3 c=mix(vec3(1.,.79,.57),vec3(.12,.47,.63),smoothstep(-.05,.57,n.y));
 c+=vec3(.6,.32,.12)*exp(-sun*6.)+vec3(.4,.6,.8)*(1.-smoothstep(.072,.075,sun));
 gl_FragColor=vec4(c,1.);}`,
  }),
);
world.add(sky);
const light = new T.DirectionalLight(0xffdfac, 2.65);
light.position.set(22, 28, -19);
light.castShadow = true;
Object.assign(light.shadow.camera, {
  left: -35,
  right: 35,
  top: 35,
  bottom: -35,
  near: 1,
  far: 100,
});
light.shadow.camera.updateProjectionMatrix();
light.shadow.mapSize.set(2048, 2048);
light.shadow.bias = -0.00035;
light.shadow.normalBias = 0.025;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
world.add(light, new T.HemisphereLight(0xfff3eb, 0x98bcd4, 1.65));
const steel = 0x253c46,
  blue = 0x267580,
  red = 0xca4929,
  white = 0xf2e9cc,
  gold = 0xffaa24;
const parts: T.BufferGeometry[] = [],
  cube = new T.BoxGeometry(),
  mat = new Map<number, T.MeshStandardMaterial>();
function box(
  parent: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  rz = 0,
) {
  if (parent === world) {
    const geo = cube.clone().scale(w, h, d).rotateZ(rz).translate(x, y, z),
      c = new T.Color(color),
      rgb = new Float32Array(72);
    for (let i = 0; i < 72; i += 3) c.toArray(rgb, i);
    geo.setAttribute("color", new T.BufferAttribute(rgb, 3));
    parts.push(geo);
    return;
  }
  if (!mat.has(color)) mat.set(color, new T.MeshStandardMaterial({ color }));
  const m = new T.Mesh(cube, mat.get(color));
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.rotation.z = rz;
  parent.add(m);
}
function sign(
  str: string,
  x: number,
  y: number,
  z: number,
  width: number,
  color: string,
  angle = 0,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext("2d")!;
  c.fillStyle = color;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "900 215px Arial";
  c.fillText(str, 256, 142, 495);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const m = new T.Mesh(
    new T.PlaneGeometry(width, width / 2),
    new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    }),
  );
  m.position.set(x, y, z);
  m.rotation.y = angle;
  world.add(m);
}
box(world, 0, -0.25, 0, 48, 0.5, 48, 0xa59c89);
for (let i = -20; i <= 20; i += 4) {
  box(world, i, 0.002, 0, 0.018, 0.004, 44, 0x756e61);
  box(world, 0, 0.002, i, 44, 0.004, 0.018, 0x756e61);
}
for (const b of walls) {
  const { x, z, w, d, h } = b;
  const big = h >= 5,
    col = x < 0 ? red : blue;
  box(world, x, h / 2, z, w, h, d, big ? 0xd1c4ab : col);
  box(world, x, 0.13, z, w + 0.06, 0.26, d + 0.06, steel);
  box(world, x, h - 0.05, z, w + 0.1, 0.15, d + 0.1, steel);
  if (big) {
    box(world, x, h - 1, z, w + 0.05, 1.7, d + 0.05, col);
    for (let k = -w / 2 + 0.45; k <= w / 2 - 0.45; k += 1.12) {
      box(world, x + k, h - 1, z, 0.9, 1, d + 0.08, steel);
      box(world, x + k, h - 0.78, z, 0.78, 0.38, d + 0.09, 0x538292);
    }
    for (let k = -d / 2 + 0.55; k <= d / 2 - 0.445; k += 1.15)
      box(world, x, h - 1, z + k, w + 0.1, 0.95, 0.89, steel);
    box(world, x, h + 0.45, z, w * 0.52, 0.9, d * 0.55, 0x938977);
    for (let k = -w / 2 + 0.3; k < w / 2; k += 2.75)
      box(world, x + k, h / 2, z, 0.13, h, d + 0.14, 0x716f63);
  } else {
    for (let k = -w / 2 + 0.12; k < w / 2; k += 0.27)
      box(world, x + k, h / 2, z, 0.08, h - 0.2, d + 0.07, col);
    for (let k = -d / 2 + 0.12; k < d / 2; k += 0.27)
      box(world, x, h / 2, z + k, w + 0.07, h - 0.2, 0.08, col);
    for (const side of [-1, 1]) {
      box(world, x + side * (w / 2 - 0.08), h / 2, z, 0.13, h, d + 0.14, steel);
      box(
        world,
        x + side * (w / 2 - 0.27),
        h - 0.35,
        z,
        0.23,
        0.26,
        d + 0.11,
        gold,
      );
    }
    sign("N / 04", x, h * 0.55, z + d / 2 + 0.06, w * 0.65, "#ffe9bd");
  }
}
for (const side of [-1, 1]) {
  const x = side * 15,
    col = side < 0 ? red : blue,
    label = side < 0 ? "A" : "B";
  box(world, side * 15, 1.2, -17, 6, 2.4, 4, steel);
  for (const b of platforms)
    box(world, side * b.x, b.h / 2, -17, b.w, b.h, 4, steel);
  const ramp = new T.BoxGeometry(6, 2.4, 4);
  const pos = ramp.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, pos.getY(i) > 0 ? (3 + side * pos.getX(i)) * 0.4 : 0);
  }
  ramp.computeVertexNormals();
  const slope = new T.Mesh(
    ramp,
    new T.MeshStandardMaterial({ color: steel, flatShading: true }),
  );
  slope.position.set(side * 9, 0, -17);
  world.add(slope);
  sign(label + " / HEAVEN", side * 15, 1.2, -14.95, 4, "#ffcd64");
  sign(label + " / LONG", side * 17, 2, 13.06, 1.9, "#fff2cf");
  for (const j of [-3, 3]) {
    box(world, x + j, 0.012, -9, 0.14, 0.02, 6, col);
    box(world, x, 0.012, -9 + j, 6, 0.02, 0.14, col);
  }

  for (const j of [-1, 1]) {
    sign(
      label,
      side * 7,
      2.3,
      j === 1 ? -9.88 : -14.12,
      5,
      side < 0 ? "#b52e15" : "#065a69",
      j === 1 ? 0 : Math.PI,
    );
  }
  sign(label, side * 7, 2.3, 16.11, 5, side < 0 ? "#b52e15" : "#065a69");
  sign(label, side * 21.9, 2.7, -9, 7, "#fff2cf", (-side * Math.PI) / 2);
  for (let i = -20; i < 22; i += 2)
    box(world, side * 3.5, 0.008, i, 0.11, 0.01, 1.28, gold);
}
sign("MID", -1, 1.9, 1.58, 2.5, "white");
for (let i = 0; i < 42; i++) {
  const x = ((i * 13) % 61) - 30,
    h = 5 + ((i * 31) % 16);
  box(world, x, h / 2, -36 - (i % 5) * 6, 4, h, 5, 0x71808a);
  box(world, -39, h / 2, x, 5, h, 4, 0x647585);
}
for (const x of [-21, 12, 32]) {
  const z = x === 12 ? -27 : -34;
  for (const j of [-1, 1]) {
    box(world, x + j * 3, 8, z, 0.85, 17, 1.2, red, j * 0.19);
    box(world, x + j * 2, 19, z, 0.3, 9, 0.38, red, j * 0.4);
    box(world, x + j * 5, 19.3, z, 0.085, 13, 0.085, steel, j * 0.97);
  }
  box(world, x, 16, z, 25, 0.7, 1.2, red);
  box(world, x - 4, 16.8, z, 4, 1.6, 2.6, white);
  box(world, x + 8, 13, z, 0.07, 6, 0.07, steel);
  box(world, x + 8, 10, z, 0.7, 0.55, 0.8, gold);
  for (let i = -12; i < 12; i++)
    box(world, x + i, 16.65, z, 0.09, 1.38, 0.1, red, i % 2 ? 0.8 : -0.8);
  box(world, x, 17.1, z, 25, 0.11, 0.18, red);
}
for (const x of [-11, 20]) {
  box(world, x, 6, -22.1, 0.16, 12, 0.16, steel);
  box(world, x, 12, -22.1, 2, 0.45, 0.5, steel);
  for (let j = -0.8; j < 1; j += 0.4)
    box(world, x + j, 12, -21.83, 0.28, 0.28, 0.06, white);
}
const harbor = new T.Mesh(
  mergeGeometries(parts),
  new T.MeshLambertMaterial({ vertexColors: true }),
);
harbor.castShadow = harbor.receiveShadow = true;
world.add(harbor);
for (const g of parts) g.dispose();
parts.length = 0;
// 武器モデル。手持ち・ボット・落ちている武器で共通。前方は -Z。
const tube = new T.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2);
const muzzleZ = [-0.6, -1.02, -0.15, -0.25, -0.62];
function part(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  rx = 0,
) {
  if (!mat.has(color)) mat.set(color, new T.MeshStandardMaterial({ color }));
  const m = new T.Mesh(geo, mat.get(color));
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.rotation.x = rx;
  parent.add(m);
}
function gunModel(gun: number) {
  const g = new T.Group(),
    dark = 0x1b2228,
    black = 0x0d1114,
    wood = 0xa8551f,
    olive = 0x56683f,
    silver = 0xc3c7c2;
  const b = (c: number, y: number, z: number, w: number, h: number, d: number, rx = 0) =>
    part(g, cube, c, 0, y, z, w, h, d, rx);
  const t = (c: number, y: number, z: number, r: number, len: number) =>
    part(g, tube, c, 0, y, z, r * 2, r * 2, len);
  if (gun === 0) {
    // AK: 木製のストックとハンドガード、前に曲がったマガジン
    b(dark, 0, 0, 0.09, 0.11, 0.38);
    b(black, 0.063, 0.03, 0.07, 0.025, 0.3);
    b(wood, -0.005, -0.27, 0.098, 0.085, 0.17);
    t(wood, 0.052, -0.27, 0.028, 0.16);
    t(black, 0.008, -0.47, 0.017, 0.24);
    t(black, 0.052, -0.41, 0.012, 0.13);
    b(black, 0.06, -0.55, 0.018, 0.09, 0.025);
    b(black, -0.105, -0.07, 0.055, 0.11, 0.09, 0.18);
    b(black, -0.195, -0.105, 0.055, 0.1, 0.085, 0.48);
    b(black, -0.27, -0.16, 0.055, 0.09, 0.08, 0.8);
    b(wood, -0.1, 0.11, 0.055, 0.14, 0.07, -0.3);
    b(wood, -0.035, 0.27, 0.07, 0.11, 0.18, 0.12);
    b(wood, -0.065, 0.38, 0.075, 0.15, 0.07, 0.12);
  } else if (gun === 1) {
    // AWP: 緑の本体、長い銃身、大きなスコープ
    b(olive, -0.01, -0.03, 0.1, 0.12, 0.52);
    t(black, 0.018, -0.63, 0.021, 0.68);
    t(black, 0.018, -0.99, 0.036, 0.09);
    t(black, 0.15, -0.03, 0.045, 0.3);
    t(black, 0.15, -0.21, 0.07, 0.11);
    t(black, 0.15, 0.15, 0.058, 0.09);
    t(0x58c8ff, 0.15, -0.268, 0.056, 0.008);
    b(black, 0.085, -0.1, 0.035, 0.07, 0.035);
    b(black, 0.085, 0.07, 0.035, 0.07, 0.035);
    b(black, -0.11, -0.08, 0.06, 0.1, 0.09);
    b(olive, -0.035, 0.34, 0.085, 0.14, 0.24);
    b(olive, 0.055, 0.32, 0.065, 0.045, 0.16);
    b(black, -0.035, 0.47, 0.095, 0.17, 0.035);
    b(black, -0.065, -0.42, 0.075, 0.022, 0.26);
  } else if (gun === 2) {
    // Pistol: 小さい黒
    b(dark, 0.018, -0.025, 0.06, 0.055, 0.23);
    b(black, -0.02, -0.015, 0.052, 0.03, 0.2);
    b(black, -0.082, 0.052, 0.052, 0.12, 0.065, -0.22);
    b(black, -0.052, -0.005, 0.014, 0.012, 0.07);
    b(black, 0.053, -0.125, 0.012, 0.018, 0.015);
  } else if (gun === 4) {
    // BirdStone: 上下2連の太い銃身と、青いポンプ
    b(dark, 0, -0.01, 0.1, 0.12, 0.3);
    t(silver, 0.035, -0.39, 0.032, 0.46);
    t(black, -0.028, -0.36, 0.026, 0.4);
    b(0x2f6f8f, -0.03, -0.32, 0.095, 0.075, 0.16);
    b(black, -0.1, 0.09, 0.055, 0.13, 0.07, -0.3);
    b(wood, -0.035, 0.27, 0.075, 0.12, 0.2, 0.12);
  } else {
    // Deagle: 大きい銀色のスライド
    b(silver, 0.035, -0.04, 0.095, 0.095, 0.34);
    b(silver, 0.09, -0.05, 0.048, 0.022, 0.31);
    t(black, 0.04, -0.212, 0.023, 0.012);
    b(0x8f9490, -0.028, -0.015, 0.085, 0.04, 0.28);
    b(black, -0.125, 0.075, 0.075, 0.17, 0.09, -0.22);
    b(black, -0.085, 0, 0.02, 0.018, 0.09);
    b(black, 0.112, 0.11, 0.05, 0.025, 0.025);
  }
  return g;
}
const bots = actors.map(() => {
  const root = new T.Group(),
    vest = new T.Group(),
    flash = new T.Group(),
    left = new T.Group(),
    right = new T.Group();
  root.add(vest, flash, left, right);
  const guns = [0, 1, 2, 3, 4].map((g) => {
    const model = gunModel(g);
    model.position.set(0.17, 1.33, -0.48);
    model.scale.setScalar(1.15);
    root.add(model);
    return model;
  });
  // 胴体（細く・縦長に：幅 0.55→0.40、高さ 0.75→0.84、奥行 0.37→0.26）
  // 胴体（y: 0.84〜1.44, 高さ0.60, 幅0.38, 奥行0.26）
  box(root, 0, 1.14, 0, 0.38, 0.6, 0.26, steel);
  // 頭（y: 1.46〜1.74, 高さ0.28, 幅0.26, 奥行0.26 / 中心1.60 = eye）
  box(root, 0, 1.6, 0, 0.26, 0.28, 0.26, 0x182329);
  box(root, 0, 1.62, -0.135, 0.22, 0.08, 0.035, 0xf9a342);
  box(vest, 0, 1.71, 0, 0.29, 0.09, 0.29, red);
  box(vest, 0, 1.22, 0, 0.42, 0.36, 0.3, red);
  for (const j of [-1, 1]) {
    const leg = j < 0 ? left : right;
    leg.position.set(j * 0.1, 0.84, 0);
    // 脚（y: 0〜0.84, 高さ0.84, 幅0.16, 奥行0.20）
    box(leg, 0, -0.42, 0, 0.16, 0.84, 0.2, steel);
    box(leg, 0, -0.77, -0.02, 0.17, 0.14, 0.24, 0x142329);
    box(root, j * 0.22, 1.2, -0.18, 0.11, 0.16, 0.54, steel);
  }
  box(flash, 0.17, 1.33, 0, 0.15, 0.15, 0.2, gold);
  world.add(root);
  return { root, vest, flash, left, right, guns };
});
const bomb = new T.Group();
box(bomb, 0, 0.18, 0, 0.6, 0.36, 0.46, steel);
box(bomb, 0, 0.37, 0, 0.46, 0.06, 0.3, gold);
world.add(bomb);
// Keep the weapon inside the player's clearance without changing its apparent size.
const hands = new T.Group();
hands.scale.setScalar(0.18);
cam.add(hands);
const equipMotions = [
  { x: 0.13, y: 0.16, z: 0.03, pitch: -0.22, yaw: -0.1, roll: -0.34 },
  { x: 0.22, y: 0.32, z: 0.08, pitch: 0.2, yaw: 0.48, roll: 0.62 },
  { x: 0.08, y: 0.09, z: 0.02, pitch: -0.12, yaw: -0.04, roll: -0.18 },
  { x: 0.18, y: 0.22, z: 0.05, pitch: 0.32, yaw: -0.5, roll: 0.82 },
  { x: 0.16, y: 0.24, z: 0.06, pitch: 0.18, yaw: -0.25, roll: 0.45 },
];
const weapons = [0, 1, 2, 3, 4].map((g) => {
  const root = gunModel(g),
    skin = 0x493e36;
  // 右手
  box(root, 0, -0.14, 0.09, 0.118, 0.11, 0.13, skin);
  box(root, 0, -0.21, 0.24, 0.14, 0.15, 0.32, steel);
  if (g < 2 || g === 4) {
    // 左手
    box(root, -0.023, -0.076, -0.27, 0.145, 0.09, 0.12, skin);
    box(root, -0.127, -0.165, -0.19, 0.34, 0.125, 0.14, steel, 0.56);
  }
  const flash = new T.Group();
  box(flash, 0, 0.01, muzzleZ[g] - 0.07, 0.084, 0.075, 0.14, gold);
  root.add(flash);
  hands.add(root);
  return { root, flash };
});
const knife = new T.Group();
box(knife, 0, 0.012, -0.22, 0.052, 0.025, 0.42, 0xd9e1d4);
box(knife, 0, 0, 0.015, 0.16, 0.045, 0.045, gold);
box(knife, 0, 0, 0.13, 0.07, 0.055, 0.22, steel);
hands.add(knife);
// バックスタブの腕。奥行きが正しく重なるよう、実寸でカメラに付ける
const sleeve = 0x253c46,
  glove = 0x493e36;
const grabArm = new T.Group(),
  cutArm = new T.Group();
box(grabArm, -0.3, -0.27, -0.4, 0.11, 0.11, 0.42, sleeve, 0.2);
box(grabArm, -0.1, -0.23, -0.56, 0.46, 0.085, 0.085, sleeve, 0.08);
box(grabArm, 0.16, -0.21, -0.57, 0.09, 0.09, 0.1, glove);
box(cutArm, 0.12, -0.08, 0.16, 0.1, 0.1, 0.36, sleeve, -0.5);
box(cutArm, 0.05, -0.02, -0.02, 0.085, 0.085, 0.09, glove);
box(cutArm, -0.01, 0, -0.04, 0.05, 0.035, 0.035, gold);
box(cutArm, -0.13, 0, -0.04, 0.2, 0.04, 0.012, 0xd9e1d4);
const slash = new T.Group();
box(slash, 0, -0.17, -0.56, 0.22, 0.012, 0.01, 0xd0202a, -0.12);
box(slash, 0.04, -0.2, -0.56, 0.02, 0.06, 0.01, 0xd0202a);
cam.add(grabArm, cutArm, slash);
const ease = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};
function syncFinisher(title: boolean, a: (typeof actors)[number]) {
  const active = !title && a.hp > 0 && a.finisher > 0,
    t = active ? 1 - a.finisher / finisherTicks : 0,
    cut = 1 - finisherCutAt / finisherTicks;
  grabArm.visible = cutArm.visible = active;
  slash.visible = active && t >= cut && t < cut + 0.2;
  if (!active) return;
  const reach = ease(t / 0.22), // 左腕で首を掴む
    sweep = ease((t - 0.5) / 0.22), // ナイフを右から左へ引く
    drop = ease((t - 0.75) / 0.25); // 腕を下ろす
  grabArm.position.set(-0.35 * (1 - reach), -0.2 * (1 - reach) - 0.45 * drop, 0);
  cutArm.position.set(0.38 - 0.5 * sweep, -0.165 - 0.45 * drop - 0.2 * (1 - ease((t - 0.2) / 0.25)), -0.5);
}
const droppedModels = new Map<number, T.Group>();
const tracerGeometry = new T.BoxGeometry(1, 1, 1),
  tracerMaterials = [
    new T.MeshBasicMaterial({ color: 0x72eaff, transparent: true, opacity: 0.92, depthWrite: false }),
    new T.MeshBasicMaterial({ color: 0xffa45d, transparent: true, opacity: 0.92, depthWrite: false }),
  ],
  tracerMeshes = tracers.map(() => {
    const mesh = new T.Mesh(tracerGeometry, tracerMaterials[0]);
    mesh.visible = false;
    world.add(mesh);
    return mesh;
  }),
  tracerAxis = new T.Vector3(0, 0, 1),
  tracerDirection = new T.Vector3();
const muzzle = new T.Vector3(),
  muzzleTurn = new T.Euler(0, 0, 0, "YXZ");
function muzzlePosition(tracer: (typeof tracers)[number]) {
  const a = actors[tracer.shooter],
    viewer = viewActor(),
    first = a === viewer,
    z = muzzleZ[tracer.gun];
  if (first && s.zoom) return muzzle.set(tracer.x, tracer.y - 0.18, tracer.z);
  if (first)
    // 手持ちモデルの銃口。画面上の位置を変えずに、体の近くまで縮めて置く
    muzzle.set(0.215, -0.217, -0.48 + z).multiplyScalar(0.5);
  else muzzle.set(0.17, 1.33, -0.48 + z * 1.15);
  muzzleTurn.set(first ? a.pitch : 0, -a.yaw, 0);
  muzzle.applyEuler(muzzleTurn);
  muzzle.x += a.x;
  muzzle.y += first ? a.y + a.eye : a.y;
  muzzle.z += a.z;
  return muzzle;
}
function syncTracers(title: boolean) {
  for (let i = 0; i < tracers.length; i++) {
    const tracer = tracers[i],
      mesh = tracerMeshes[i],
      age = s.tick - tracer.tick;
    if (title || !tracer.serial || age < 0 || age > 14) {
      mesh.visible = false;
      continue;
    }
    if (mesh.userData.serial !== tracer.serial) {
      const from = muzzlePosition(tracer);
      tracerDirection.set(
        tracer.endX - from.x,
        tracer.endY - from.y,
        tracer.endZ - from.z,
      );
      const length = tracerDirection.length();
      if (length < 0.1) {
        mesh.visible = false;
        continue;
      }
      mesh.position.set(
        (from.x + tracer.endX) / 2,
        (from.y + tracer.endY) / 2,
        (from.z + tracer.endZ) / 2,
      );
      mesh.quaternion.setFromUnitVectors(tracerAxis, tracerDirection.normalize());
      mesh.scale.set(0.015, 0.015, length);
      mesh.material = tracerMaterials[tracer.team === p.team ? 0 : 1];
      mesh.userData.serial = tracer.serial;
    }
    mesh.visible = true;
  }
}
function droppedModel(gun: number) {
  const root = new T.Group(),
    model = gunModel(gun);
  root.add(model);
  root.scale.setScalar(1.4);
  root.rotation.z = Math.PI / 2; // 横倒しにして、上から形が分かるようにする
  return root;
}
function syncDroppedWeapons(title: boolean) {
  const active = new Set<number>();
  if (!title)
    for (const drop of droppedWeapons) {
      let root = droppedModels.get(drop.id);
      if (!root) {
        root = droppedModel(drop.gun);
        droppedModels.set(drop.id, root);
        world.add(root);
      }
      active.add(drop.id);
      root.position.set(drop.x, drop.y + 0.09, drop.z);
      root.rotation.y = (drop.id % 7) * 0.43;
    }
  for (const [id, root] of droppedModels)
    if (!active.has(id)) {
      world.remove(root);
      droppedModels.delete(id);
    }
}
export function resize() {
  renderer.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
}
resize();
export function draw(title: boolean, seconds: number) {
  syncDroppedWeapons(title);
  syncTracers(title);
  const viewer = viewActor();
  const fov = title ? 54 : s.zoom === 1 ? 32 : s.zoom ? 14 : 76;
  if (cam.fov !== fov) {
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
  if (title) {
    cam.position.set(-1, 4.8, 18);
    cam.rotation.set(0.024, -0.13, 0);
  } else if (viewer !== p) {
    cam.position.set(viewer.x, viewer.y + viewer.eye, viewer.z);
    cam.rotation.set(viewer.pitch, -viewer.yaw, 0);
  } else {
    const gain = p.finisher || p.heldBy >= 0
      ? 0
      : input.sens * 0.002 * (s.zoom ? input.mult / (s.zoom * 2) : 1);
    const pos = cameraPosition(seconds, p.yaw + input.mx * gain);
    cam.position.set(pos.x, pos.y + (p.hp ? p.eye : 0.43), pos.z);
    cam.rotation.set(
      Math.max(-1.53, Math.min(1.53, p.pitch - input.my * gain)),
      -p.yaw - input.mx * gain,
      0,
    );
  }
  sky.position.copy(cam.position);
  bomb.visible = !title && s.bomb && s.carrier < 0;
  bomb.position.set(s.bx, floorAt(s.bx, s.bz), s.bz);
  for (let i = 1; i < 10; i++) {
    const a = actors[i],
      b = bots[i];
    // 演出中の相手は、切った後も崩れ落ちるまで表示する
    const finishing = viewer.finisher > 0 && viewer.finisherTarget === i;
    b.root.visible = !title && i < s.count && (a.hp > 0 || finishing) && a !== viewer;
    if (!b.root.visible) continue;
    const slump = finishing && !a.hp ? 1 - viewer.finisher / finisherCutAt : 0;
    b.root.position.set(a.x, a.y - slump * slump * 1.1, a.z);
    b.root.rotation.order = "YXZ";
    b.root.rotation.x = finishing || a.heldBy >= 0 ? 0.1 + slump * 0.6 : 0;
    b.root.rotation.y = -a.yaw;
    b.flash.visible = !!a.flash;
    b.flash.position.z = -0.48 + muzzleZ[a.gun] * 1.15;
    b.guns.forEach((model, g) => (model.visible = a.gun === g));
    b.left.rotation.x =
      Math.sin(a.step * 2.922) *
      Math.min(0.52, 0.14 * Math.sqrt(a.vx * a.vx + a.vz * a.vz));
    b.right.rotation.x = -b.left.rotation.x;
    const color = a.team === p.team ? blue : red;
    for (let j = 0; j < 2; j++)
      (b.vest.children[j] as T.Mesh).material =
        mat.get(color) ?? mat.get(steel)!;
  }
  for (let i = 0; i < weapons.length; i++) {
    const v = weapons[i];
    v.root.visible =
      !title && viewer.hp > 0 && !viewer.knifeEquipped && viewer.gun === i && !s.zoom;
    if (!v.root.visible) continue;
    const reloadTotal = viewer.gun === 4 ? 45 : 230,
      r = viewer.reload ? Math.sin((viewer.reload * Math.PI) / reloadTotal) : 0,
      switchProgress = Math.max(
        0,
        Math.min(1, 1 - viewer.switchTicks / equipTicks[i]),
      ),
      settle = switchProgress * switchProgress * (3 - 2 * switchProgress),
      motion = equipMotions[i],
      remaining = 1 - settle;
    v.root.position.set(
      0.215 + motion.x * remaining,
      -0.225 - r * 0.13 + Math.sin(viewer.step * 2.91) * 0.006 - motion.y * remaining,
      -0.48 + viewer.flash * 0.009 + motion.z * remaining,
    );
    v.root.rotation.set(
      0.06 + viewer.flash * 0.011 + motion.pitch * remaining,
      0.18 + motion.yaw * remaining,
      r * 0.85 + motion.roll * remaining,
    );
    v.flash.visible = viewer.flash > 3;
  }
  syncFinisher(title, viewer);
  knife.visible = !title && viewer.hp > 0 && viewer.knifeEquipped && !viewer.finisher;
  if (knife.visible) {
    const swing = viewer.knifeSwing
      ? 1 - viewer.knifeSwing / knifeStats.swingTicks
      : 0;
    knife.position.set(0.25 - swing * 0.28, -0.19, -0.43);
    knife.rotation.set(0.08, -0.12 + swing * 0.2, 0.08 + Math.sin(swing * Math.PI) * 1.15);
  }
  renderer.render(world, cam);
}