import { nadeNames } from "./grenade.ts";

// ランクマッチのロード設定。下の2か所を編集してください。
// ① 全ロードで購入できる装備。例 ["Pistol", "アーマー"]
const commonItems: Item[] = ["Pistol"];

// ② 「ロード名」とそのロード専用の購入品。行頭の // を外して編集・追加します。
// 空のままなら従来どおり全装備を購入できます。ロード名は中断データにも使います。
const loadSettings: Record<string, Item[]> = {
  // "ロード名A": ["AK", "Deagle", "ブルートアーマー", "フラッシュ"],
  // "ロード名B": ["AWP", "Bowctre", "クラックアーマー", "スモーク"],
  "スタンダード": ["Deagle", "Bowctre", "AK", "M4A1", "アーマー", "ブルートアーマー", "フラッシュ", "フラグ"],
  "スナイパー": ["AWP", "Boriiik", "Quarten", "Deagle", "アーマー", "ブルートアーマー", "クラックアーマー", "フラグ", "スモーク", "ホールチャージ"],
  "ハードコア": ["Deagle", "AK", "Quarten", "フラッシュ", "モロトフ"],
  "フットワーク": ["Deagle", "BirdStone", "Bowctre", "M4A1", "アーマー", "フラッシュ", "スモーク", "フラグ"],
  "エンジニア": ["Deagle", "BirdStone", "Quarten", "アーマー", "フラッシュ", "スモーク", "フラグ", "モロトフ", "リモコン爆弾", "ホールチャージ", "タレット"],
  "テイク" : ["Deagle", "M4A1", "AK", "アーマー", "ブルートアーマー", "クラックアーマー", "フラグ", "タレット"],
  "ビッグフット": ["AK", "Quarten", "AWP", "アーマー", "ブルートアーマー", "クラックアーマー", "モロトフ"],
};

// 指定できる名前（ゲーム内の武器番号順）
export const gunNames = ["AK", "AWP", "Pistol", "Deagle", "BirdStone", "M4A1", "Quarten", "Bowctre", "Boriiik"] as const;
const armorNames = ["アーマー", "ブルートアーマー", "クラックアーマー"] as const;
// 投げものは「フラッシュ」「フラグ」「スモーク」「モロトフ」「リモコン爆弾」「ホールチャージ」
type Item = typeof gunNames[number] | typeof armorNames[number] | typeof nadeNames[number];

// 初期支給のピストルと、落ちている装備の拾得には購入制限を適用しません。
export function buildLoads(settings: Record<string, Item[]>, common: Item[]) {
  return Object.entries(settings).filter(([name]) => name.trim()).map(([name, items]) => {
    const allowed = new Set([...common, ...items]);
    const indices = (names: readonly Item[]) =>
      names.flatMap((item, index) => allowed.has(item) ? [index] : []);
    return {
      name,
      weapons: indices(gunNames),
      armor: indices(armorNames).map(i => [50, 100, 125][i]),
      nades: indices(nadeNames),
    };
  });
}

export const loads = buildLoads(loadSettings, commonItems);
export type Load = typeof loads[number];

export function findLoad(name: string | null) {
  return loads.find(load => load.name === name);
}

// チーム内の重複を許可し、各ボットが独立して選ぶ。
export function chooseBotLoad() {
  return loads[Math.floor(Math.random() * loads.length)];
}