import { mapId, mapNames } from "./world.ts";
import { rankAt, readRank, selectMap, type Result } from "./ranked.ts";
import { drawMap, rubyRP } from "./mapBan.ts";
import { disposeDuels, parkDuel, playingDuel, startDuel } from "./duelPreload.ts";
import { MapBanUI } from "./mapBanUI.ts";
import { loads, findLoad } from "./loads.ts";
import { nadeNames } from "./grenade.ts";
import { botDifficulty, DRAW, state, p, actors, guns } from "./game.ts";
import { resultTable } from "./scoreboard.ts";
const el = (id: string) => document.getElementById(id)!;

let arena: HTMLIFrameElement | undefined;
export const inArena = () => !!arena || playingDuel();

let cancelButton: HTMLButtonElement | undefined;
function ensureCancelButton(onCancel?: () => void) {
  if (!cancelButton) {
    cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.id = "rankCancel";
    el("rankBack").before(cancelButton);
  }
  cancelButton.onclick = onCancel ?? null;
  return cancelButton;
}

export function setupTitle(music: (on: boolean) => void) {
  const button = el("ranked");
  function refresh() {
    try {
      const data = readRank();
      el("rating").textContent = (data.active ? "再開 " : "") + rankAt(data.rp).name + " " + data.rp + " RP";
    } catch {
      el("rating").textContent = "保存データを確認できません";
    }
  }
  refresh();
  window.addEventListener("storage", refresh);
  function openArena(map: keyof typeof mapNames) {
    arena = document.createElement("iframe");
    arena.id = "rankArena";
    arena.title = "ランクマッチ";
    arena.allowFullscreen = true;
    arena.src = location.pathname + "?ranked=1&arena=" + map;
    music(false);
    document.querySelector("main")!.inert = true;
    document.body.append(arena);
  }
  function ban(practice: boolean) {
    if (arena) return;
    const ui = new MapBanUI(mine => {
      const theirs = drawMap([]);
      const map = drawMap([mine, theirs]);
      ui.reveal({ mine, theirs, map }, () => {
        ui.dialog.close();
        if (!practice) return openArena(map);
        music(false);
        arena = startDuel(map, botDifficulty);
      });
    }, () => { ui.dialog.close(); if (practice) disposeDuels(); }, false, practice);
  }
  button.onclick = () => {
    if (arena) return;
    try {
      const data = readRank();
      if (data.active || data.rp < rubyRP) return openArena(selectMap(data));
      ban(false);
    } catch {
      el("hint").textContent = "ランクマッチにはブラウザの保存領域が必要です。";
    }
  };
  window.addEventListener("message", e => {
    if (!arena || e.source !== arena.contentWindow || e.origin !== location.origin || !["rankExit", "duelExit", "duelNext"].includes(e.data)) return;
    if (e.data === "duelNext") parkDuel();
    else if (e.data === "duelExit") disposeDuels();
    else arena.remove();
    arena = undefined;
    document.querySelector("main")!.inert = false;
    refresh();
    music(true);
    if (e.data === "duelNext") ban(true);
    else (e.data === "duelExit" ? el("play") : button).focus();
  });
  return () => ban(true);
}

export function showLoadChoices(onSelect: (id: string) => void, bots?: string[]) {
  const play = el(bots ? "ready" : "rankPlay") as HTMLButtonElement;
  if (bots) play.before(el("rankLoads"));
  play.disabled = true;
  el("rankLoads").hidden = false;
  const list = el("loadChoices");
  list.replaceChildren();
  for (const load of loads) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed", "false");
    button.textContent = load.name;
    const equipment = [
      load.weapons.map(i => guns[i]).join(" / "),
      load.armor.map(value => "AR " + value).join(" / "),
      load.nades.map(i => nadeNames[i]).join(" / "),
    ];
    for (const text of equipment.filter(Boolean)) {
      const line = document.createElement("small");
      line.textContent = text;
      button.append(line);
    }
    button.onclick = () => {
      for (const other of list.querySelectorAll("button")) {
        other.classList.toggle("on", other === button);
        other.setAttribute("aria-pressed", String(other === button));
      }
      onSelect(load.name);
      play.disabled = false;
    };
    list.append(button);
  }
  el("teamLoads").textContent = "味方 " + (bots ?? actors.filter(a => a !== p && a.team === p.team)
    .map(a => findLoad(a.loadId)?.name)).join(" / ");
}

