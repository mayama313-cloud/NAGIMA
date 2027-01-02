import type { Equipment } from "./equipment.ts";
import { groundFinish, groundUV, wallFinish, wallUV } from "./surfaces.ts";
﻿import { paintEgyptWall, paintEgyptScenery, paintTunnel } from "./egyptview.ts";
import { egyptCrypt, midStairs } from "./mapData.ts";
import { lift } from "./mapData.ts";
import { bombFloor, flashlight, schoolLit } from "./game.ts";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  walls, groundAt, cryptOpen, sealProgress, mapInfo, mapId, mapSize, layout, wallDamage, isBroken, impactWall, impactSize, VOXEL,
} from "./world.ts";
import {
  cameraPosition, landingImpact,
  c4Age, c4Radius, c4ExpansionTicks,
  network,
  viewActor, replayHooks,
  finisherTicks,
  finisherCutAt,
  actors,
  p,
  state as s,
  input,
  knifeStats,
  equipTicks, SMG, BORIIIK,
  droppedWeapons,
  tracers,
  impacts,
  reloadTimeOf,
  bloodHits,
  visionFov, holdingItem,
} from "./game.ts";
import { nades, zones, blasts, nadeTuning, FLASH, FRAG, SMOKE, MOLOTOV, REMOTE, HOLE_CHARGE, TURRET, isSmokeCleared, smokeBlocks, smokeHeight } from "./grenade.ts";
import { upperBody, legPose, legLength, type Point } from "./pose.ts";

const renderer = new T.WebGLRenderer({
  antialias: true,
  powerPreference: "high-performance",
});
document.body.prepend(renderer.domElement);
const world = new T.Scene(),
  cam = new T.PerspectiveCamera(76, 1, 0.035, 210);
