import { chooseBotLoad, findLoad, loads } from "./loads.ts";
import { DRAW, maxBotLevel, botStats, type BotLevels, matchSnapshot, restoreMatch, start, state, p, adr } from "./game.ts";
import { mapId, mapNames } from "./world.ts";
import { drawMap, rankedMaps, rubyRP } from "./mapBan.ts";

export const ranks = [
  { name: "ブロンズ", min: 0 }, { name: "シルバー", min: 100 },
  { name: "ゴールド", min: 200 }, { name: "エメラルド", min: 300 },
  { name: "アクアマリン", min: 450 }, { name: "ルビー", min: rubyRP },
  { name: "カナ", min: 700 },
];
export function rankAt(rp: number) {
  const rank = ranks.filter(r => rp >= r.min).pop()!;
  const next = ranks[ranks.indexOf(rank) + 1];
  return { ...rank, next, progress: next ? (rp - rank.min) / (next.min - rank.min) : 1 };
}

type Rating = { rp: number; protectedLoss: boolean };
export function applyChange(before: Rating, delta: number): Rating {
  const floor = rankAt(before.rp).min;
  const rp = Math.max(0, before.rp + delta);
  if (rp < floor && !before.protectedLoss)
    return { rp: floor, protectedLoss: true };
  return { rp, protectedLoss: delta < 0 && rp === floor && floor > 0 };
}

// 各能力のLv.1〜10の抽選率（%）。基準RPの間は線形補間する。
const botDistributions = [
  { rp: 0,   weights: [37, 36, 20, 5, 1, 1, 0, 0, 0, 0] },
  { rp: 300, weights: [5, 11, 27, 27, 13, 8, 4, 3, 1, 1] },
  { rp: 500, weights: [1, 2, 5, 8, 15, 18, 18, 16, 9, 8] },
  { rp: 600, weights: [0, 1, 1, 2, 4, 12, 14, 20, 23, 23] },
  { rp: 700, weights: [0, 0, 0, 0, 1, 2, 6, 14, 41, 36] },
];

export function rollBots(rp: number, random = Math.random): BotLevels[] {
  let row = 1;
  while (row < botDistributions.length - 1 && rp > botDistributions[row].rp) row++;
  const low = botDistributions[row - 1], high = botDistributions[row];
  const t = Math.max(0, Math.min(1, (rp - low.rp) / (high.rp - low.rp)));
  const weights = low.weights.map((w, i) => w * (1 - t) + high.weights[i] * t);
  // RP700を超えると、他のレベルの確率を徐々にLv.10へ移す。
  if (rp > high.rp) {
    const remaining = 100 / (100 + rp - high.rp);
    for (let i = 0; i < maxBotLevel - 1; i++) {
      weights[maxBotLevel - 1] += weights[i] * (1 - remaining);
      weights[i] *= remaining;
    }
  }
  return Array.from({ length: 9 }, () => {
    const levels = {} as BotLevels;
    for (const key of botStats) {
      let draw = random() * 100;
      const index = weights.findIndex(w => (draw -= w) < 0);
      levels[key] = index < 0 ? maxBotLevel : index + 1;
    }
    return levels;
  });
}

export function strengthGap(bots: BotLevels[]) {
  const mean = (group: BotLevels[]) => group.reduce((sum, bot) =>
    sum + botStats.reduce((n, key) => n + bot[key], 0), 0) / (group.length * botStats.length);
  // Actor seats stay on the same squad through the halftime side swap.
  return mean(bots.slice(4)) - mean(bots.slice(0, 4));
}

function roundBonus(won: boolean, t: number, ct: number) {
  return won ? Math.min(6, Math.max(0, Math.abs(t - ct) - 2)) : 0;
}

export function points(won: boolean, gap: number, kills: number, deaths: number, damage: number,
  t: number, ct: number) {
  const clamp = (n: number) => Math.max(-1, Math.min(1, n));
  // Preserve the old 12-kill baseline over a 20-round match.
  const killsPerRound = kills / Math.max(1, t + ct);
  const kd = deaths ? kills / deaths : (kills ? 2 : 0);
  const performance = 6 * clamp(killsPerRound / 0.6 - 1)
    + 3 * clamp(kd - 1)
    + 1 * clamp((damage - 80) / 80);
  const bonus = Math.round(8 * clamp(gap * 2) + performance);
  return won ? 22 + bonus + roundBonus(won, t, ct) : Math.max(-30, -20 + bonus);
}

type Ticket = { id: string; map: keyof typeof mapNames };
type RecordData = Rating & { active?: Ticket };
export type Result = {
  before: number;
  after: number;
  won: boolean;
  penalty: boolean;
  protectedLoss: boolean;
  canceled?: boolean;
  roundBonus?: number;
};
const key = "nagima.ranked";
const slot = key + ".match";
export function readRank(): RecordData {
  const raw = localStorage.getItem(key);
  if (raw === null) return { rp: 0, protectedLoss: false };
  const data = JSON.parse(raw);
  if (!Number.isSafeInteger(data.rp) || data.rp < 0) throw Error("Invalid rating");
  return data;
}
const drawRP = 5;
// Local and online matches have no ranked ticket. Preserve any suspended game.
export function awardDraw(): Result {
  const data = readRank();
  const rating = applyChange(data, drawRP);
  localStorage.setItem(key, JSON.stringify({ ...data, ...rating }));
  return { before: data.rp, after: rating.rp, won: false, penalty: false,
    protectedLoss: rating.protectedLoss };
}
export function selectMap(data: RecordData, random = Math.random) {
  // プール変更前に開始した試合は、保存時のマップで再開する。
  if (data.active) return Object.hasOwn(mapNames, data.active.map) ? data.active.map : rankedMaps[0];
  return drawMap([], random);
}

