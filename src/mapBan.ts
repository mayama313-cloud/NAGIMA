export const rubyRP = 600;
export const rankedMaps = ["ascent", "sapporo", "okinawa", "egypt"] as const;
export type RankedMap = typeof rankedMaps[number];
export type BanResult = { mine: RankedMap; theirs: RankedMap; map: RankedMap };

export function drawMap(bans: readonly RankedMap[], random = Math.random): RankedMap {
  const pool = rankedMaps.filter(id => !bans.includes(id));
  return pool[Math.floor(random() * pool.length)];
}
