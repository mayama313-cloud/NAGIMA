// しゃがみ姿勢。見た目(view.ts)と当たり判定(game.ts)の両方がここを使う
// 立ち姿勢のローカル座標。描画と射撃判定で同じ直方体を使う。
export type BodyBox = readonly [x: number, y: number, z: number, width: number, height: number, depth: number];
export const upperBody = {
  face: [0, 1.56, 0, 0.22, 0.24, 0.22],
  visor: [0, 1.6, -0.115, 0.19, 0.068, 0.03],
  helmet: [0, 1.66, 0, 0.245, 0.076, 0.245],
  torso: [0, 1.14, 0, 0.38, 0.6, 0.26],
  vest: [0, 1.22, 0, 0.42, 0.36, 0.3],
  leftArm: [-0.22, 1.2, -0.18, 0.08, 0.12, 0.54],
  rightArm: [0.22, 1.2, -0.18, 0.08, 0.12, 0.54],
} as const satisfies Record<string, BodyBox>;

export const legLength = 0.42; // 太もも・すねの長さ
export type Point = [y: number, z: number]; // z は後ろがプラス
export type Leg = { hip: Point; knee: Point; foot: Point };
const L = legLength,
  mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
// from から to の向きに length だけ進んだ点
function toward(from: Point, to: Point, length: number): Point {
  const y = to[0] - from[0], z = to[1] - from[1], d = Math.hypot(y, z) || 1;
  return [from[0] + (y / d) * length, from[1] + (z / d) * length];
}
// 足の位置から、膝が前に曲がるように脚を組む
function bend(hip: Point, target: Point): Leg {
  const y = target[0] - hip[0], z = target[1] - hip[1], d = Math.hypot(y, z) || 1e-6,
    reach = Math.min(d, 2 * L), uy = y / d, uz = z / d,
    out = Math.sqrt(Math.max(0, L * L - (reach / 2) ** 2));
  return {
    hip,
    knee: [hip[0] + (uy * reach) / 2 - uz * out, hip[1] + (uz * reach) / 2 + uy * out],
    foot: [hip[0] + uy * reach, hip[1] + uz * reach],
  };
}
// drop: 目線が下がった量(0〜0.53)。止まってしゃがむと右膝を地面につける。戻り値は [左脚, 右脚]
export function legPose(drop: number, step: number, speed: number): [Leg, Leg] {
  const t = Math.max(0, Math.min(1, drop / 0.53)),
    hip: Point = [0.84 - Math.max(0, Math.min(0.53, drop)), 0],
    still = 1 - Math.min(1, speed / 0.8),
    phase = Math.sin(step * 2.922),
    swing = phase * Math.min(0.52, 0.14 * speed);
  const leg = (side: number) => {
    const angle = swing * -side,
      stand: Point = [Math.max(0, hip[0] - 2 * L * Math.cos(angle)), -2 * L * Math.sin(angle)],
      walk: Point = [0.07, side * (0.1 + phase * 0.22)],
      kneel: Point = [0.07, -0.42];
    return bend(hip, mix(stand, side < 0 ? mix(walk, kneel, still) : walk, t));
  };
  const left = leg(-1),
    right = leg(1);
  // 膝が床にめり込む時は、床の上に置き直す
  for (const l of [left, right])
    if (l.knee[0] < 0.08) {
      l.knee = [0.08, -Math.sqrt(Math.max(0, L * L - (hip[0] - 0.08) ** 2))];
      l.foot = toward(l.knee, l.foot, L);
    }
  const k = t * still;
  if (k > 0) {
    // 右脚：膝を地面につき、すねを後ろへ寝かせる
    right.knee = toward(hip, mix(right.knee, [0.08, -0.35], k), L);
    right.foot = toward(right.knee, mix(right.foot, [0.07, 0.07], k), L);
  }
  return [left, right];
}