// Preserve collections, ammo arrays and non-finite AI sentinels across JSON.
function encode(_: string, value: unknown) {
  if (value instanceof Map) return { kindOf: "map", items: [...value] };
  if (value instanceof Set) return { kindOf: "set", items: [...value] };
  if (value instanceof Int16Array) return { kindOf: "ammo", items: [...value] };
  if (typeof value === "number" && !Number.isFinite(value)) return { kindOf: "number", items: String(value) };
  return value;
}
function decode(_: string, value: any) {
  switch (value?.kindOf) {
    case "map": return new Map(value.items);
    case "set": return new Set(value.items);
    case "ammo": return new Int16Array(value.items);
    case "number": return Number(value.items);
    default: return value;
  }
}

export class RankedMatch {
  ticket: Ticket;
  bots: BotLevels[] = [];
  finished = false;
  constructor(data: RecordData) {
    this.ticket = data.active ?? { id: crypto.randomUUID(), map: mapId };
  }
  begin(data: RecordData) {
    if (data.active) {
      const raw = localStorage.getItem(slot);
      try {
        const save = JSON.parse(raw ?? "null", decode);
        // Existing ranked saves predate the independent route preference.
        for (const bot of save.bots) bot.routeDiversity ??= bot.position;
        if (save.version !== 1 || save.id !== this.ticket.id || this.ticket.map !== mapId ||
          save.map !== mapId || save.bots.length !== 9 ||
          !save.bots.every((bot: BotLevels) => botStats.every(k =>
            Number.isInteger(bot[k]) && bot[k] >= 1 && bot[k] <= maxBotLevel))) throw Error("Invalid save");
        // Older saves retain their equipment and choose a load for future purchases.
        for (const actor of save.match.actors) {
          if (!loads.length) actor.loadId = null;
          else if (!findLoad(actor.loadId)) actor.loadId = actor.id ? chooseBotLoad().name : "";
        }
        restoreMatch(save.match, save.bots);
        this.bots = save.bots;
      } catch {
        return this.finish(true);
      }
    } else {
      this.bots = rollBots(data.rp);
      const botLoads = loads.length ? this.bots.map(() => chooseBotLoad().name) : undefined;
      start(true, Math.random() < 0.5 ? 1 : 2, this.bots, botLoads);
      this.writeSnapshot();
      localStorage.setItem(key, JSON.stringify({ ...data, active: this.ticket }));
    }
  }
  selectLoad(id: string) {
    if (p.loadId !== "" || !findLoad(id)) return false;
    this.current();
    p.loadId = id;
    try {
      this.writeSnapshot();
    } catch (error) {
      p.loadId = "";
      throw error;
    }
    return true;
  }
  private writeSnapshot() {
    localStorage.setItem(slot, JSON.stringify({
      version: 1, ...this.ticket, bots: this.bots, match: matchSnapshot(),
    }, encode));
  }
  private current() {
    const data = readRank();
    if (this.finished || !data.active || data.active.id !== this.ticket.id) throw Error("Inactive match");
    return data;
  }
  save() {
    this.current();
    this.writeSnapshot();
  }
  canCancel() {
    return (
      !this.finished &&
      Boolean(state.bomb) &&
      state.round === 1 &&
      !state.end &&
      !state.winner &&
      !state.matchWinner
    );
  }
  cancel(): Result {
    const data = this.current();
    if (!this.canCancel()) throw Error("Cancel is only allowed during the first round");
    const rating: Rating = { rp: data.rp, protectedLoss: data.protectedLoss };
    localStorage.setItem(key, JSON.stringify(rating));
    this.finished = true;
    localStorage.removeItem(slot);
    return {
      before: data.rp,
      after: rating.rp,
      won: false,
      penalty: false,
      protectedLoss: rating.protectedLoss,
      canceled: true,
    };
  }
  finish(penalty = false): Result {
    const data = this.current();
    const won = !penalty && state.matchWinner === p.team;
    const delta = penalty ? -30 : state.matchWinner === DRAW ? drawRP : points(won, strengthGap(this.bots), p.kills, p.deaths, adr(p),
      state.t, state.ct);
    const rating = applyChange(data, delta);
    // Consume the ticket and update RP in a single write, before deleting the snapshot.
    localStorage.setItem(key, JSON.stringify(rating));
    this.finished = true;
    localStorage.removeItem(slot);
    return {
      before: data.rp,
      after: rating.rp,
      won,
      penalty,
      roundBonus: roundBonus(won, state.t, state.ct),
      protectedLoss: rating.protectedLoss,
      canceled: false,
    };
  }
}
