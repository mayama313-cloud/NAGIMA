import { egyptCrypt, inTunnel, midStairs, tunnelRooms } from "./mapData.ts";
// 古代エジプトの見た目。当たり判定の箱の中に描き、はみ出す飾りは表面と頭上だけにする
type Box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, rz?: number) => void;
type Wall = { x: number; z: number; w: number; d: number; h: number; kind?: string };

const sand = 0xd8b878, dark = 0xb08d57, light = 0xe9d3a0, gold = 0xe8b53a,
  blue = 0x1f5f8b, teal = 0x2a9d8f, ochre = 0x977131, black = 0x23262b, clay = 0xa47b52;

// 壁の4面に、ヒエログリフ風の小さな模様を並べる
function glyphs(box: Box, b: Wall, y: number) {
  const colors = [blue, ochre, teal, black, gold];
  for (const side of [-1, 1])
    for (const along of [0, 1]) {
      const length = along ? b.d : b.w;
      for (let i = 0.5; i < length; i += 1.2) {
        const n = Math.abs(Math.round((b.x + b.z) * 3 + i * 7 + side)),
          off = i - length / 2,
          x = along ? b.x + side * (b.w / 2 + 0.01) : b.x + off,
          z = along ? b.z + off : b.z + side * (b.d / 2 + 0.01),
          tall = 0.18 + (n % 3) * 0.12, wide = 0.14 + (n % 4) * 0.08;
        box(x, y, z, along ? 0.02 : wide, tall, along ? wide : 0.02, colors[n % 5]);
        box(x, y - 0.42, z, along ? 0.02 : 0.34, 0.07, along ? 0.34 : 0.02, colors[(n + 2) % 5]);
      }
    }
}
// 水平の帯（当たり判定より少しだけ外側）
const band = (box: Box, b: Wall, y: number, h: number, color: number, out = 0.04) =>
  box(b.x, y, b.z, b.w + out, h, b.d + out, color);
// 本体。上面が帯と重ならないように少し低くする
const body = (box: Box, b: Wall, color: number) =>
  box(b.x, (b.h - 0.03) / 2, b.z, b.w, b.h - 0.03, b.d, color);

