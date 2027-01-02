export const rubyRP = 600;
export const rankedMaps = ["ascent", "sapporo", "okinawa", "egypt", "school"] as const;
export type RankedMap = typeof rankedMaps[number];
export const banChoices = [...rankedMaps, "auto"] as const;
export type BanChoice = typeof banChoices[number];
export type BanResult = { mine: BanChoice; theirs: BanChoice; map: RankedMap };

export function drawMap(bans: readonly BanChoice[], random = Math.random): RankedMap {
  const pool = rankedMaps.filter(id => !bans.includes(id));
  return pool[Math.floor(random() * pool.length)];
}
