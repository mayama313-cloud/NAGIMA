// 悪質な病院の見た目。当たり判定は hospital.ts の layout と同じ箱を使う。
type Box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => unknown;
type Wall = { x: number; z: number; w: number; d: number; h: number; kind?: string };

export function paintHospitalWall(box: Box, { x, z, w, d, h, kind }: Wall) {
  const along = w >= d; // 長い向き
  if (kind === "o" || kind === "s") { // ベッド・手術台
    box(x, 0.3, z, w * 0.75, 0.6, d * 0.75, 0x59656a); // 脚まわり
    box(x, 0.75, z, w, 0.2, d, 0x9aa7ab);
    box(x, 0.975, z, w - 0.08, 0.25, d - 0.08, kind === "o" ? 0xd9d8c8 : 0x4f8f86); // 布団・緑の布
    box(x + (along ? -w * 0.36 : 0), 1.13, z + (along ? 0 : -d * 0.36), along ? 0.35 : w * 0.6, 0.1, along ? d * 0.6 : 0.35, 0xf1efe4);
    box(x + w * 0.1, 1.104, z + d * 0.08, w * 0.25, 0.01, d * 0.2, 0x6e1414); // 血の染み
  } else if (kind === "M") { // 薬品棚
    box(x, h / 2, z, w, h, d, 0xb9c2bd);
    for (const y of [0.55, 1.15, 1.75]) box(x, y, z, w + 0.02, 0.05, d + 0.02, 0x4b5558);
    box(x, 1.45, z, along ? 0.4 : w + 0.03, 0.12, along ? d + 0.03 : 0.4, 0xa3191f); // 赤十字
    box(x, 1.45, z, along ? 0.12 : w + 0.04, 0.4, along ? d + 0.04 : 0.12, 0xa3191f);
  } else if (kind === "k") { // MRI
    box(x, h / 2, z, w, h, d, 0xe2e4df);
    box(x, 1.5, z, w * 0.5, 1.7, d + 0.04, 0x12181c);
    box(x, 2.55, z, w * 0.7, 0.08, d + 0.06, 0x2fd6c4);
    box(x, 0.75, z + d / 2 + 0.5, w * 0.3, 0.12, 1, 0x8d999e);
  } else if (kind === "p") {
    box(x, h / 2, z, w, h, d, 0x8fa39a);
  } else { // 壁：下半分は汚れた緑、上は黄ばんだ白
    box(x, 0.65, z, w, 1.3, d, 0x6f8c80);
    box(x, 1.34, z, w + 0.02, 0.08, d + 0.02, 0x3f5a50);
    box(x, (h + 1.38) / 2, z, w, h - 1.38, d, 0xc9c6ae);
  }
}

export function paintHospitalScenery(box: Box, sign: (label: string, x: number, y: number, z: number) => void) {
  // 床の血痕と引きずった跡 [x, z, 幅, 奥行]
  for (const [x, z, w, d] of [[-24, -12, 1.6, 1.1], [-27, -4, 0.6, 2.8], [-5, -6, 1.2, 0.8], [23, -14, 0.9, 1.5],
    [-27, 7, 0.5, 3.5], [0, 9, 0.7, 2.2], [-14, 4, 1.4, 1], [25, 9, 1.8, 0.7], [-2, -22, 2.4, 0.5]]) {
    box(x, 0.006, z, w, 0.01, d, 0x571010);
    box(x + w * 0.7, 0.007, z + d * 0.4, w * 0.3, 0.01, d * 0.3, 0x6e1414);
  }
  // 手術室の無影灯
  box(-21.5, 3.9, -13.5, 0.15, 0.6, 0.15, 0x59656a);
  box(-21.5, 3.5, -13.5, 1.8, 0.22, 1.8, 0x9aa7ab);
  box(-21.5, 3.37, -13.5, 1.4, 0.06, 1.4, 0xfff6c8);
  // 天井の照明
  for (let x = -28; x <= 28; x += 7)
    for (let z = -28; z <= 28; z += 7) box(x, 4.18, z, 1.8, 0.04, 0.5, 0xeaf6e4);
  for (const [label, x, z] of [
    ["手術室", -21.5, -9], ["集中治療室", 0.5, -4], ["MRI室", 22.5, -10], ["待合室", 0, 20],
    ["診察室1", -23, 23], ["処置室", -13, 23], ["薬剤室", 14, 23], ["診察室2", 23, 23],
  ] as [string, number, number][]) sign(label, x, 3.2, z);
}
