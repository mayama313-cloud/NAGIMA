import { banChoices, rankedMaps, type BanResult, type BanChoice } from "./mapBan.ts";
import { mapNames } from "./mapChoice.ts";
import { preloadDuels, retryDuels } from "./duelPreload.ts";

export class MapBanUI {
  private oneTap: boolean;
  private loading = false;
  private revealed = false;
  dialog = document.querySelector<HTMLDialogElement>("#mapBan")!;
  title = document.getElementById("banTitle")!;
  hint = document.getElementById("banHint")!;
  lock = document.querySelector<HTMLButtonElement>("#banLock")!;
  cards = new Map<BanChoice, HTMLButtonElement>();
  selected?: BanChoice;

  constructor(onBan: (id: BanChoice) => void, exit: () => void, online: boolean, oneTap = false) {
    this.oneTap = oneTap;
    const progress = document.getElementById("banProgress")!;
    progress.hidden = !oneTap;
    if (oneTap) {
      const retry = document.createElement("button");
      retry.textContent = "未読込のマップを再試行";
      const offerRetry = () => window.setTimeout(() => {
        if (this.loading) progress.append(retry);
      }, 30000);
      let timer = offerRetry();
      retry.onclick = () => {
        retry.remove();
        retryDuels();
        timer = offerRetry();
      };
      const stop = preloadDuels(online, count => {
        this.loading = count < rankedMaps.length;
        const retryVisible = retry.isConnected;
        progress.textContent = (this.loading ? "マップ読込中　" : "マップ準備完了　") + count + " / " + rankedMaps.length;
        if (!this.loading) clearTimeout(timer);
        else if (retryVisible) progress.append(retry);
        if (this.revealed || this.selected) this.lock.disabled = this.loading;
      });
      this.dialog.addEventListener("close", () => { clearTimeout(timer); stop(); }, { once: true });
    }
    const list = document.getElementById("banMaps")!;
    list.replaceChildren();
    this.title.textContent = oneTap ? "ワンタップ　/　マップBAN" : "マップBAN";
    this.hint.textContent = online
      ? "両チームが確定すると、BANを同時に公開し、残りから抽選します。"
      : "敵チームはランダムにBANします。両チームのBANを除いて抽選します。";
    this.hint.textContent += "「おまかせ」はマップを除外しません。";
    this.dialog.oncancel = e => { e.preventDefault(); if (!online) exit(); };
    const back = document.getElementById("banExit")!;
    back.textContent = oneTap && online ? "ロビーに戻る" : online ? "部屋を退出" : "タイトルに戻る";
    back.hidden = false;
    back.onclick = exit;
    this.lock.disabled = true;
    this.lock.textContent = "BANを確定";
    this.lock.onclick = () => {
      const mine = this.selected;
      if (!mine) return;
      if (!online && !oneTap) back.hidden = true;
      this.wait(mine);
      onBan(mine);
    };
    for (const id of banChoices) {
      const card = document.createElement("button");
      const img = document.createElement("img");
      img.src = id === "auto" ? "/maps/auto.svg" : "/maps/" + id + ".webp";
      img.alt = "";
      const name = document.createElement("span");
      name.textContent = id === "auto" ? "おまかせ" : mapNames[id];
      card.append(img, name, document.createElement("small"));
      card.setAttribute("aria-pressed", "false");
      card.onclick = () => {
        this.selected = id;
        this.lock.disabled = this.loading;
        this.lock.textContent = id === "auto" ? "おまかせで確定" : "BANを確定";
        for (const [key, item] of this.cards) {
          item.setAttribute("aria-pressed", String(key === id));
          item.lastElementChild!.textContent = key === id ? id === "auto" ? "BAN なし" : "BAN 候補" : "";
        }
      };
      this.cards.set(id, card);
      list.append(card);
    }
    this.dialog.showModal();
  }

  wait(mine: BanChoice) {
    this.selected = undefined;
    this.title.textContent = "BAN 確定";
    this.hint.textContent = "相手チームの確定を待っています。";
    this.lock.disabled = true;
    this.lock.textContent = "相手の確定待ち";
    for (const [id, card] of this.cards) {
      card.disabled = true;
      card.setAttribute("aria-pressed", String(id === mine));
      card.lastElementChild!.textContent = id === mine ? id === "auto" ? "BAN なし" : "味方 BAN" : "";
    }
  }

  reveal({ mine, theirs, map }: BanResult, proceed: () => void) {
    this.title.textContent = mapNames[map];
    const pool = rankedMaps.filter(id => id !== mine && id !== theirs);
    const choice = (id: BanChoice) => id === "auto" ? "おまかせ" : mapNames[id];
    this.hint.textContent = `味方：${choice(mine)}　相手：${choice(theirs)}　／　${pool.length}マップから抽選`;
    for (const [id, card] of this.cards) {
      const banned = id !== "auto" && (id === mine || id === theirs);
      card.disabled = true;
      card.removeAttribute("aria-pressed");
      card.className = id === map ? "chosen" : banned ? "banned" : "unused";
      card.lastElementChild!.textContent = id === "auto" ? "" : id === map ? "✓ マップ決定"
        : !banned ? "抽選対象" : mine === theirs ? "両チーム BAN" : id === mine ? "味方 BAN" : "敵 BAN";
    }
    this.dialog.oncancel = e => e.preventDefault();
    this.revealed = true;
    this.lock.disabled = this.loading;
    this.lock.textContent = this.oneTap ? "スタート" : "出撃準備へ　→";
    this.lock.onclick = () => {
      this.lock.disabled = true;
      proceed();
    };
    this.lock.focus();
  }
}
