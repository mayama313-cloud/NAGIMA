import { mapId, mapNames } from "./world.ts";
import { rankAt, readRank, selectMap, type Result } from "./ranked.ts";
import { state, p, adr } from "./game.ts";
const el = (id: string) => document.getElementById(id)!;

let arena: HTMLIFrameElement | undefined;
export const inArena = () => !!arena;

export function setupTitle(music: (on: boolean) => void) {
  const button = el("ranked");
  function refresh() {
    try {
      const data = readRank();
      el("rating").textContent = (data.active ? "再開　" : "") + rankAt(data.rp).name + "　" + data.rp + " RP";
    } catch {
      el("rating").textContent = "保存データを確認できません";
    }
  }
  refresh();
  window.addEventListener("storage", refresh);
  button.onclick = () => {
    if (arena) return;
    try {
      const map = selectMap(readRank());
      arena = document.createElement("iframe");
      arena.id = "rankArena";
      arena.title = "ランクマッチ";
      arena.allowFullscreen = true;
      arena.src = location.pathname + "?ranked=1&arena=" + map;
      music(false);
      document.querySelector("main")!.inert = true;
      document.body.append(arena);
    } catch {
      el("hint").textContent = "ランクマッチにはブラウザの保存領域が必要です。";
    }
  };
  window.addEventListener("message", e => {
    if (!arena || e.source !== arena.contentWindow || e.origin !== location.origin || e.data !== "rankExit") return;
    arena.remove();
    arena = undefined;
    document.querySelector("main")!.inert = false;
    refresh();
    music(true);
    button.focus();
  });
}

export function showReady(resume: boolean) {
  const data = readRank();
  el("rankTitle").textContent = mapNames[mapId];
  el("rankDetail").textContent = rankAt(data.rp).name + "　" + data.rp + " RP　 /　" +
    (resume ? "ROUND " + state.round + "　T " + state.t + " − " + state.ct + " CT" : "ランダムマップ　·　ボット戦");
  el("rankPlay").textContent = resume ? "戦闘に戻る" : "出撃する";
  el("rankBack").textContent = "中断してタイトルに戻る";
}

export function showResult(result: Result) {
  const { before, after, won, penalty, protectedLoss } = result;
  const ourScore = p.team === 1 ? state.t : state.ct;
  const delta = after - before;
  el("rankTitle").textContent = (won ? "勝利" : "敗北") + "　" + (delta > 0 ? "+" : "") + delta + " RP";
  el("rankDetail").textContent = (penalty ? "中断データを復元できませんでした。離脱ペナルティ −30 RP（降格保護・下限適用）" :
    mapNames[mapId] + "　" + ourScore + " − " + (state.t + state.ct - ourScore) +
    "　 /　 " + p.kills + " K　" + p.deaths + " D　" + Math.round(adr(p)) + " ADR") +
    (protectedLoss ? "　降格保護を使用" : "");
  el("rankPlay").hidden = true;
  el("rankBack").textContent = "タイトルに戻る";
  el("rankGauge").hidden = false;
  el("rankScore").textContent = rankAt(after).name + "　" + after + " RP";
  // Interpolate absolute RP so promotion fills the old tier, then starts the new one.
  const start = performance.now() + 300;
  function animate(now: number) {
    const t = Math.max(0, Math.min(1, (now - start) / 1100));
    const rp = before + delta * t;
    const rank = rankAt(rp);
    el("rankFill").style.width = rank.progress * 100 + "%";
    el("rankNext").textContent = rank.name + "　 /　 " + (rank.next
      ? rank.next.name + "まで あと " + Math.ceil(rank.next.min - rp) + " RP" : "最高ランク");
    if (t < 1) requestAnimationFrame(animate);
  }
  animate(start);
}
