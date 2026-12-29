// ミッドナイトの中学校の音。すべてその場で合成する
type Surface = "wood" | "lino" | "stair" | "concrete" | "entrance";

export function schoolSounds(ctx: AudioContext) {
  const rate = ctx.sampleRate;
  const make = (seconds: number, wave: (t: number, noise: number, low: number) => number, smooth = 0.2) => {
    const buffer = ctx.createBuffer(1, Math.ceil(seconds * rate), rate), v = buffer.getChannelData(0);
    let low = 0;
    for (let i = 0; i < v.length; i++) {
      const noise = Math.random() * 2 - 1;
      low += (noise - low) * smooth;
      v[i] = Math.max(-1, Math.min(1, wave(i / rate, noise, low))) * Math.min(1, (v.length - i) / (rate * 0.01));
    }
    return buffer;
  };
  const sin = (hz: number, t: number) => Math.sin(6.283 * hz * t);
  // at 秒から減衰する打撃
  const hit = (t: number, at: number, decay: number) => (t < at ? 0 : Math.exp(-(t - at) * decay));
  // 引き戸「ガラガラ…」：戸車がレールの継ぎ目を叩く音と、ガラスのびりつき
  const slide = (closing: boolean) => make(0.82, (t, noise, low) => {
    const rolling = t < 0.55 ? Math.min(1, t * 25) : hit(t, 0.55, 14),
      beat = Math.pow(Math.max(0, sin(21 + t * 6, t)), 3),
      glass = (sin(2150, t) + sin(3370, t)) * 0.09 * Math.pow(Math.max(0, sin(34, t)), 6),
      stop = hit(t, 0.55, closing ? 22 : 34) * (closing ? 1 : 0.55);
    return rolling * (low * (0.55 + 1.5 * beat) + noise * beat * 0.16 + sin(96, t) * beat * 0.3 + glass) +
      stop * (sin(83, t) * 0.8 + noise * 0.35 * hit(t, 0.55, 90) + sin(1900, t) * 0.08) + noise * 0.3 * hit(t, 0, 140);
  });
  // 開き戸「ガチャ、ギィー」
  const swing = (closing: boolean) => make(0.95, (t, noise, low) => {
    const latch = closing ? 0.56 : 0,
      phase = t * (230 + 90 * t) + 2.5 * sin(7, t),
      creak = t < 0.55 ? ((phase % 1) - 0.5) * Math.pow(Math.max(0, sin(29, t)), 2) * sin(3.3, t + 0.05) * 0.5 : 0;
    return creak + noise * 0.5 * (hit(t, latch, 110) + hit(t, latch + 0.07, 140)) + sin(1250, t) * 0.12 * hit(t, latch, 60) +
      (closing ? (sin(62, t) + low * 1.4) * hit(t, 0.53, 12) * 0.85 : low * 0.5 * hit(t, 0, 16));
  });
  // 学校のチャイム「キーンコーンカーンコーン」
  const notes = [659.25, 523.25, 587.33, 392, 392, 587.33, 659.25, 523.25];
  const chime = make(6.4, (t) => notes.reduce((sum, hz, i) => {
    const start = i * 0.62 + (i > 3 ? 0.55 : 0), u = t - start;
    return u < 0 ? sum : sum + Math.exp(-u * 2.4) * Math.min(1, u * 300) *
      (sin(hz, u) * 0.22 + sin(hz * 2.01, u) * 0.07 + sin(hz * 3.02, u) * 0.03);
  }, 0));
  const steps: Record<Surface, AudioBuffer[]> = {
    // 木の床：コツ。たまにきしむ
    wood: [0, 1].map((v) => make(0.24, (t, noise, low) =>
      (low * 0.9 + sin(170, t) * 0.5 + noise * 0.3 * hit(t, 0, 200)) * hit(t, 0, 34) +
      (v ? ((t * (420 + 500 * t)) % 1 - 0.5) * 0.14 * (t > 0.04 && t < 0.2 ? sin(3.1, t - 0.04) : 0) : 0))),
    // 廊下の床：上履きのタンという音。たまに「キュッ」
    lino: [0, 0, 0, 1].map((v) => make(0.22, (t, noise, low) =>
      (low * 0.7 + sin(240, t) * 0.25 + noise * 0.4 * hit(t, 0, 260)) * hit(t, 0, 42) +
      (v && t > 0.03 && t < 0.15 ? sin(1500 + t * 3600, t) * 0.16 * sin(4.16, t - 0.03) : 0))),
    // 階段：重い足音と反響
    stair: [make(0.5, (t, noise, low) => [0, 0.085, 0.19].reduce((sum, at, i) =>
      sum + (low + sin(135, t) * 0.45 + noise * 0.12) * hit(t, at, 40) / (1 + i * i * 1.6), 0))],
    concrete: [make(0.2, (t, noise, low) => (noise * 0.45 + low * 0.8 + sin(120, t) * 0.3) * hit(t, 0, 40))],
    // すのこ：カタッ
    entrance: [make(0.26, (t, noise, low) => (low + sin(310, t) * 0.35 + noise * 0.3 * hit(t, 0, 180)) * (hit(t, 0, 45) + 0.6 * hit(t, 0.07, 55)))],
  };
  const click = (hz: number) => make(0.05, (t, noise) => (sin(hz, t) * 0.5 + noise * 0.3) * hit(t, 0, 180));
  // 屋上の夜風（切れ目なく繰り返す）
  const wind = make(4, (t, noise, low) => low * (1.6 + 0.8 * sin(0.25, t) + 0.4 * sin(0.75, t)) * Math.min(1, t * 4, (4 - t) * 4), 0.035);
  return {
    // 扉の音は割れないように少し抑える
    events: Object.fromEntries([slide(false), slide(true), swing(false), swing(true)].map((b, i) => {
      const v = b.getChannelData(0), peak = v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      if (peak > 0.9) for (let n = 0; n < v.length; n++) v[n] *= 0.9 / peak;
      return [30 + i, b];
    })) as Record<number, AudioBuffer>,
    step: (surface: Surface) => steps[surface][Math.floor(Math.random() * steps[surface].length)],
    tick: click(1900), tock: click(1450), chime, wind,
  };
}