cam.rotation.order = "YXZ";
world.add(cam);
const beach = mapId === "okinawa"; // 沖縄・万座ビーチ
const egypt = mapId === "egypt";
const school = mapId === "school";
const hospital = mapId === "hospital";
const hospitalScene = hospital ? await import("./hospitalview.ts") : undefined;
const schoolScene = school ? await import("./schoolview.ts") : undefined;
schoolScene?.installSchoolShader();
world.fog = new T.FogExp2(hospital ? 0x7f968a : beach ? 0xc4ebf2 : egypt ? 0xf3d9a4 : 0xdbdcd6, beach ? 0.007 : egypt ? 0.006 : 0.016);
const sky = new T.Mesh(
  new T.SphereGeometry(145, 40, 24),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader:
      "varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 v;void main(){
 vec3 n=normalize(v);float sun=distance(n,normalize(vec3(.31,.22,-1.)));
 vec3 c=mix(${beach ? "vec3(.77,.92,.95),vec3(.04,.39,.84)" : egypt ? "vec3(.98,.86,.62),vec3(.1,.45,.82)" : "vec3(1.,.79,.57),vec3(.12,.47,.63)"},smoothstep(-.05,.57,n.y));
 c+=${beach ? "vec3(.2,.18,.12)" : "vec3(.6,.32,.12)"}*exp(-sun*6.)+vec3(.4,.6,.8)*(1.-smoothstep(.072,.075,sun));
 gl_FragColor=vec4(c,1.);}`,
  }),
);
world.add(sky);
const light = new T.DirectionalLight(beach ? 0xfff4da : 0xffefda, 2.1);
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
world.add(light, new T.HemisphereLight(0xfff8ef, 0xb2c9e2, 1.95));
const steel = 0x253c46,
  crane = 0xb19b62,
  white = 0xf2e9cc,
  gold = 0xffaa24;
const groundMap = groundFinish();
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
    if (y <= 0 && h <= 0.5 && w > 1 && d > 1) groundUV(geo);
    else geo.getAttribute("uv").array.fill(0);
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
  parent: T.Object3D = world,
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
  parent.add(m);
}
const snowy = mapId === "sapporo";
// エジプトの B：抜ける床（lid）と、その下の地下墓室
const lid = new T.Group();
const sealMarks: T.Group[] = [];
if (egypt) {
  const c = egyptCrypt, e = mapSize / 2 + 2, cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2,
    w = c.x1 - c.x0, d = c.z1 - c.z0, sand = 0xdcc08a, stone = 0x8c7350;
  const ground = (x0: number, x1: number, z0: number, z1: number) =>
    box(world, (x0 + x1) / 2, -0.125, (z0 + z1) / 2, x1 - x0, 0.25, z1 - z0, sand);
  ground(-e, e, -e, c.z0);
  const [west,east,north,south] = midStairs;
  ground(-e, e, c.z1, north);
  ground(-e, west, north, south);
  ground(east, e, north, south);
  ground(-e, e, south, e);
  ground(-e, c.x0, c.z0, c.z1);
  ground(c.x1, e, c.z0, c.z1);
  paintTunnel((...args) => box(world, ...args));
  // 天井に埋め込んだ明かりで広間と曲がり角を示す。
  const lamp = new T.MeshBasicMaterial({ color: 0xffdb86 });
  for (const [x, z] of [
    [-4.5, 4],
    [-4.5, 0],
    [1, 0],
    [6, -0.5],
    [11.5, -0.5],
    [11.5, -5.7],
    [16, -5.7],
  ]) {
    box(world, x, -0.258, z, 1.5, 0.016, 0.72, 0x604321);
    box(world, x, -0.27, z, 1.39, 0.012, 0.61, 0xe8b53a);
    const panel = new T.Mesh(cube, lamp);
    panel.scale.set(1.25, 0.01, 0.48);
    panel.position.set(x, -0.28, z);
    world.add(panel);
  }
  sign("B ↓", -4.5, 0.54, 7.04, 1.9, "#074b60");
  sign("B →", -4.5, -1.3, -2.97, 1.55, "#074b60");
  sign("B →", 11.5, -1.3, -6.97, 1.55, "#074b60");
  sign("B", 12.97, -1.3, -0.5, 1.45, "#074b60", -Math.PI/2);
  sign("MID →", 21.5, -1.3, -5.03, 1.55, "#074b60", Math.PI);
  sign("B", 23, -1.65, -12.97, 1.25, "#074b60");
  const { seals } = c;
  for (const x of seals.xs) {
    const mark = new T.Group();
    mark.position.set(x, seals.y, c.z0);
    box(world, x, seals.y, c.z0 + 0.025, seals.size, seals.size, 0.05, 0x523727);
    box(mark, 0, 0, 0.055, seals.size - 0.08, seals.size - 0.08, 0.025, 0xe0b35c);
    for (const side of [-1, 1])
      box(mark, 0, side * 0.45, 0.075, 1.12, 0.09, 0.02, side > 0 ? 0x907340 : 0x2a9d8f);
    box(mark, 0, 0, 0.09, 0.48, 0.48, 0.025, 0x174354, Math.PI / 4);
    box(mark, 0, 0, 0.11, 0.25, 0.25, 0.025, 0xffde81, Math.PI / 4);
    sealMarks.push(mark);
    world.add(mark);
  }
  sign("砂の封印", 23, -1.03, -12.95, 1.48, "#66361e");
  sign("MID", -5.97, -1.3, -0.5, 1.55, "#074b60", Math.PI/2);
  const n = 24, step = (c.stairEnd - c.z0) / n;
  for (let i = 0; i < n; i++) {
    const tall = c.depth * (1 - (i + 0.5) / n);
    box(world, (c.x0 + c.stairX) / 2, -c.depth + tall / 2, c.z0 + step * (i + 0.5),
      c.stairX - c.x0, tall, step, i % 2 ? 0xc9a96a : 0xb08d57);
  }
  const [a, b, f, g, h] = c.cover;
  box(world, (a + b) / 2, -c.depth + h / 2, (f + g) / 2, b - a, h, g - f, 0xe8b53a);
  box(lid, cx, -0.125, cz, w, 0.25, d, sand);
  // ひび割れ風の線で、抜ける床だと分かるようにする
  for (let i = 1; i < 4; i++) {
    box(lid, cx, 0.004, c.z0 + i * 2, w - 0.6, 0.008, 0.07, stone);
    box(lid, c.x0 + i * 2, 0.005, cz, 0.07, 0.008, d - 1.2, stone);
  }
  world.add(lid);
} else if (!school)
box(world, 0, -0.25, 0, mapSize + 4, 0.5, mapSize + 4, snowy ? 0xdde5ea : beach ? 0xf0dcaa : egypt ? 0xdcc08a : hospital ? 0x9ba79b : 0xada99f);
for (let i = 4 - mapSize / 2; !hospital && !school && !beach && !snowy && !egypt && i <= mapSize / 2 - 4; i += 4) {
  box(world, i, 0.002, 0, 0.018, 0.004, mapSize, snowy ? 0xb4c0c8 : 0x756e61);
  box(world, 0, 0.002, i, mapSize, 0.004, 0.018, snowy ? 0xb4c0c8 : 0x756e61);
}
if (snowy) {
  // 斜面の雪。当たり判定と同じ groundAt で頂点の高さを決める
  const size = mapSize + 4,
    geometry = new T.PlaneGeometry(size, size, size * 2, size * 2).rotateX(-Math.PI / 2),
    position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++)
    position.setY(i, groundAt(position.getX(i), position.getZ(i)) + 0.003);
  geometry.computeVertexNormals();
  groundUV(geometry);
  const snow = new T.Mesh(geometry, new T.MeshLambertMaterial({ color: 0xdde5ea, map: groundMap }));
  snow.receiveShadow = true;
  world.add(snow);
}
if (beach) {
  const info = mapInfo as unknown as { decks: number[][]; stairs: number[][] };
  // 海の家：当たり判定と同じ箱を描く
  for (const [x, z, w, d, y0, y1] of info.decks)
    box(world, x, (y0 + y1) / 2, z, w, y1 - y0, d, y1 - y0 > 0.5 ? 0xf2ead8 : 0x9a6b3f);
  for (const [x, z, w, d, , y1] of info.decks)
    if (w > 4 && d > 1) sign("海の家", x, y1 + 3.3, z + d / 2 + 0.2, 2.2, "#82714e", 0); // 視界を塞がない高さに小さく出す
    else if (y1 > 3) box(world, x, y1, z, w + 0.04, 0.1, d + 0.04, 0x82714e);
  // 階段：判定はなめらかな坂。段は細かくしてずれを小さくする
  for (const [foot, top, end, z0, z1, h] of info.stairs) {
    const n = 24, step = (top - foot) / n;
    for (let i = 0; i < n; i++) {
      const tall = (h * (i + 0.5)) / n;
      box(world, foot + step * (i + 0.5), tall / 2, (z0 + z1) / 2, Math.abs(step), tall, z1 - z0,
        i % 2 ? 0x9a6b3f : 0x8a5d35);
    }
    box(world, (top + end) / 2, h / 2, (z0 + z1) / 2, Math.abs(end - top), h, z1 - z0, 0x9a6b3f);
  }
}
// 建物・遮蔽物・箱。高さで見た目を変える（world.ts の layout から作られる）
const wallMaterial = new T.MeshLambertMaterial({ vertexColors: true, map: wallFinish() });
const wallParts = walls.map((b) => {
  const start = parts.length;
  const { x, z, w, d, h } = b;
  if (school) {
    schoolScene!.paintSchoolWall(b, (...args) => box(world, ...args));
  } else if (hospital) {
    hospitalScene!.paintHospitalWall((...args) => box(world, ...args), b);
  } else if (egypt) {
    paintEgyptWall((...args) => box(world, ...args), b);
  } else if (b.low) {
    // 西の海側は低い岩場だけ描いて、海を見渡せるようにする
    box(world, x, b.low / 2, z, w, b.low, d, 0x8d8478);
  } else if (b.kind === "C" || b.kind === "c") {
    // 斜面では当たり判定が列ごとに分かれる。共有する頂点の高さを揃えて車体をつなぐ。
    const base = groundAt(x, z);
    box(world, x, h / 2, z, w, h, d, 0x697d87);
    if (b.kind === "C") {
      box(world, x, h - 0.3, z, w + 0.01, 0.4, d + 0.01, 0x22333d);
    } else if (w === 1) {
      box(world, x, base + 0.25, z, 0.65, 0.5, d + 0.01, 0x15181b);
    } else {
      box(world, x, base + 0.25, z, w + 0.01, 0.5, 0.65, 0x15181b);
    }
    for (let i = start; i < parts.length; i++) {
      const pos = parts[i].getAttribute("position");
      for (let j = 0; j < pos.count; j++) {
        const y = pos.getY(j);
        if (y > 0) pos.setY(j, y - base + groundAt(x, pos.getZ(j)));
      }
      parts[i].computeVertexNormals();
    }
  } else if (b.kind === "P") {
    box(world, x, h / 2, z, w, h, d, 0x547278);
    box(world, x, h - 0.45, z, w + 0.01, 0.4, d + 0.01, 0xf2f2f2);
  } else if (b.kind === "|") {
    box(world, x, h / 2, z, w, h, d, 0xd5d9dc);
  } else if (h - groundAt(x, z) >= 4) {
    // 建物：漆喰の壁、石の土台、瓦の縁
    const plaster = snowy ? (x < -7 ? 0x8fa3b0 : x > 7 ? 0x9b8f86 : 0xc7cdd1)
      : beach ? (x > 7 ? 0xf4efe2 : 0xd9cbae) // 白いホテルと琉球石灰岩
      : x < -7 ? 0xbba88b : x > 7 ? 0xb9b0a0 : 0xc1baab;
    box(world, x, h / 2, z, w, h, d, plaster);
    box(world, x, 0.25, z, w + 0.06, 0.5, d + 0.06, 0x787979);
    box(world, x, h - 0.06, z, w + 0.16, 0.18, d + 0.16, snowy ? 0xf4f8fa : beach ? 0x82714e : 0x536473); // 冬は屋根に雪
  } else if (h - groundAt(x, z) >= 3) {
    // 高い遮蔽物：金属コンテナ
    // 本体は縁取りより少し低くして、上の面が重ならないようにする
    box(world, x, (h - 0.03) / 2, z, w, h - 0.03, d, beach ? 0x62939b : 0x71878c);
    for (const y of [0.08, h - 0.08])
      box(world, x, y, z, w + 0.06, 0.16, d + 0.06, steel);
  } else {
    // 乗れる低い箱：木箱
    // サッポロでは雪山として描く
    box(world, x, (h - 0.03) / 2, z, w, h - 0.03, d, snowy ? 0xe9f0f4 : 0xad9268);
    for (const y of [0.06, h - 0.06])
      box(world, x, y, z, w + 0.04, 0.12, d + 0.04, snowy ? 0xc3d2dc : 0x776347);
  }
  const original = parts.splice(start);
  for (const g of original) wallUV(g, b);
  const colors = original.map(g => new T.Color().fromBufferAttribute(g.getAttribute("color"), 0));
  return { b, original, colors, damaged: undefined as T.Mesh | undefined, version: -1 };
});
const wallMesh = new T.Mesh(mergeGeometries(wallParts.flatMap(p => p.original)), wallMaterial);
wallMesh.castShadow = wallMesh.receiveShadow = true;
world.add(wallMesh);
// サイトの範囲を床に描き、上にサイト名の看板を出す
const cryptMarker = new T.Group();
function siteMarker(site: { x: number; z: number; half: number }, i: number,
  parent: T.Object3D, floor = 0) {
  const col = i === 0 ? 0xe4b14b : 0x527b93,
    label = i === 0 ? "A" : school || hospital ? "ABC"[i] : !egypt ? "B" : floor < 0 ? "B 地下" : "B 地上",
    size = site.half * 2;
  for (const j of [-site.half, site.half]) {
    box(parent, site.x + j, floor + 0.012, site.z, 0.14, 0.02, size, col);
    box(parent, site.x, floor + 0.012, site.z + j, size, 0.02, 0.14, col);
  }
  if (floor < 0) return;
  for (const angle of [0, Math.PI])
    sign(label, site.x, floor + (hospital ? 3.2 : 5.4), site.z, label.length > 1 ? 4 : 2.6, i === 0 ? "#8a661d" : "#065a69", angle, parent);
}
mapInfo.sites.forEach((site, i) => {
  if (egypt && i === 1) {
    siteMarker(egyptCrypt.surfaceSite, i, world);
    siteMarker(egyptCrypt.cryptSite, i, cryptMarker, -egyptCrypt.depth);
    world.add(cryptMarker);
  } else if (!school) siteMarker(site, i, world);
});
// 背景はマップの外にだけ置く
if (egypt) paintEgyptScenery((...args) => box(world, ...args), mapSize);
if (hospital) {
  // 天井は下向きの片面。上からの観戦では中が見える
  const ceiling = new T.Mesh(new T.PlaneGeometry(mapSize, mapSize), new T.MeshBasicMaterial({ color: 0x8f968c }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 4.2;
  world.add(ceiling);
}
hospitalScene?.paintHospitalScenery((...args) => box(world, ...args), (label, x, y, z) => {
  for (const angle of [0, Math.PI]) sign(label, x, y, z, 2.8, "#7a1519", angle, world);
});
for (let i = 0; i < 42 && !hospital && !snowy && !beach && !egypt && !school; i++) {
  const x = ((i * 13) % 61) - 30,
    h = 5 + ((i * 31) % 16);
  box(world, x, h / 2, -36 - (i % 5) * 6, 4, h, 5, 0x71808a);
  box(world, -39, h / 2, x, 5, h, 4, 0x647585);
}
for (const x of hospital || snowy || beach || egypt || school ? [] : [-21, 12, 32]) {
  const z = x === 12 ? -27 : -34;
  for (const j of [-1, 1]) {
    box(world, x + j * 3, 8, z, 0.85, 17, 1.2, crane, j * 0.19);
    box(world, x + j * 2, 19, z, 0.3, 9, 0.38, crane, j * 0.4);
    box(world, x + j * 5, 19.3, z, 0.085, 13, 0.085, steel, j * 0.97);
  }
  box(world, x, 16, z, 25, 0.7, 1.2, crane);
  box(world, x - 4, 16.8, z, 4, 1.6, 2.6, white);
  box(world, x + 8, 13, z, 0.07, 6, 0.07, steel);
  box(world, x + 8, 10, z, 0.7, 0.55, 0.8, gold);
  for (let i = -12; i < 12; i++)
    box(world, x + i, 16.65, z, 0.09, 1.38, 0.1, crane, i % 2 ? 0.8 : -0.8);
  box(world, x, 17.1, z, 25, 0.11, 0.18, crane);
}
if (snowy) {
  // 給油所の屋根看板と、周りの街並み
  const [cx, cz, cw, cd, y0, y1] = (mapInfo as { canopy?: number[] }).canopy!;
  box(world, cx, (y0 + y1) / 2, cz, cw, y1 - y0, cd, 0x547278);
  box(world, cx, y1 - 0.02, cz, cw - 0.4, 0.08, cd - 0.4, 0xf4f8fa);
  for (const angle of [0, Math.PI]) sign("GAS", cx, 6.2, cz, 8, "#547278", angle);
  for (let i = 0; i < 40; i++) {
    const at = ((i * 13) % 71) - 35,
      h = 5 + ((i * 31) % 12),
      edge = mapSize / 2 + 7 + (i % 3) * 5;
    box(world, at, h / 2, i % 2 ? -edge : edge, 4, h, 4, 0x8794a0);
    box(world, i % 2 ? -edge : edge, h / 2, at, 4, h, 4, 0x7b8894);
  }
}
// ヤシの木。当たり判定がないので、建物の上とマップの外にだけ置く
function palm(x: number, y: number, z: number) {
  box(world, x, y + 2, z, 0.35, 4, 0.35, 0x8a6440);
  for (let i = 0; i < 7; i++) {
    box(world, 0, 0, 0, 1, 1, 1, i % 2 ? 0x2f8f4a : 0x46a84f);
    parts[parts.length - 1].scale(2.3, 0.07, 0.6).translate(1.15, 0, 0)
      .rotateZ(-0.3).rotateY((i * Math.PI * 2) / 7).translate(x, y + 4.2, z);
  }
}
if (beach) {
  // 建物の上：周囲3×3マスがすべて壁の場所だけ
  for (let r = 3; r < mapSize - 1; r += 7)
    for (let c = 6; c < mapSize - 1; c += 7)
      if ([-1, 0, 1].every(dr => [-1, 0, 1].every(dc => layout[r + dr][c + dc] === "#")))
        palm(c + 0.5 - mapSize / 2, 7, r + 0.5 - mapSize / 2);
  // 西の岩場の先の小島
  for (const [x, z] of [[-48, -18], [-55, 14]]) {
    box(world, x, 0, z, 7, 1, 6, 0xf0dcaa);
    palm(x - 1, 0.5, z);
    palm(x + 2, 0.5, z + 1);
  }
}
if (parts.length) {
  const harbor = new T.Mesh(
    mergeGeometries(parts),
    new T.MeshLambertMaterial({ vertexColors: true, map: groundMap }),
  );
  harbor.castShadow = harbor.receiveShadow = true;
  world.add(harbor);
}
for (const g of parts) g.dispose();
parts.length = 0;
// 海。沖は深い青、近くはエメラルドグリーン。shallow はマップ内の浅瀬
const seaTime = { value: 0 };
function seaPlane(w: number, d: number, x: number, y: number, opacity: number) {
  const m = new T.Mesh(
    new T.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new T.ShaderMaterial({
      transparent: opacity < 1,
      depthWrite: opacity >= 1,
      uniforms: { time: seaTime, opacity: { value: opacity } },
      vertexShader:
        "varying vec3 v;void main(){v=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);}",
      fragmentShader: `uniform float time,opacity;varying vec3 v;void main(){
 float a=sin(v.x*1.3+time*1.6+sin(v.z*.7)),b=sin(v.z*1.7-time*1.1+sin(v.x*.5));
 vec3 c=mix(vec3(.12,.84,.76),vec3(.0,.33,.66),smoothstep(30.,75.,length(v.xz)));
 c+=vec3(.5)*pow(max(0.,a*b),6.);
 c=mix(c,vec3(.77,.92,.95),smoothstep(80.,140.,length(v.xz)));
 gl_FragColor=vec4(c,opacity);}`,
    }),
  );
  m.position.set(x, y, 0);
  world.add(m);
}
if (beach) {
  seaPlane(300, 300, 0, -0.12, 1);
  const [left, right] = (mapInfo as { sea?: [number, number] }).sea!;
  seaPlane(right - left + 1, mapSize, (left + right + 1) / 2 - mapSize / 2, 0.025, 0.6);
}
// 武器モデル。手持ち・ボット・落ちている武器で共通。前方は -Z。
const tube = new T.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2);
const muzzleZ = [-0.6, -1.02, -0.15, -0.25, -0.62, -0.58, -0.8, -0.45, -0.82];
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
const gunGeometry = new Map<number, T.BufferGeometry>();
const gunMaterial = new T.MeshStandardMaterial({ vertexColors: true });
function gunModel(gun: number) {
  const cached = gunGeometry.get(gun);
  if (cached) return new T.Mesh(cached, gunMaterial);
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
  } else if (gun === SMG) {
    // ボークトル：短いレシーバー、グリップ内の弾倉と円筒形の消音器
    const frame = 0x39474c, accent = 0xe5a044;
    b(frame, 0, -0.035, 0.087, 0.105, 0.31);
    b(black, -0.056, -0.04, 0.078, 0.042, 0.265);
    b(dark, -0.12, 0.059, 0.059, 0.15, 0.075, -0.13);
    b(black, -0.212, 0.071, 0.052, 0.07, 0.059, -0.13);
    b(frame, -0.244, 0.075, 0.06, 0.014, 0.07);
    b(black, -0.06, -0.16, 0.07, 0.1, 0.11);
    b(dark, 0.012, -0.2, 0.08, 0.085, 0.065);
    t(black, 0.012, -0.34, 0.031, 0.22);
    t(frame, 0.012, -0.265, 0.034, 0.045);
    t(accent, 0.012, -0.29, 0.032, 0.008);
    for (const z of [-0.41, -0.425, -0.44]) t(dark, 0.012, z, 0.032, 0.006);
    b(black, 0.055, -0.035, 0.058, 0.014, 0.28);
    for (let i = 0; i < 8; i++) b(frame, 0.065, -0.14 + i * 0.023, 0.056, 0.008, 0.013);
    for (const sign of [-1, 1]) {
      box(g, sign * 0.022, 0.079, 0.083, 0.013, 0.036, 0.033, dark);
      box(g, sign * 0.022, 0.088, 0.101, 0.006, 0.006, 0.004, accent);
      box(g, sign * 0.044, 0.018, -0.04, 0.004, 0.025, 0.088, black);
      box(g, sign * 0.029, 0, 0.17, 0.012, 0.017, 0.14, frame);
    }
    b(black, -0.031, 0.24, 0.075, 0.112, 0.029);
    b(accent, 0.08, -0.184, 0.01, 0.026, 0.012);
  } else if (gun === BORIIIK) {
    // Boriiik: AWPより小さい灰色のボディ、角形のマズルブレーキと短いスコープ
    const gray = 0x858d93, deep = 0x565d63;
    b(gray, -0.01, -0.02, 0.085, 0.1, 0.4);
    t(deep, 0.015, -0.49, 0.019, 0.58);
    b(gray, 0.015, -0.79, 0.07, 0.05, 0.07);
    t(deep, 0.125, -0.02, 0.035, 0.2);
    t(gray, 0.125, -0.14, 0.048, 0.06);
    t(gray, 0.125, 0.09, 0.042, 0.05);
    t(0xffb347, 0.125, -0.173, 0.037, 0.008);
    b(deep, 0.07, -0.07, 0.03, 0.06, 0.03);
    b(deep, 0.07, 0.04, 0.03, 0.06, 0.03);
    b(deep, -0.095, -0.07, 0.055, 0.08, 0.075);
    b(black, -0.095, 0.09, 0.05, 0.11, 0.055, -0.3);
    b(gray, 0.005, 0.27, 0.05, 0.045, 0.16);
    b(gray, -0.075, 0.25, 0.045, 0.035, 0.14, -0.25);
    b(deep, -0.035, 0.36, 0.07, 0.14, 0.04);
  } else if (gun === 5) {
    // M4A1: 黒い本体、太い消音器、まっすぐなマガジン
    b(dark, 0, 0, 0.085, 0.11, 0.36);
    b(black, 0.085, 0.02, 0.045, 0.045, 0.24);
    b(black, 0.005, -0.27, 0.09, 0.09, 0.2);
    t(dark, 0.012, -0.47, 0.034, 0.22);
    b(black, -0.13, -0.08, 0.052, 0.19, 0.08, -0.08);
    b(black, -0.095, 0.11, 0.055, 0.13, 0.065, -0.3);
    b(black, -0.005, 0.27, 0.045, 0.045, 0.2);
    b(dark, -0.04, 0.37, 0.07, 0.15, 0.06);
  } else if (gun === 6) {
    // Quarten: 長い銃身と小さな照準器のDMR
    b(dark, 0, 0, 0.08, 0.11, 0.46);
    b(0x8d7a55, -0.01, -0.3, 0.07, 0.085, 0.2);
    t(black, 0.015, -0.6, 0.022, 0.4);
    t(dark, 0.015, -0.78, 0.034, 0.06);
    b(black, -0.11, -0.04, 0.055, 0.13, 0.09);
    b(black, -0.095, 0.13, 0.055, 0.13, 0.065, -0.3);
    b(0x8d7a55, -0.015, 0.33, 0.065, 0.12, 0.22);
    t(black, 0.105, -0.02, 0.032, 0.18);
    b(black, 0.068, -0.02, 0.03, 0.03, 0.08);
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
  // All pieces move together. Share the same rigid mesh across hands, bots and drops.
  const geometry = mergeGeometries(g.children.map(child => {
    const mesh = child as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
    mesh.updateMatrix();
    const piece = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    const rgb = new Float32Array(piece.getAttribute("position").count * 3);
    for (let i = 0; i < rgb.length; i += 3) mesh.material.color.toArray(rgb, i);
    return piece.setAttribute("color", new T.BufferAttribute(rgb, 3));
  }));
  gunGeometry.set(gun, geometry);
  return new T.Mesh(geometry, gunMaterial);
}
// Shared box faces use the same UVs for a one-pixel inner edge at any distance.
// The edge is shaded with the suit, including the school's flashlight and fog.
function uniformMaterial(enemy: boolean) {
  const material = new T.MeshLambertMaterial({ vertexColors: true });
  if (school) {
    // 点灯中の手元からの反射で、逆光でも服の色が読み取れるようにする。
    material.emissive.setHex(enemy ? 0x54141a : 0x123745);
  }
  if (enemy) {
    material.onBeforeCompile = shader => {
      shader.defines = { ...shader.defines, USE_UV: 1 };
      shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `
        #include <color_fragment>
        vec2 width = max(fwidth(vUv), vec2(0.00001));
        vec2 pixels = min(vUv, 1.0 - vUv) / width;
        float edge = 1.0 - smoothstep(0.35, 1.25, min(pixels.x, pixels.y));
        // Keep narrow, distant limbs red even when less than two pixels wide.
        diffuseColor.rgb *= 1.0 - edge * mix(0.82, 0.32, smoothstep(0.2, 0.6, max(width.x, width.y)));
      `);
    };
  }
  return material;
}
// The rigid upper body is one draw per actor. Legs still use the animated joints.
function uniform(enemy: boolean) {
  const armor = enemy ? 0xff3340 : 0x19c4ed;
  const suit = enemy ? 0xd5273c : 0x226485;
  const trim = enemy ? 0x591f32 : 0x193649;
  function panel(color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    const geometry = cube.clone().scale(w, h, d);
    const pos = geometry.getAttribute("position"), tint = new T.Color(color);
    const rgb = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const shade = 0.58 + y * 0.32 + pos.getY(i) / h * 0.34;
      tint.setHex(color).multiplyScalar(shade).toArray(rgb, i * 3);
    }
    geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
    return geometry.translate(x, y, z);
  }
  return {
    material: uniformMaterial(enemy),
    torso: mergeGeometries([
      panel(suit, ...upperBody.torso),
      panel(trim, ...upperBody.face),
      panel(0xffdf93, ...upperBody.visor),
      panel(armor, ...upperBody.helmet),
      panel(armor, ...upperBody.vest),
      panel(suit, ...upperBody.leftArm),
      panel(suit, ...upperBody.rightArm),
    ]),
    thigh: panel(suit, 0, 0.63, 0, 0.16, legLength, 0.2).translate(0, -0.63, 0),
    shin: panel(suit, 0, 0.21, 0, 0.15, legLength, 0.18).translate(0, -0.21, 0),
    shoe: panel(trim, 0, 0.07, 0, 0.17, 0.14, 0.24).translate(0, -0.07, 0),
  };
}
const friendly = uniform(false), hostile = uniform(true);
// フラッシュ中だけ、バイザーを白く覆い、顔の前面に淡い光を重ねる。
const blindVisor = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
const visorGlow = new T.Mesh(new T.PlaneGeometry(0.48, 0.32), new T.MeshBasicMaterial({
  map: makeVisorGlow(), transparent: true, depthWrite: false, toneMapped: false,
  blending: T.AdditiveBlending,
}));
function makeVisorGlow() {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = ctx.shadowColor = "white";
  ctx.shadowBlur = 28;
  ctx.fillRect(52, 48, 88, 32);
  return new T.CanvasTexture(canvas);
}
const bots = actors.map(() => {
  const root = new T.Group(),
    flash = new T.Group(),
    left = new T.Group(),
    right = new T.Group();
  // しゃがみで下がる部分（胴・頭・腕・武器）と、縮む脚を分ける
  const upper = new T.Group();
  upper.add(flash);
  root.add(upper, left, right);
  const guns: T.Mesh[] = [];
  const clothing: { mesh: T.Mesh; part: "torso" | "thigh" | "shin" | "shoe" }[] = [];
  function wear(parent: T.Group, part: typeof clothing[number]["part"]) {
    const mesh = new T.Mesh(friendly[part], friendly.material);
    parent.add(mesh);
    clothing.push({ mesh, part });
  }
  wear(upper, "torso");
  const eyes = new T.Mesh(cube, blindVisor);
  const [x, y, z, w, h, d] = upperBody.visor;
  eyes.position.set(x, y, z);
  eyes.scale.set(w + 0.002, h + 0.002, d + 0.002);
  const glow = visorGlow.clone();
  glow.rotation.y = Math.PI;
  glow.position.set(x, y, z - d / 2 - 0.003);
  upper.add(eyes, glow);
  for (const leg of [left, right]) {
    wear(leg, "thigh");
    wear(leg, "shin");
    wear(leg, "shoe");
  }
  let current = friendly;
  function dress(team: typeof friendly) {
    if (current === team) return;
    current = team;
    for (const { mesh, part } of clothing) {
      mesh.geometry = team[part];
      mesh.material = team.material;
    }
  }
  left.position.x = -0.1;
  right.position.x = 0.1;
  box(flash, 0.17, 1.33, 0, 0.15, 0.15, 0.2, gold);
  const lens = school ? new T.Mesh(new T.SphereGeometry(0.05, 8, 6),
    new T.MeshBasicMaterial({ color: 0xfff1d0 })) : undefined;
  if (lens) {
    lens.position.set(-0.22, 1.32, -0.47);
    upper.add(lens);
    for (const { mesh } of clothing) mesh.receiveShadow = true;
  }
  world.add(root);
  return { root, upper, dress, flash, left, right, guns, lens, eyes, glow };
});
// 脚の骨1本を2点の間に置く
function placeBone(mesh: T.Object3D, from: Point, to: Point) {
  mesh.position.set(0, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  mesh.rotation.x = Math.atan2(from[1] - to[1], from[0] - to[0]);
}
const bomb = new T.Group();
box(bomb, 0, 0.18, 0, 0.6, 0.36, 0.46, steel);
box(bomb, 0, 0.37, 0, 0.46, 0.06, 0.3, gold);
world.add(bomb);

// Render the front of the wave outside, then its dark interior as it passes the camera.
const waveMaterial = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { age: { value: 0 }, fade: { value: 1 }, inside: { value: false } },
  vertexShader: `
    varying vec3 direction, eyeRay;
    void main() {
      direction = position;
      vec4 point = modelMatrix * vec4(position, 1.);
      eyeRay = cameraPosition - point.xyz;
      gl_Position = projectionMatrix * viewMatrix * point;
    }`,
  fragmentShader: `
    varying vec3 direction, eyeRay;
    uniform float age, fade;
    uniform bool inside;
    void main() {
      vec3 n = normalize(direction);
      float t = age * 4.;
      float curl = sin(13.*n.x + t + 2.*sin(9.*n.z - t))
                 + sin(17.*n.z - t + 3.*n.y);
      float bands = sin(37.*n.y + curl * 2. + t);
      float veins = pow(max(0., bands), 16.);
      float edge = inside ? 0. : 1. - clamp(dot(n, normalize(eyeRay)), 0., 1.);
      vec3 dark = vec3(.009,.006,.024) + vec3(.018,.012,.038) * (1.+bands);
      vec3 glow = mix(vec3(.28,.15,.78), vec3(.32,.94,1.), .5+.25*curl);
      vec3 color = dark + glow * (.09*veins + pow(edge, 3.)*(.65+.45*veins))
                 + vec3(.68,.87,1.) * pow(edge, 12.);
      gl_FragColor = vec4(color, fade);
    }`,
});
const wave = new T.Mesh(new T.SphereGeometry(1, 96, 64), waveMaterial);
wave.renderOrder = 10;
world.add(wave);
function syncC4(title: boolean) {
  const age = c4Age();
  bomb.visible = !title && s.bomb && s.carrier < 0 && age < 0;
  bomb.position.set(s.bx, bombFloor(), s.bz);
  const fade = 1 - T.MathUtils.smoothstep(age, c4ExpansionTicks + 16, c4ExpansionTicks + 100);
  wave.visible = !title && age > 0 && fade > 0;
  if (!wave.visible) return;
  const radius = c4Radius(age);
  wave.position.copy(bomb.position);
  wave.position.y += 0.2;
  if (school) {
    const at = lift(wave.position.x, wave.position.y, wave.position.z);
    wave.position.set(at.x, at.y, at.z);
  }
  wave.scale.setScalar(radius);
  const inside = cam.position.distanceTo(wave.position) <= radius;
  const side = inside ? T.BackSide : T.FrontSide;
  if (waveMaterial.side !== side) {
    waveMaterial.side = side;
    waveMaterial.needsUpdate = true;
  }
  waveMaterial.depthTest = !inside;
  waveMaterial.uniforms.inside.value = inside;
  waveMaterial.uniforms.age.value = age / 128;
  waveMaterial.uniforms.fade.value = fade;
}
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
  { x: 0.13, y: 0.16, z: 0.03, pitch: -0.22, yaw: -0.1, roll: -0.34 },
  { x: 0.18, y: 0.26, z: 0.07, pitch: 0.2, yaw: 0.3, roll: 0.4 },
  { x: 0.09, y: 0.15, z: 0.04, pitch: -0.14, yaw: -0.2, roll: -0.27 },
  { x: 0.15, y: 0.22, z: 0.05, pitch: 0.17, yaw: -0.22, roll: 0.4 }, // Boriiik
];
const weapons: { root: T.Mesh; flash: T.Group }[] = [];
function ensureWeapon(g: number) {
  if (weapons[g]) return;
  for (const bot of bots) {
    const model = gunModel(g);
    model.position.set(0.17, 1.33, -0.48);
    model.scale.setScalar(1.15);
    model.visible = false;
    bot.upper.add(model);
    bot.guns[g] = model;
  }
  const root = gunModel(g),
    skin = 0x493e36;
  // 右手
  box(root, 0, -0.14, 0.09, 0.118, 0.11, 0.13, skin);
  box(root, 0, -0.21, 0.24, 0.14, 0.15, 0.32, steel);
  if (g < 2 || g >= 4) {
    // 左手
    box(root, -0.023, -0.076, g === SMG ? -0.16 : -0.27, 0.145, 0.09, 0.12, skin);
    box(root, -0.127, -0.165, g === SMG ? -0.09 : -0.19, 0.34, 0.125, 0.14, steel, 0.56);
  }
  const flash = new T.Group();
  if (g === SMG) box(flash, 0, 0.012, muzzleZ[g] - 0.012, 0.025, 0.025, 0.025, gold);
  else box(flash, 0, 0.01, muzzleZ[g] - 0.07, 0.084, 0.075, 0.14, gold);
  root.add(flash);
  schoolScene?.noLift(root);
  hands.add(root);
  root.visible = false;
  weapons[g] = { root, flash };
}
const knife = new T.Group();
box(knife, 0, 0.012, -0.22, 0.052, 0.025, 0.42, 0xd9e1d4);
box(knife, 0, 0, 0.015, 0.16, 0.045, 0.045, gold);
box(knife, 0, 0, 0.13, 0.07, 0.055, 0.22, steel);
hands.add(knife);
// バックスタブの腕。奥行きが正しく重なるよう、実寸でカメラに付ける
// 手に持つC4と解除装置
const c4Hand = new T.Group();
box(c4Hand, 0, 0, 0, 0.26, 0.09, 0.18, 0x5b4a32);
box(c4Hand, 0, 0.055, 0.01, 0.13, 0.025, 0.1, 0x1b2226);
box(c4Hand, 0.08, 0.075, -0.04, 0.025, 0.02, 0.025, 0xd83a2e);
const kitModel = new T.Group();
box(kitModel, 0, 0, 0, 0.3, 0.14, 0.2, 0x2f6b4a);
box(kitModel, 0, 0.09, 0, 0.14, 0.04, 0.04, 0x1b2226);
box(kitModel, 0, 0.02, 0.105, 0.08, 0.05, 0.02, 0xf2c14e);
const kitHand = kitModel.clone();
for (const item of [c4Hand, kitHand]) {
  item.position.set(0.14, -0.2, -0.45);
  item.rotation.set(0.35, 0.1, 0);
  hands.add(item);
}
const heldItems = bots.map(({ upper }) => {
  const bomb = c4Hand.clone(), kit = kitModel.clone();
  for (const item of [bomb, kit]) {
    item.position.set(0, 1.25, -0.42);
    item.rotation.set(0.35, 0, 0);
    upper.add(item);
  }
  return { bomb, kit };
});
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
  chargeMaterial = new T.MeshBasicMaterial({ color: 0x71fff2 }),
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
  else muzzle.set(0.17, 1.33 - Math.max(0, 1.6 - a.eye), -0.48 + z * 1.15);
  muzzleTurn.set(first ? a.pitch : 0, -a.yaw, 0);
  muzzle.applyEuler(muzzleTurn);
  muzzle.x += a.x;
  muzzle.y += first ? a.y + a.eye : a.y;
  muzzle.z += a.z;
  return muzzle;
}
// 壁越しでも全員に同じ予告を表示。カメラの直近は薄くして視界を確保する。
function makeChargeWarnings() {
  const warningTube = new T.CylinderGeometry(1, 1, 1, 16, 1, true).rotateX(Math.PI / 2);
  const warningRing = new T.TorusGeometry(0.115, 0.012, 6, 24);
  return actors.map(() => {
    const root = new T.Group();
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, side: T.DoubleSide,
      uniforms: { pulse: { value: 1 } },
      vertexShader: `
        varying float distanceToEye;
        void main() {
          vec4 pos = modelViewMatrix * vec4(position, 1.);
          distanceToEye = -pos.z;
          gl_Position = projectionMatrix * pos;
        }`,
      fragmentShader: `
        uniform float pulse;
        varying float distanceToEye;
        void main() {
          gl_FragColor = vec4(1., 0.38, 0.025, pulse * smoothstep(0.08, 0.65, distanceToEye));
        }`,
    });
    const core = new T.Mesh(warningTube, material);
    core.position.z = nadeTuning.chargeRange / 2;
    core.scale.set(0.026, 0.026, nadeTuning.chargeRange);
    root.add(core);
    for (let i = 0; i <= nadeTuning.chargeRange; i++) {
      const ring = new T.Mesh(warningRing, material);
      ring.position.z = i;
      root.add(ring);
    }
    root.renderOrder = 15;
    world.add(root);
    root.visible = false;
    return { root, material };
  });
}
let chargeWarnings: ReturnType<typeof makeChargeWarnings> | undefined;
function syncChargeWarnings(title: boolean) {
  if (!chargeWarnings) {
    if (title || !actors.some(a => a.chargeTicks > 0)) return;
    chargeWarnings = makeChargeWarnings();
  }
  for (const a of actors) {
    const { root, material } = chargeWarnings[a.id];
    root.visible = !title && a.id < s.count && a.hp > 0 && a.chargeTicks > 0;
    if (!root.visible) continue;
    const { x, y, z, dx, dy, dz } = a.chargeRay;
    root.position.set(x, y, z);
    if (school) {
      const at = lift(x, y, z);
      root.position.set(at.x, at.y, at.z);
    }
    root.quaternion.setFromUnitVectors(tracerAxis, tracerDirection.set(dx, dy, dz).normalize());
    const beat = nadeTuning.chargeBeatTicks;
    material.uniforms.pulse.value = 0.45 + 0.5 * ((a.chargeTicks - 1) % beat + 1) / beat;
  }
}
// A new online match can reuse the previous match's shot IDs.
export function resetTracerMeshes() {
  for (const mesh of tracerMeshes) {
    mesh.visible = false;
    mesh.userData.serial = 0;
  }
}

function syncTracers(title: boolean) {
  for (let i = 0; i < tracers.length; i++) {
    const tracer = tracers[i],
      mesh = tracerMeshes[i],
      age = s.tick - tracer.tick;
    // M4A1はスモークを通る弾道が見えない
    if (title || !tracer.serial || age < 0 || age > 14 ||
        ((tracer.gun === 5 || tracer.gun === SMG) && smokeBlocks(tracer.x, tracer.y, tracer.z,
          tracer.endX, tracer.endY, tracer.endZ))) {
      mesh.visible = false;
      continue;
    }
    if (mesh.userData.serial !== tracer.serial || replayHooks.viewer) {
      const from = tracer.gun === -1 ? tracer : muzzlePosition(tracer);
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
      const charge = tracer.gun === -1, width = charge ? 0.055 : 0.015;
      mesh.scale.set(width, width, length);
      mesh.material = charge ? chargeMaterial : tracerMaterials[tracer.team === (replayHooks.viewer ?? p).team ? 0 : 1];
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
        if (drop.gun === -1) {
          ensureGrenade(drop.nade);
          root = nadePool[drop.nade][0].clone();
          root.visible = true;
          root.rotation.set(0, 0, Math.PI / 2);
        } else root = droppedModel(drop.gun);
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
// ---- 弾痕と貫通の跡 ----
// deep=false: 黒い跡。deep=true: 縁が欠けて中がえぐれた穴
function impactTexture(deep: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  const blob = (radius: number, jag: number, color: string, ox = 0, oy = 0) => {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 18; i++) {
      const a = (i * Math.PI) / 9,
        r = radius * (1 + jag * Math.sin(i * 7.3) * Math.cos(i * 3.1));
      c.lineTo(64 + ox + Math.cos(a) * r, 64 + oy + Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
  };
  if (deep) {
    c.strokeStyle = "rgba(20,14,10,0.8)";
    c.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const a = i * 0.93;
      c.beginPath();
      c.moveTo(64, 64);
      c.lineTo(64 + Math.cos(a) * (44 + (i % 3) * 8), 64 + Math.sin(a) * (44 + (i % 3) * 8));
      c.stroke();
    }
    blob(42, 0.35, "rgba(40,30,22,0.75)"); // 外側の欠け
    blob(32, 0.3, "#efe3cc", 0, 5); // 下の縁は光が当たる
    blob(31, 0.3, "#5a4636", 0, -2); // くぼみの内側
    blob(21, 0.3, "#241a12", 0, -5);
    blob(12, 0.2, "#000000", 0, -3);
  } else {
    blob(34, 0.3, "rgba(15,12,10,0.35)");
    blob(21, 0.2, "rgba(10,8,6,0.85)");
    blob(11, 0.1, "#000000");
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}
const impactMaterials = [false, true].map((deep) => new T.MeshBasicMaterial({
    map: impactTexture(deep),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })),
  impactPlane = new T.PlaneGeometry(1, 1),
  impactMeshes = impacts.map(() => {
    const mesh = new T.Mesh(impactPlane, impactMaterials[0]);
    mesh.visible = false;
    world.add(mesh);
    return mesh;
  }),
  chipCount = 6,
  chips = new T.InstancedMesh(cube, new T.MeshLambertMaterial(), impacts.length * chipCount),
  chip = new T.Object3D(),
  chipColor = new T.Color(),
  faceAxis = new T.Vector3(0, 0, 1),
  normal = new T.Vector3();
chips.frustumCulled = false;
chip.scale.setScalar(0);
chip.updateMatrix();
for (let i = 0; i < chips.count; i++) {
  chips.setMatrixAt(i, chip.matrix);
  chips.setColorAt(i, chipColor);
}
world.add(chips);
function syncImpacts(title: boolean) {
  chips.visible = !title;
  let moved = false;
  impacts.forEach((hit, i) => {
    const mesh = impactMeshes[i];
    // 同期で壁だけが更新された場合も、弾痕の支持面と飾り縁の厚さを再確認する。
    const fresh = mesh.userData.serial !== hit.serial ||
      (hit.serial > 0 && mesh.userData.wallVersion !== wallDamage.version);
    if (fresh) {
      mesh.userData.wallVersion = wallDamage.version;
      mesh.userData.wall = hit.serial > 0 ? impactWall(hit) : undefined;
    }
    const wall = mesh.userData.wall;
    mesh.visible = !title && !!wall;
    const age = s.tick - hit.tick,
      flying = !!wall && hit.kind > 0 && age >= 0 && age < 48;
    if (!fresh && !flying && !mesh.userData.hadChips) return;
    mesh.userData.serial = hit.serial;
    normal.set(hit.nx, hit.ny, hit.nz);
    // 壁の飾り縁に埋まらないように、その分だけ手前に出す
    const { y, wallHeight: h } = hit,
      lip = wall?.carved || wall?.low || egypt ? 0 : h >= 4 ? (y > h - 0.15 ? 0.085 : y < 0.5 ? 0.035 : 0)
        : h >= 3 ? (y < 0.16 || y > h - 0.16 ? 0.035 : 0)
          : y < 0.12 || y > h - 0.12 ? 0.025 : 0,
      out = 0.0005 + (hit.serial % 8) * 0.0001 + (hit.ny ? 0 : lip);
    if (fresh) {
      mesh.material = impactMaterials[hit.kind ? 1 : 0];
      mesh.position.set(hit.x, hit.y, hit.z).addScaledVector(normal, out);
      mesh.quaternion.setFromUnitVectors(faceAxis, normal);
      mesh.scale.setScalar(impactSize(hit.kind));
    }
    // 飛び散った破片は消す。前フレームのインスタンスも一度だけ消去する。
    if (!flying && !mesh.userData.hadChips) return;
    mesh.userData.hadChips = flying;
    for (let k = 0; k < chipCount; k++) {
      const a = hit.serial * 2.4 + k * 1.05,
        t = age / 128,
        radius = 0.04 + t * (0.8 + (k % 3) * 0.3),
        forward = out + t * (1.2 + (k % 2) * 0.8);
      chip.position.set(
        hit.x + hit.nx * forward + Math.cos(a) * radius * (hit.nx ? 0 : 1),
        hit.y + hit.ny * forward + Math.sin(a) * radius * (hit.ny ? 0 : 1) - 6 * t * t,
        hit.z + hit.nz * forward + (hit.nz ? 0 : hit.nx ? Math.cos(a) * radius : Math.sin(a) * radius),
      );
      chip.rotation.set(a, a * 2 + t * 9, a * 3);
      chip.scale.setScalar(flying ? (0.018 + (k % 3) * 0.009) * Math.min(1, (48 - age) / 12) : 0);
      chip.updateMatrix();
      chips.setMatrixAt(i * chipCount + k, chip.matrix);
      chips.setColorAt(i * chipCount + k, chipColor.setHex(hit.chip));
    }
    moved = true;
  });
  if (moved) {
    chips.instanceMatrix.needsUpdate = true;
    chips.instanceColor!.needsUpdate = true;
  }
}
// ---- 血しぶき ----
const bloodDrops = 8,
  bloodTicks = 34,
  blood = new T.InstancedMesh(
    cube,
    new T.MeshBasicMaterial({ color: 0xb3121b }),
    bloodHits.length * bloodDrops,
  ),
  drop = new T.Object3D(),
  bloodShown = bloodHits.map(() => false);
blood.frustumCulled = false;
drop.scale.setScalar(0);
drop.updateMatrix();
for (let i = 0; i < blood.count; i++) blood.setMatrixAt(i, drop.matrix);
world.add(blood);
function syncBlood(title: boolean) {
  blood.visible = !title;
  const viewerId = viewActor().id;
  bloodHits.forEach((hit, i) => {
    const age = s.tick - hit.tick,
      // 自分に当たった血は、画面をふさぐので出さない
      live = hit.serial > 0 && hit.target !== viewerId && age >= 0 && age < bloodTicks;
    if (!live && !bloodShown[i]) return;
    bloodShown[i] = live;
    const t = age / 128;
    for (let k = 0; k < bloodDrops; k++) {
      const a = hit.serial * 2.4 + k * 0.8,
        // 多くは弾の進む向きへ、一部は撃った側へはね返る
        along = k % 3 === 0 ? -0.8 : 0.7 + (k % 4) * 0.35,
        spread = 0.35 + (k % 3) * 0.3;
      drop.position.set(
        hit.x + (hit.dx * along + Math.cos(a) * spread) * t,
        hit.y + (hit.dy * along + Math.sin(a) * spread) * t - 5 * t * t,
        hit.z + (hit.dz * along + Math.sin(a * 1.7) * spread) * t,
      );
      drop.rotation.set(a, a * 2, 0);
      drop.scale.setScalar(live ? (hit.head ? 0.05 : 0.038) * (1 - age / bloodTicks) * (1 + (k % 2) * 0.5) : 0);
      drop.updateMatrix();
      blood.setMatrixAt(i * bloodDrops + k, drop.matrix);
    }
    blood.instanceMatrix.needsUpdate = true;
  });
}
// ---- 投げもの ----
const ball = new T.SphereGeometry(1, 14, 10),
  cone = new T.ConeGeometry(1, 1, 7);
const nadeColors = [0xdfe5e8, 0x55632f, 0x8fa39a, 0xd9661f, 0x30353a, 0x16444b, 0xf2c21b];
function nadeModel(type: number) {
  const g = new T.Group(),
    body = new T.Mesh(ball, new T.MeshStandardMaterial({ color: nadeColors[type] }));
  if (type === TURRET) {
    const yellow = nadeColors[TURRET], dark = 0x24282e;
    // 三脚
    for (const angle of [0, 2.1, -2.1]) {
      const leg = new T.Group();
      leg.rotation.y = angle;
      box(leg, 0, -0.01, 0.1, 0.045, 0.04, 0.22, dark);
      box(leg, 0, -0.055, 0.21, 0.07, 0.05, 0.07, yellow);
      g.add(leg);
    }
    box(g, 0, 0.1, 0, 0.07, 0.24, 0.07, steel);
    // 回転する砲塔（-z が正面）
    const head = new T.Group();
    head.name = "head";
    head.position.y = 0.32;
    box(head, 0, 0, 0, 0.22, 0.16, 0.22, yellow);
    box(head, 0, 0.095, 0.02, 0.14, 0.035, 0.16, dark);
    for (const x of [-0.145, 0.145]) {
      box(head, x, -0.01, 0, 0.07, 0.11, 0.18, dark);
      box(head, x, -0.01, -0.17, 0.035, 0.035, 0.18, steel);
    }
    box(head, 0.07, 0.17, 0.07, 0.012, 0.13, 0.012, steel);
    box(head, 0, 0.005, -0.116, 0.1, 0.06, 0.015, dark);
    const eye = new T.Mesh(ball, new T.MeshBasicMaterial({ color: 0xff3030 }));
    eye.scale.setScalar(0.028);
    eye.position.set(0, 0.005, -0.128);
    const laser = new T.Mesh(eye.geometry, eye.material);
    laser.name = "laser";
    laser.scale.set(0.005, 0.005, 0.7);
    laser.position.set(0, 0.005, -0.83);
    head.add(eye, laser);
    g.add(head);
    body.visible = false;
  } else if (type === HOLE_CHARGE) {
    box(g, 0, 0, 0, 0.135, 0.135, 0.36, nadeColors[type]);
    box(g, 0, -0.085, 0.065, 0.075, 0.11, 0.1, steel);
    for (const z of [-0.15, -0.1, 0.14]) box(g, 0, 0, z, 0.15, 0.15, 0.024, gold);
    box(g, 0, 0.078, -0.02, 0.045, 0.02, 0.16, steel);
    body.scale.set(0.043, 0.043, 0.012);
    body.position.z = 0.18;
    body.material.emissive.setHex(0x20ebdf);
  } else if (type === REMOTE) {
    box(g, 0, 0, 0, 0.23, 0.135, 0.17, nadeColors[type]);
    for (const x of [-0.075, 0.075]) box(g, x, 0, 0, 0.028, 0.15, 0.18, gold);
    box(g, 0.09, 0.11, 0, 0.012, 0.11, 0.012, steel);
    body.material.emissive.setHex(0xff1010);
    body.name = "warning";
    body.scale.setScalar(0.16);
    body.visible = false;
  } else if (type === MOLOTOV) {
    body.scale.set(0.07, 0.11, 0.07);
    box(g, 0, 0.14, 0, 0.04, 0.09, 0.04, 0x8b5a2b);
    box(g, 0, 0.2, 0, 0.05, 0.05, 0.05, gold);
  } else {
    body.scale.set(0.085, type === SMOKE ? 0.13 : 0.085, 0.085);
    box(g, 0, type === SMOKE ? 0.14 : 0.1, 0, 0.05, 0.04, 0.05, steel);
  }
  g.add(body);
  world.add(g);
  g.visible = false;
  return g;
}
const nadePool: T.Group[][] = [], heldNades: T.Group[] = [];
function ensureGrenade(type: number) {
  if (heldNades[type]) return;
  nadePool[type] = Array.from({ length: 10 }, () => nadeModel(type));
  const model = nadeModel(type);
  box(model, 0.02, -0.08, 0.06, 0.12, 0.1, 0.13, 0x493e36);
  box(model, 0.05, -0.16, 0.22, 0.14, 0.15, 0.32, steel);
  hands.add(model);
  model.position.set(0.24, -0.2, -0.5);
  if (type === TURRET) {
    model.scale.setScalar(0.5);
    model.getObjectByName("laser")!.visible = false;
  }
  heldNades[type] = model;
  if (type === HOLE_CHARGE) {
    heldPulse = chargePulse(model, true);
    chargeModels = makeChargeModels();
    chargeWarnings ??= makeChargeWarnings();
  }
  if (type === SMOKE) smokePool = makeSmokePool();
  if (type === MOLOTOV) firePool = makeFirePool();
  schoolScene?.noLift(model);
}
// ビープに合わせて照準側と銃口側のリングを収束させる。
let pulseGeometry: T.TorusGeometry | undefined;
function chargePulse(model: T.Group, rear: boolean) {
  const material = new T.MeshBasicMaterial({ color: 0x71fff2, transparent: true, depthWrite: false });
  pulseGeometry ??= new T.TorusGeometry(1, 0.055, 6, 32);
  const ring = new T.Mesh(pulseGeometry, material);
  ring.position.z = rear ? 0.198 : -0.2;
  model.add(ring);
  return (ticks: number) => {
    ring.visible = ticks > 0;
    if (!ticks) return;
    const beat = nadeTuning.chargeBeatTicks;
    const phase = ((ticks - 1) % beat + 1) / beat;
    ring.scale.setScalar((rear ? 0.04 : 0.075) * (1 + phase * 1.5));
    material.opacity = 0.35 + 0.65 * phase;
    material.color.setHex(ticks <= beat ? 0xffbe49 : 0x71fff2);
  };
}
let heldPulse: ReturnType<typeof chargePulse> | undefined;
let chargeModels: ReturnType<typeof makeChargeModels> | undefined;
const makeChargeModels = () => bots.map(b => {
  const model = nadeModel(HOLE_CHARGE);
  model.position.set(0.17, 1.33, -0.48);
  b.upper.add(model);
  return { model, pulse: chargePulse(model, false) };
});
const smokeMaterial = new T.MeshLambertMaterial({ color: 0xaab2b4, side: T.DoubleSide }),
  fireMaterials = [0xff5a14, 0xffa21f, 0xffd95a].map((color) =>
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
let smokePool: T.Group[] = [], firePool: T.Group[] = [];
const makeSmokePool = () => Array.from({ length: 10 }, () => {
    const g = new T.Group();
    // 中心と、そのまわりに重ねた球で煙の塊を作る
    for (let i = 0; i < 22; i++) {
      const puff = new T.Mesh(ball, smokeMaterial),
        a = i * 2.4,
        y = 1 - (i / 21) * 1.7,
        r = Math.sqrt(Math.max(0, 1 - y * y)) * 0.6;
      puff.userData.centerY = y * 0.45 + 0.3;
      puff.position.set(Math.cos(a) * r, puff.userData.centerY, Math.sin(a) * r);
      puff.scale.setScalar(i ? 0.48 : 0.8);
      g.add(puff);
    }
    world.add(g);
    return g;
  });
const makeFirePool = () => Array.from({ length: 10 }, () => {
    const g = new T.Group();
    for (let i = 0; i < 30; i++) {
      const flame = new T.Mesh(cone, fireMaterials[i % 3]),
        a = i * 2.4,
        r = Math.sqrt(i / 30);
      flame.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      g.add(flame);
    }
    world.add(g);
    return g;
  });
const blastPool = blasts.map(() => {
    const mesh = new T.Mesh(ball, new T.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    world.add(mesh);
    return mesh;
  });
function syncNades(title: boolean) {
  const used = nadeColors.map(() => 0);
  for (const pool of nadePool) if (pool) for (const model of pool) model.visible = false;
  if (!title)
    for (const n of nades) {
      ensureGrenade(n.type);
      const model = nadePool[n.type][used[n.type]++];
      if (!model) continue;
      model.visible = true;
      model.position.set(n.x, n.y, n.z);
      if (n.stuck) model.rotation.set(0, 0, 0);
      else model.rotation.set(n.age * 0.09, 0, n.age * 0.06);
      if (n.type === TURRET) {
        if (n.stuck) model.rotation.y = -n.vx;
        model.getObjectByName("head")!.rotation.y = n.stuck ? n.vx - n.vz : 0;
        model.getObjectByName("laser")!.visible = !!n.stuck && n.age >= 128;
      }
      if (n.type === REMOTE)
        model.getObjectByName("warning")!.visible = !!n.fuse && (n.fuse - 1) % 16 >= 8;
    }
  let smokes = 0, fires = 0;
  for (const g of [...smokePool, ...firePool]) g.visible = false;
 if (!title)
    for (const zone of zones) {
      ensureGrenade(zone.type);
      const fire = zone.type === MOLOTOV,
        g = fire ? firePool[fires++] : smokePool[smokes++];
      if (!g) continue;
      if (!fire && isSmokeCleared(zone)) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      g.position.set(zone.x, zone.y, zone.z);
      const fade = Math.min(1, (zone.life - zone.age) / 128);
      if (fire) {
        g.scale.set(zone.r, 1, zone.r);
        g.children.forEach((flame, i) => {
          const h = (0.25 + 0.3 * Math.abs(Math.sin(zone.age * 0.07 + i * 1.7))) * fade;
          flame.position.y = h / 2;
          flame.scale.set(0.11, h, 0.11);
        });
      } else {
        // 吹き飛ばしから復帰した直後は、少し時間をかけて煙が膨らみ戻る
        const recover = zone.clearedUntil !== undefined
          ? Math.min(1, Math.max(0, (zone.age - zone.clearedUntil) / 64))
          : 1;
        const radius = zone.r * Math.min(1, zone.age / 80) * fade * recover;
        g.scale.setScalar(radius);
        // 横の広がりを保ち、各球の上下端を床と天井の間に収める。
        const ceiling = radius > 0 ? smokeHeight(zone) / radius : Infinity;
        for (const puff of g.children) {
          const bottom = Math.max(0, puff.userData.centerY - puff.scale.x),
            top = Math.min(ceiling, puff.userData.centerY + puff.scale.x);
          puff.position.y = (bottom + top) / 2;
          puff.scale.y = (top - bottom) / 2;
        }
      }
    }
  blasts.forEach((blast, i) => {
    const mesh = blastPool[i],
      age = s.tick - blast.tick,
      // 煙とモロトフは残る効果があるので、爆発の光はフラッシュとフラグだけ
      live = !title && blast.serial > 0 && age >= 0 && age < 40 && (blast.type <= FRAG || blast.type === REMOTE);
    mesh.visible = live;
    if (!live) return;
    const t = age / 40,
      material = mesh.material as T.MeshBasicMaterial;
    const fragScale = nadeTuning.fragRadius / 5;
    mesh.position.set(blast.x, blast.y, blast.z);
    mesh.scale.setScalar(
      blast.type === REMOTE
        ? 0.5 + t * 4
        : blast.type === FRAG
          ? (0.4 + t * 2.6) * fragScale
          : 0.3 + t * 1.2,
    );
    material.color.setHex(blast.type !== FLASH ? 0xff8a1e : 0xffffff);
    material.opacity = 1 - t;
  });
  const viewer = viewActor();
  if (!title && viewer.nadeEquipped && viewer.nade >= 0) ensureGrenade(viewer.nade);
  heldPulse?.(viewer.chargeTicks);
  heldNades.forEach((model, type) => (model.visible =
    !title && viewer.hp > 0 && viewer.nadeEquipped && viewer.nade === type));
}
// ---- 壊れた壁の断面 ----
// Generate only exposed solid faces so neither trim nor shadows span an opening.
function carvedGeometry({ b, colors }: typeof wallParts[number]) {
  // 万座の低い岩場は、壊れても低いまま描く
  const height = b.low ?? b.h,
    origin = [b.x - b.w / 2, 0, b.z - b.d / 2],
    size = [b.w / VOXEL, Math.ceil(height / VOXEL), b.d / VOXEL],
    positions: number[] = [], normals: number[] = [], rgb: number[] = [], indices: number[] = [],
    chip = new T.Color(),
    gone = (i: number, j: number, k: number) => isBroken(
      origin[0] + (i + 0.5) * VOXEL, (j + 0.5) * VOXEL, origin[2] + (k + 0.5) * VOXEL);
  for (let k = 0; k < size[2]; k++)
    for (let j = 0; j < size[1]; j++)
      for (let i = 0; i < size[0]; i++) {
        if (gone(i, j, k)) continue;
        const cell = [i, j, k];
        for (let axis = 0; axis < 3; axis++) {
          const u = (axis + 1) % 3, v = (axis + 2) % 3;
          for (const side of [-1, 1]) {
            const neighbor = cell[axis] + side;
            const outer = neighbor < 0 || neighbor >= size[axis];
            if (!outer && !gone(i + (axis === 0 ? side : 0), j + (axis === 1 ? side : 0),
                k + (axis === 2 ? side : 0))) continue;
            const band = j === size[1] - 1 ? 2 : j < (b.h >= 4 ? 2 : 1) ? 1 : 0;
            const color = outer ? colors[band] ?? colors[0] : chip.setHex(b.material.chip)
              .multiplyScalar(0.34 + ((i * 7 + j * 13 + k * 5 + axis) % 6) * 0.035);
            const base = positions.length / 3;
            for (const [du, dv] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
              const p = [...cell];
              p[axis] += side > 0 ? 1 : 0;
              p[u] += du;
              p[v] += dv;
              positions.push(origin[0] + p[0] * VOXEL, Math.min(height, p[1] * VOXEL), origin[2] + p[2] * VOXEL);
              normals.push(axis === 0 ? side : 0, axis === 1 ? side : 0, axis === 2 ? side : 0);
              rgb.push(color.r, color.g, color.b);
            }
            if (side > 0) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
            else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
          }
        }
      }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  geometry.setIndex(indices);
  wallUV(geometry, b);
  return geometry;
}
let wallVersion = -1;
function syncWalls() {
  if (wallVersion === wallDamage.version) return;
  wallVersion = wallDamage.version;
  sealMarks.forEach((mark, i) => {
    const progress = sealProgress(i);
    mark.visible = progress < 1;
    const scale = 1 - 0.65 * progress;
    mark.scale.set(scale, scale, 1);
  });
  let regroup = false;
  for (const part of wallParts) {
    if (part.b.carved) {
      if (part.version === part.b.version) continue;
      part.version = part.b.version!;
      const geometry = carvedGeometry(part);
      if (part.damaged) {
        part.damaged.geometry.dispose();
        part.damaged.geometry = geometry;
      } else {
        part.damaged = new T.Mesh(geometry, wallMaterial);
        part.damaged.castShadow = part.damaged.receiveShadow = true;
        world.add(part.damaged);
        regroup = true;
      }
    } else if (part.damaged) {
      world.remove(part.damaged);
      part.damaged.geometry.dispose();
      part.damaged = undefined;
      regroup = true;
    }
  }
  if (regroup) {
    wallMesh.geometry.dispose();
    wallMesh.geometry = mergeGeometries(wallParts.flatMap(p => p.damaged ? [] : p.original));
  }
  renderer.shadowMap.needsUpdate = true;
}
export function resize() {
  renderer.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
}
resize();
// 夜の学校：左手の懐中電灯だけで照らす。見える距離は固定で、暗さの設定は明るさだけを変える
let lens: T.Mesh<T.BoxGeometry, T.MeshBasicMaterial>;
const torch = new T.SpotLight(0xfff1d0, 0, flashlight.range, (flashlight.angle * Math.PI) / 180, 0.35, 1.2);
if (school) {
  world.traverse((o) => {
    if ((o as T.Light).isLight) o.visible = false;
  });
  sky.visible = false;
  renderer.shadowMap.type = T.BasicShadowMap;
  renderer.shadowMap.autoUpdate = true;
  schoolScene!.setupShadow(torch);
  world.background = new T.Color(0x000000);
  // 懐中電灯の届く距離より先は、どの設定でも完全な闇
  world.fog = new T.Fog(0x000000, 8, flashlight.range);
  torch.position.set(-0.32, -flashlight.drop, -0.15); // 左手
  torch.target.position.set(-0.05, -0.08, -6);
  // 左手と懐中電灯
  const hand = new T.Mesh(new T.BoxGeometry(0.09, 0.09, 0.24), new T.MeshBasicMaterial({ color: 0x14161a }));
  hand.position.set(-0.27, -0.23, -0.5);
  lens = new T.Mesh(new T.BoxGeometry(0.07, 0.07, 0.02), new T.MeshBasicMaterial({ color: 0xfff1d0 }));
  lens.position.set(0, 0, -0.13);
  hand.add(lens);
  cam.add(hand);
  schoolScene!.noLift(cam);
  cam.add(torch, torch.target, schoolScene!.closeLight);
  schoolScene!.buildSchool(world);
}
let lastSchoolFrame = 0;
function updateSchool(title: boolean) {
  if (!school) return;
  const dark = Math.max(0, Math.min(1, input.darkness));
  const intensity = 2.2 * Math.pow(5, torch.decay) * (0.75 + (1 - dark) * 0.75);
  const lit = schoolScene!.updateLights(title, intensity);
  torch.intensity = lit ? intensity : 0;
  torch.shadow.needsUpdate = lit;
  lens.material.color.setHex(lit ? 0xfff1d0 : 0x191d24);
  const now = performance.now() / 1000, delta = Math.min(0.05, now - lastSchoolFrame);
  lastSchoolFrame = now;
  schoolScene!.updateSchool(delta, lit);
}

// 着地全体で一度だけ沈み込み、小さく跳ね返って静止する。各折り返しで速度はゼロ。
function landingPitch(progress: number, power: number) {
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const dip = 0.018 * power * (0.6 + 0.4 * power);
  if (progress < 0.24) return -dip * smooth(progress / 0.24);
  if (progress < 0.68) return dip * (1.24 * smooth((progress - 0.24) / 0.44) - 1);
  return dip * 0.24 * (1 - smooth((progress - 0.68) / 0.32));
}

const revealMaterial = new T.MeshBasicMaterial({
  color: 0xff001d, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
});
export function draw(title: boolean, seconds: number) {
  updateSchool(title);
  seaTime.value = seconds;
  syncDroppedWeapons(title);
  syncTracers(title);
  syncChargeWarnings(title);
  syncImpacts(title);
  syncWalls();
  lid.visible = egypt && !cryptOpen();
  cryptMarker.visible = egypt;
  syncBlood(title);
  syncNades(title);
  const viewer = viewActor();
  const fov = title ? 54 : visionFov(s.zoom);
  if (cam.fov !== fov) {
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
  if (title && school) {
    cam.position.set(-6, 1.6, 27.6); // 1階の廊下
    cam.rotation.set(-0.05, -Math.PI / 2, 0);
  } else if (title && beach) {
    cam.position.set(-12, 15, 30); // 屋根越しに海を見渡す
    cam.rotation.set(-0.27, 0.65, 0);
  } else if (title) {
    cam.position.set(-1, 4.8, 18);
    cam.rotation.set(0.024, -0.13, 0);
  } else if (viewer !== p || replayHooks.viewer) {
    cam.position.set(viewer.x, viewer.y + viewer.eye, viewer.z);
    cam.rotation.set(viewer.pitch, -viewer.yaw, 0);
  } else {
    const gain = p.finisher || p.heldBy >= 0
      ? 0
      : input.sens * 0.002 * (s.zoom === 3 ? input.mult * 0.55 : s.zoom ? input.mult / (s.zoom * 2) : 1);
    const pos = cameraPosition(seconds, p.yaw + input.mx * gain);
    const offset = network.cameraOffset;
    const eye = p.hp ? p.eye : 0.43;
    cam.position.set(pos.x + offset.x, pos.y + offset.y + eye, pos.z + offset.z);
    // 通信補正の補間で地下の壁に近クリップ面が入る時は、補正前の視点を使う。
    if (egypt && cam.position.y < 0.15 &&
        groundAt(cam.position.x, cam.position.z, 0.15, cam.position.y) > cam.position.y - 0.15)
      cam.position.set(pos.x, pos.y + eye, pos.z);
    cam.rotation.set(
      Math.max(-1.53, Math.min(1.53, p.pitch - input.my * gain)),
      -p.yaw - input.mx * gain,
      0,
    );
  }
  // 視点だけを沈ませて戻す。入力角や反動には書き戻さず、スコープの拡大も補正する。
  const impact = title || !viewer.hp ? 0 : landingImpact(viewer, seconds);
  if (impact) {
    const progress = 1 - impact / viewer.landingPower;
    cam.rotation.x += landingPitch(progress, viewer.landingPower) * fov / visionFov(0);
  }
  if (school) {
    const at = lift(cam.position.x, cam.position.y, cam.position.z);
    cam.position.set(at.x, at.y, at.z);
    // 途中で作られる物も、積み重ねる前の位置で消されないようにする
    world.traverse((o) => (o.frustumCulled = false));
  }
  sky.position.copy(cam.position);
  syncC4(title);
  // 0番（プレイヤー自身）も含める。飛ばすと、モデルが原点に表示されたまま残る
  for (let i = 0; i < 10; i++) {
    const a = actors[i],
      b = bots[i];
    // 演出中の相手は、切った後も崩れ落ちるまで表示する
    const finishing = viewer.finisher > 0 && viewer.finisherTarget === i;
    b.root.visible = !title && i < s.count && (a.hp > 0 || finishing) && a !== viewer;
    if (school && b.root.visible && !finishing) b.root.visible = schoolLit(a);
    if (!b.root.visible) continue;
    b.eyes.visible = b.glow.visible = a.hp > 0 && a.blind > 0;
    if (b.lens) b.lens.visible = a.lightOn && a.hp > 0;
    const slump = finishing && !a.hp ? 1 - viewer.finisher / finisherCutAt : 0;
    b.root.position.set(a.x, a.y - slump * slump * 1.1, a.z);
    b.root.rotation.order = "YXZ";
    b.root.rotation.x = finishing || a.heldBy >= 0 ? 0.1 + slump * 0.6 : 0;
    b.root.rotation.y = -a.yaw;
    // 当たり判定と同じ高さまで下げる（目線 1.6 → 1.07）
    const drop = Math.max(0, Math.min(0.53, 1.6 - a.eye));
    b.upper.position.y = -drop;
    heldItems[i].bomb.visible = a.bombEquipped;
    heldItems[i].kit.visible = a.kitEquipped;
    b.flash.visible = !holdingItem(a) && !!a.flash && a.gun !== SMG;
    b.flash.position.z = -0.48 + (muzzleZ[a.gun] ?? 0) * 1.15;
    if (a.chargeTicks) ensureGrenade(HOLE_CHARGE);
    const charge = chargeModels?.[a.id];
    if (charge) {
      charge.model.visible = a.chargeTicks > 0 && a.hp > 0;
      charge.model.rotation.x = a.pitch;
      charge.pulse(a.chargeTicks);
    }
    if (a.gun >= 0) ensureWeapon(a.gun);
    b.guns.forEach((model, g) => (model.visible = !holdingItem(a) && !charge?.model.visible && a.gun === g));
    b.dress(a.team === viewer.team ? friendly : hostile);
    legPose(drop, a.step, Math.hypot(a.vx, a.vz)).forEach((pose, side) => {
      const [thigh, shin, shoe] = (side ? b.right : b.left).children;
      placeBone(thigh, pose.hip, pose.knee);
      placeBone(shin, pose.knee, pose.foot);
      shoe.position.set(0, Math.max(0.07, pose.foot[0]), pose.foot[1] - 0.02);
    });
  }
  if (!title && viewer.gun >= 0) ensureWeapon(viewer.gun);
  for (let i = 0; i < weapons.length; i++) {
    const v = weapons[i];
    if (!v) continue;
    v.root.visible =
      !title && viewer.hp > 0 && !viewer.knifeEquipped && !viewer.nadeEquipped &&
      !viewer.bombEquipped && !viewer.kitEquipped && viewer.gun === i && !s.zoom;
    if (!v.root.visible) continue;
    const reloadTotal = reloadTimeOf(viewer.gun),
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
  c4Hand.visible = !title && viewer.hp > 0 && viewer.bombEquipped;
  kitHand.visible = !title && viewer.hp > 0 && viewer.kitEquipped;
  knife.visible = !title && viewer.hp > 0 && viewer.knifeEquipped && !viewer.finisher;
  if (knife.visible) {
    const swing = viewer.knifeSwing
      ? 1 - viewer.knifeSwing / knifeStats.swingTicks
      : 0;
    knife.position.set(0.25 - swing * 0.28, -0.19, -0.43);
    knife.rotation.set(0.08, -0.12 + swing * 0.2, 0.08 + Math.sin(swing * Math.PI) * 1.15);
  }
  renderer.render(world, cam);
  if (!title && s.oneTap && s.intro <= 105 && s.intro > 45) {
    // Draw only the rival's actual pose through the cover for one second.
    const rival = bots[5 - p.id].root;
    rival.traverse(o => o.layers.enable(2));
    cam.layers.set(2);
    renderer.autoClear = false;
    world.overrideMaterial = revealMaterial;
    renderer.render(world, cam);
    world.overrideMaterial = null;
    renderer.autoClear = true;
    cam.layers.set(0);
    rival.traverse(o => o.layers.disable(2));
  }
}

// Compile only the selected variants. Submit them once to upload buffers and textures
// with the same lights, fog and output color space as the actual match.
const warmed = new Set<string>();
renderer.domElement.addEventListener("webglcontextrestored", () => warmed.clear());
export async function warmView(equipment: Equipment, active: () => boolean) {
  const key = JSON.stringify(equipment);
  if (warmed.has(key)) return;
  const batch = new T.Group();
  const seen = new Set<string>();
  function include(geometry: T.BufferGeometry, material: T.Material) {
    const id = geometry.uuid + "/" + material.uuid;
    if (seen.has(id)) return;
    seen.add(id);
    const mesh = new T.Mesh(geometry, material);
    mesh.frustumCulled = false;
    batch.add(mesh);
  }
  function add(root: T.Object3D) {
    root.traverse(part => {
      if (part instanceof T.Mesh) include(part.geometry, part.material);
    });
  }
  for (const gun of equipment.guns) {
    ensureWeapon(gun);
    add(weapons[gun].root);
  }
  for (const type of equipment.grenades) {
    ensureGrenade(type);
    add(heldNades[type]);
    if (type === SMOKE) add(smokePool[0]);
    if (type === MOLOTOV) add(firePool[0]);
    if (type === HOLE_CHARGE) {
      add(chargeWarnings![0].root);
      include(tracerGeometry, chargeMaterial);
    }
  }
  for (const team of [friendly, hostile])
    for (const part of [team.torso, team.thigh, team.shin, team.shoe]) include(part, team.material);
  for (const material of impactMaterials) include(impactPlane, material);
  for (const material of tracerMaterials) include(tracerGeometry, material);
  for (const item of [knife, grabArm, cutArm, slash, blastPool[0]]) add(item);
  if (equipment.bomb) for (const item of [bomb, c4Hand, kitHand, wave]) add(item);
  await renderer.compileAsync(batch, cam, world);
  if (!active()) return;
  batch.position.z = -2;
  cam.add(batch);
  try {
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.render(world, cam);
  } finally {
    cam.remove(batch);
    renderer.setScissorTest(false);
  }
  warmed.add(key);
}
