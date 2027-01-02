export function roomAverage(value) {
  const level = Number(value);
  return Number.isInteger(level) && level >= 1 && level <= 10 ? level : 3;
}

export function rollRoomBots(average, stats, random = Math.random) {
  const target = roomAverage(average);
  // Enumerate ordered teams so no seat is more likely to get a high level.
  const teams = [];
  for (let a = 1; a <= 10; a++)
    for (let b = 1; b <= 10; b++)
      for (let c = 1; c <= 10; c++) {
        const d = 4 * target - a - b - c;
        if (d < 1 || d > 10) continue;
        if (target > 1 && target < 10 && a === b && b === c && c === d) continue;
        teams.push([a, b, c, d]);
      }

  // The engine indexes profiles by actor ID minus one. IDs 0 and 5 are humans.
  const rolls = [];
  for (const captain of [0, 5]) {
    const team = teams[Math.floor(random() * teams.length)];
    team.forEach((level, i) => {
      rolls[captain + i] = Object.fromEntries(stats.map(key => [key, level]));
    });
  }
  return rolls;
}