export function showReady(resume: boolean, canCancel = false, onCancel?: () => void) {
  el("rankLoads").hidden = true;
  const data = readRank();
  el("rankTitle").textContent = mapNames[mapId];
  el("rankDetail").textContent = rankAt(data.rp).name + " " + data.rp + " RP  / " +
    (resume ? "ROUND " + state.round + " T " + state.t + " − " + state.ct + " CT" :
      data.rp >= rubyRP ? "マップBAN · ボット戦" : "ランダムマップ · ボット戦");
  const load = findLoad(p.loadId);
  if (load) el("rankDetail").textContent += " / " + load.name;
  el("rankPlay").textContent = resume ? "戦闘に戻る" : "出撃する";
  el("rankBack").textContent = "中断してタイトルに戻る";
  const btn = ensureCancelButton(onCancel);
  btn.hidden = !canCancel;
  btn.textContent = "キャンセル（RP変動なし）";
}

export function showResult(result?: Result, online = false, inArenaMode = !!result) {
  const won = result ? result.won : state.matchWinner === p.team;
  const ourScore = p.team === 1 ? state.t : state.ct;
  if (cancelButton) cancelButton.hidden = true;
  const mode = inArenaMode ? "RANKED" : online ? "ONLINE" : "LOCAL";
  el("rankMode").textContent = mode + "　 /　 5 VS 5　 ·　 爆破";
  const delta = result ? result.after - result.before : 0;
  const change = result ? "　" + (delta > 0 ? "+" : "") + delta + " RP" : "";
  el("rankTitle").textContent = result?.canceled ? "キャンセル ±0 RP" :
    result?.penalty ? "敗北" + change :
    (state.matchWinner === DRAW ? "引き分け" : won ? "勝利" : "敗北") + "　" + ourScore + " − " + (state.t + state.ct - ourScore) + change;
  el("rankDetail").textContent = result?.canceled
    ? mapNames[mapId] + " 1ラウンド目のためRPは減りません"
    : (result?.penalty ? "中断データを復元できませんでした。離脱ペナルティ −30 RP（降格保護・下限適用）" :
      mapNames[mapId] + "　/　全" + state.round + "ラウンド") +
      (result?.roundBonus ? "  /  ラウンド差ボーナス +" + result.roundBonus + " RP" : "") +
      (result?.protectedLoss ? " 降格保護を使用" : "");
  const teams = el("resultTeams");
  teams.hidden = !state.matchWinner || !!result?.penalty || !!result?.canceled;
  if (!teams.hidden) teams.replaceChildren(resultTable(p.team), resultTable(3 - p.team));
  el("rankLoads").hidden = true;
  el("rankPlay").hidden = true;
  el("rankBack").textContent = "タイトルに戻る";
  el("rankGauge").hidden = !result;
  if (!result) return;
  const { before, after } = result;
  el("rankScore").textContent = rankAt(after).name + " " + after + " RP";
  // Interpolate absolute RP so promotion fills the old tier, then starts the new one.
  const start = performance.now() + 300;
  function animate(now: number) {
    const t = Math.max(0, Math.min(1, (now - start) / 1100));
    const rp = before + delta * t;
    const rank = rankAt(rp);
    el("rankFill").style.width = rank.progress * 100 + "%";
    el("rankNext").textContent = rank.name + "  /  " + (rank.next
      ? rank.next.name + "まで あと " + Math.ceil(rank.next.min - rp) + " RP" : "最高ランク");
    if (t < 1) requestAnimationFrame(animate);
  }
  animate(start);
}
