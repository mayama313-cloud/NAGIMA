// ミッドナイトのとある中学校（64×64m）。各階を1枚の地図の上下に並べ、階段で瞬時に移動する。
//   上から 屋上 / 3階 / 2階 / 1階。上が北、下が廊下側。
const N = 64;
const g = Array.from({ length: N }, () => Array<string>(N).fill("#"));
const fill = (ch: string, c1: number, c2: number, r1: number, r2: number) => {
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) g[r][c] = ch;
};
const at = (c: number, r: number) => ({ x: c - 31.5, z: r - 31.5 });
const floors = { roof: 1, f3: 17, f2: 33, f1: 49 };

// 扉 [中心x, 中心z, 幅, 奥行]
export const schoolDoors: [number, number, number, number][] = [];
function door(c1: number, c2: number, r1: number, r2: number) {
  fill(".", c1, c2, r1, r2);
  schoolDoors.push([(c1 + c2) / 2 - 31.5, (r1 + r2) / 2 - 31.5, c2 - c1 + 1, r2 - r1 + 1]);
}
// 教室：廊下側に扉を2つ。机は通路を空けて並べる
function room(b: number, c1: number, c2: number, desks = true) {
  fill(".", c1, c2, b, b + 7);
  door(c1 + 1, c1 + 2, b + 8, b + 8);
  if (c2 - c1 > 6) door(c2 - 2, c2 - 1, b + 8, b + 8);
  if (desks)
    for (let r = b + 2; r <= b + 6; r += 2)
      for (let c = c1 + 2; c <= c2 - 2; c += 3) g[r][c] = "o";
}

fill(".", 1, 62, floors.roof, floors.roof + 11); // 屋上
fill("H", 20, 23, 4, 7); fill("H", 38, 41, 4, 7); fill("o", 28, 29, 8, 8); fill("M", 33, 34, 3, 4);
for (const b of [floors.f3, floors.f2, floors.f1]) fill(".", 1, 62, b + 9, b + 12); // 廊下

room(floors.f3, 18, 27); // 2年C組
room(floors.f3, 30, 40); // 3年B組
room(floors.f2, 16, 23); // 1年A組
room(floors.f2, 26, 35); // 理科室
room(floors.f2, 37, 42, false); // 理科の実験部屋
door(36, 36, floors.f2 + 3, floors.f2 + 4);
fill("M", 42, 42, floors.f2 + 2, floors.f2 + 3);
room(floors.f1, 48, 62, false); // 音楽室
fill("H", 58, 60, floors.f1 + 2, floors.f1 + 3); // ピアノ
for (const c of [51, 54]) fill("o", c, c, floors.f1 + 4, floors.f1 + 5);
fill(".", 1, 9, floors.f1, floors.f1 + 8); // 下駄箱
for (const c of [3, 6]) fill("M", c, c, floors.f1 + 2, floors.f1 + 6);

// 階段：[左の列, 下の階, 上の階]。奥の2マスに入ると、相手の階段の手前に出る
export const schoolStairs: { x0: number; x1: number; z0: number; z1: number; tx: number; tz: number }[] = [];
for (const [c, low, high] of [
  [12, floors.f1, floors.f2], [44, floors.f1, floors.f2],
  [2, floors.f2, floors.f3], [56, floors.f2, floors.f3],
  [12, floors.f3, floors.roof], [44, floors.f3, floors.roof],
])
  for (const [from, to] of [[low, high], [high, low]]) {
    // 屋上は壁がないので、階段室を手前側の列に置く
    const top = from === floors.roof ? 8 : from + 4,
      exit = to === floors.roof ? 11 : to + 7;
    if (from !== floors.roof) fill(".", c, c + 2, from + 4, from + 8);
    schoolStairs.push({
      x0: c - 32, x1: c - 29, z0: top - 32, z1: top - 30,
      tx: c + 1 - 31.5, tz: exit - 31.5,
    });
  }

export const schoolLayout = g.map((row) => row.join(""));
export const schoolInfo = {
  sites: [
    { ...at(55.5, 53), half: 3.5 }, // A：音楽室
    { ...at(39.5, 36.5), half: 2.8 }, // B：理科の実験部屋
    { ...at(30, 6), half: 4 }, // C：屋上
  ],
  tSpawn: at(5, 59),
  ctSpawn: at(30, 43), // 作戦計算の基準（2階の廊下）
  tSpawns: [at(2, 57), at(5, 57), at(8, 57), at(4, 60), at(7, 60)],
  // 屋上、音楽室、1年A組、2年C組、3年B組
  ctSpawns: [at(25, 9), at(52, 54), at(19, 38), at(22, 22), at(35, 22)],
  patrol: [
    [23.5, 21.5], [8, 5], [-1.5, -25.5], [-9, 3], [-9.5, -3.5], [3.5, -3.5], [-10, 28], [15, 28], [-6, 12], [12, -4],
  ],
  zones: [
    ["屋上", 0, 63, 0, 14], ["2年C組", 18, 27, 17, 24], ["3年B組", 30, 40, 17, 24], ["3階廊下", 0, 63, 15, 30],
    ["1年A組", 16, 23, 33, 40], ["理科室", 26, 35, 33, 40], ["実験部屋", 36, 42, 33, 40], ["2階廊下", 0, 63, 31, 46],
    ["音楽室", 48, 62, 49, 56], ["下駄箱", 0, 9, 47, 63], ["1階廊下", 0, 63, 47, 63],
  ] as [string, number, number, number, number][],
};
