import { actors, adr, names, p, state } from "./game.ts";

type Player = (typeof actors)[number];
const kd = (a: Player) => a.kills / Math.max(1, a.deaths);
export const formatKd = (a: Player) => kd(a).toFixed(2);

export function sortByKills(list: Player[]) {
  return [...list].sort((a, b) =>
    b.kills - a.kills || adr(b) - adr(a) || kd(b) - kd(a) || a.id - b.id);
}

export function resultTable(team: number) {
  const table = document.createElement("table");
  const ally = team === p.team;
  table.className = ally ? "allies" : "opponents";
  const caption = table.createCaption();
  const label = document.createElement("span");
  label.textContent = ally ? "味方" : "相手";
  const side = document.createElement("small");
  side.textContent = team === 1 ? "T" : "CT";
  caption.append(label, side);
  const header = table.createTHead().insertRow();
  for (const title of ["選手", "K", "K/D", "ADR"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = title;
    header.append(th);
  }
  const body = table.createTBody();
  const players = actors.slice(0, state.count).filter(a => a.team === team);
  for (const a of sortByKills(players)) {
    const row = body.insertRow();
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = a === p ? "YOU" : names[a.id];
    if (a === p) row.className = "self";
    row.append(name);
    for (const value of [String(a.kills), formatKd(a), adr(a).toFixed(1)])
      row.insertCell().textContent = value;
  }
  return table;
}