export function paintEgyptWall(box: Box, b: Wall) {
  const { x, z, w, d, h, kind } = b;
  switch (kind) {
    case "o": case "M": case "H": // 石段：1段ごとに積み石の目地
      body(box, b, kind === "o" ? sand : kind === "M" ? light : sand);
      for (let y = 0.55; y < h; y += 0.55) band(box, b, y, 0.045, dark, 0.02);
      band(box, b, h - 0.04, 0.08, light);
      break;
    case "^": // 大ピラミッドの頂上と金のキャップストーン
      body(box, b, light);
      for (let i = 0; i < 4; i++)
        box(x, h + 0.15 + i * 0.3, z, w - 0.3 - i * 0.45, 0.3, d - 0.3 - i * 0.45, gold);
      break;
    case "p": // 列柱：蓮の柱頭
      body(box, b, light);
      for (const [y, c] of [[0.2, dark], [1.3, blue], [1.55, gold], [3.4, ochre], [3.65, teal]])
        band(box, b, y, 0.18, c);
      box(x, h - 0.3, z, w + 0.3, 0.45, d + 0.3, teal);
      box(x, h + 0.05, z, w + 0.5, 0.2, d + 0.5, gold);
      break;
    case "I": // オベリスク
      body(box, b, 0xc98e62);
      glyphs(box, b, 2.4);
      glyphs(box, b, 4.2);
      for (let i = 0; i < 3; i++)
        box(x, h + 0.14 + i * 0.28, z, w - 0.15 - i * 0.3, 0.28, d - 0.15 - i * 0.3, gold);
      break;
    case "s": // 黄金の石棺
      body(box, b, gold);
      for (let at = -d / 2 + 0.35; at < d / 2; at += 0.45)
        box(x, h - 0.01, z + at, w + 0.02, 0.04, 0.16, blue);
      box(x, h + 0.04, z - d / 2 + 0.35, 0.5, 0.14, 0.45, teal); // 顔
      band(box, b, 0.15, 0.2, dark);
      break;
    case "J": // 大壺の列
      body(box, b, clay);
      for (let i = 0.5; i < w; i++)
        for (let k = 0.5; k < d; k++)
          box(x - w / 2 + i, h + 0.02, z - d / 2 + k, 0.55, 0.08, 0.55, black);
      band(box, b, 0.7, 0.12, black);
      band(box, b, 0.45, 0.08, light);
      break;
    case "k": // 座るネコ（南向き）：体・首飾り・顔・耳
      body(box, b, black);
      band(box, b, 1.9, 0.16, gold);
      band(box, b, 2.05, 0.08, blue);
      for (const s of [-1, 1]) {
        box(x + s * 0.2, 2.62, z + d / 2 + 0.01, 0.16, 0.09, 0.02, gold); // 目
        box(x + s * 0.2, 2.62, z + d / 2 + 0.025, 0.04, 0.09, 0.02, black);
        box(x + s * 0.3, h + 0.13, z + 0.1, 0.26, 0.3, 0.18, black, s * -0.25); // 耳
        box(x + s * 0.3, h + 0.11, z + 0.2, 0.12, 0.18, 0.02, gold, s * -0.25);
      }
      box(x, 2.4, z + d / 2 + 0.04, 0.16, 0.1, 0.08, ochre); // 鼻
      box(x, 1.55, z + d / 2 + 0.02, 0.2, 0.3, 0.03, gold); // 胸飾り
      break;
    case "b": case "q": // 前足
      // 本体の上面を帯の下端に合わせ、膝の上に重なる面を作らない。
      box(x, (h - 0.1) / 2, z, w, h - 0.1, d, kind === "b" ? black : sand);
      for (let i = 1; i < 4; i++)
        box(x - w / 2 + (w * i) / 4, 0.22, z + d / 2 + 0.01, 0.04, 0.4, 0.02, kind === "b" ? gold : dark);
      band(box, b, h - 0.05, 0.1, kind === "b" ? gold : light);
      break;
    case "S": // スフィンクスの胴
      body(box, b, sand);
      for (const y of [0.45, 1.0, 1.6]) band(box, b, y, 0.06, dark, 0.02);
      box(x, h - 0.03, z, 0.3, 0.06, d, dark); // 背筋
      break;
    case "K": // スフィンクスの頭：ネメス頭巾と顔（南向き）
      body(box, b, gold);
      for (let y = 2.4; y < h; y += 0.45) band(box, b, y, 0.18, blue);
      box(x, 2.95, z + d / 2 + 0.06, 1.7, 2.1, 0.08, sand); // 顔
      for (const s of [-1, 1]) {
        box(x + s * 0.4, 3.35, z + d / 2 + 0.11, 0.42, 0.14, 0.02, black);
        box(x + s * 0.4, 3.56, z + d / 2 + 0.11, 0.5, 0.07, 0.02, blue);
      }
      box(x, 3.0, z + d / 2 + 0.16, 0.26, 0.5, 0.14, dark); // 鼻
      box(x, 2.45, z + d / 2 + 0.11, 0.7, 0.12, 0.02, ochre); // 口
      box(x, 1.75, z + d / 2 + 0.08, 0.36, 0.55, 0.1, blue); // あごひげ
      box(x, h + 0.15, z + d / 2 - 0.2, 0.25, 0.4, 0.25, gold); // 蛇の飾り
      break;
    case "Q": // 砂の封印：撃つと崩れる
      body(box, b, 0xe0b35c);
      band(box, b, 0.5, 0.12, teal);
      band(box, b, 1.15, 0.12, ochre);
      break;
    default: // 神殿の壁と外周
      body(box, b, sand);
      band(box, b, 0.3, 0.6, dark, 0.06);
      band(box, b, h - 0.55, 0.2, blue);
      band(box, b, h - 0.3, 0.16, gold, 0.08);
      band(box, b, h - 0.08, 0.2, light, 0.16);
      glyphs(box, b, 2.6);
  }
}

// マップの外の景色と、通れる床の飾り
export function paintEgyptScenery(box: Box, size: number) {
  const pyramid = (x: number, z: number, base: number) => {
    const step = base / 14;
    for (let i = 0; i < 13; i++)
      box(x, i * step * 0.62 + step * 0.31, z, base - i * step, step * 0.62, base - i * step,
        i === 12 ? gold : i % 2 ? sand : light);
  };
  const edge = size / 2;
  pyramid(-24, -edge - 34, 34);
  pyramid(14, -edge - 48, 46);
  pyramid(edge + 36, -6, 30);
  pyramid(-edge - 40, 14, 26);
  // ナイル川と岸のヤシ
  box(0, 0.02, edge + 24, 150, 0.04, 16, 0x2b86b8);
  for (let i = 0; i < 46; i++) {
    const t = ((i * 29) % 90) - 45,
      far = edge + 3 + (i % 3) * 2.2,
      [x, z] = i % 4 === 0 ? [t, far] : i % 4 === 1 ? [t, -far] : i % 4 === 2 ? [far, t] : [-far, t],
      h = 7 + (i % 5);
    box(x, h / 2, z, 0.45, h, 0.45, 0x8a6238, (i % 2 ? 1 : -1) * 0.04);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
      box(x + dx * 1.2, h - 0.15, z + dz * 1.2, dx ? 2.4 : 0.7, 0.14, dz ? 2.4 : 0.7, 0x3f7d3a);
    box(x, h + 0.1, z, 0.9, 0.4, 0.9, 0x6b9a3c);
  }
  // 参道の敷石と、中央北の蓮の池（歩ける）
  for (let z = -18; z <= 18; z += 2.4)
    for (const x of [-23.5, 23.5, 0])
      if ((x || z > 9 || z < -9) && !(x === 23.5 && z > -14.5 && z < -3.5)) box(x, 0.008, z, 2.6, 0.012, 2, dark);
  box(0, 0.01, -14, 7, 0.014, 6, teal);
  box(0, 0.016, -14, 6.2, 0.014, 5.2, 0x2f9fc4);
  for (const [x, z] of [[-2, -15], [1.5, -13], [0, -16], [2.2, -15.5], [-1.4, -12.4]]) {
    box(x, 0.03, z, 0.55, 0.012, 0.55, 0x4f8f4a);
    box(x, 0.05, z, 0.18, 0.04, 0.18, 0xd5c8e3);
  }
}
// 部屋の共有辺を除いて外周だけを石積みにする。墓室との接続部も同じ判定。
export function paintTunnel(box: Box) {
  const floor = -egyptCrypt.depth;
  for (const room of tunnelRooms) {
    const [a, b, c, d] = room;
    if (room !== midStairs) {
      box((a + b) / 2, floor - 0.12, (c + d) / 2, b - a, 0.24, d - c, 0x82664b);
      for (let x = a; x < b; x++)
        for (let z = c; z < d; z++) {
          const length = Math.min(1, d - z);
          box(
            x + 0.5,
            floor - 0.03,
            z + length / 2,
            0.988,
            0.06 + 0.006,
            length - 0.012,
            [0xb39468, 0xbfa176, 0xc7a574][Math.abs(7 * x + 11 * Math.floor(z)) % 3],
          );
        }
    }
    for (const alongX of [true, false])
      for (const side of [-1, 1]) {
        const edge = alongX ? (side < 0 ? c : d) : side < 0 ? a : b;
        for (let u = alongX ? a : c; u < (alongX ? b : d); u += 0.5) {
          const v = edge + side * 0.05;
          if (alongX ? inTunnel(u + 0.25, v) : inTunnel(v, u + 0.25)) continue;
          const stripe = (y: number, h: number, color: number, offset = 0, width = 0.5) => {
            const t = v - side * offset;
            box(
              alongX ? u + 0.25 : t,
              y,
              alongX ? t : u + 0.25,
              alongX ? width : 0.1,
              h,
              alongX ? 0.1 : width,
              color,
            );
          };
          stripe((floor - 0.25) / 2, -floor - 0.25, dark);
          stripe(-0.51, 0.24, blue, 0.012);
          stripe(-0.68, 0.055, gold, 0.015);
          stripe(-0.51, 0.15, u % 2 === 0 ? gold : teal, 0.02, 0.15);
          stripe(-2.24, 0.32, 0x785738, 0.025);
          stripe(-2.05, 0.055, gold, 0.028);
          for (let j = 0; j < 3; j++)
            stripe(-0.94 - j * 0.44, 0.431, (u * 2 + j) % 3 ? sand : 0xceac72, 0.006, 0.494);
        }
      }
  }
  const [a, b, c, d] = midStairs;
  for (let i = 0; i < 28; i++) {
    const h = (-floor * (i + 0.5)) / 28;
    box((a + b) / 2, floor + h / 2, c + ((i + 0.5) * (d - c)) / 28, b - a, h, (d - c) / 28, i % 2 ? sand : dark);
  }
  for (const x of [a, b]) {
    box(x, 0.01, (c + d) / 2, 0.16, 0.02, d - c, blue);
    box(x, 0.024, (c + d) / 2, 0.065, 0.01, d - c, gold);
  }
}
