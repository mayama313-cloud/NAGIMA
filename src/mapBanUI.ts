import { rankedMaps, type BanResult, type RankedMap } from "./mapBan.ts";
import { mapNames } from "./mapChoice.ts";

export class MapBanUI {
  dialog = document.querySelector<HTMLDialogElement>("#mapBan")!;
  title = document.getElementById("banTitle")!;
  hint = document.getElementById("banHint")!;
  lock = document.querySelector<HTMLButtonElement>("#banLock")!;
  cards = new Map<RankedMap, HTMLButtonElement>();
  selected?: RankedMap;

  constructor(onBan: (id: RankedMap) => void, exit: () => void, online: boolean) {
    const list = document.getElementById("banMaps")!;
    list.replaceChildren();
    this.title.textContent = "マップを1つ除外";
    this.hint.textContent = online
      ? "両チームが確定すると、BANを同時に公開し、残りから抽選します。"
      : "敵チームはランダムにBANします。両チームのBANを除いて抽選します。";
    this.dialog.oncancel = e => { e.preventDefault(); if (!online) exit(); };
    const back = document.getElementById("banExit")!;
    back.textContent = online ? "部屋を退出" : "タイトルに戻る";
    back.hidden = false;
    back.onclick = exit;
    this.lock.disabled = true;
    this.lock.textContent = "BANを確定";
    this.lock.onclick = () => {
      if (!this.selected) return;
      if (!online) back.hidden = true;
      this.wait(this.selected);
      onBan(this.selected);
    };
    for (const id of rankedMaps) {
      const card = document.createElement("button");
      const img = document.createElement("img");
      img.src = "/maps/" + id + ".webp";
      img.alt = "";
      const name = document.createElement("span");
      name.textContent = mapNames[id];
      card.append(img, name, document.createElement("small"));
      card.setAttribute("aria-pressed", "false");
      card.onclick = () => {
        this.selected = id;
        this.lock.disabled = false;
        for (const [key, item] of this.cards) {
          item.setAttribute("aria-pressed", String(key === id));
          item.lastElementChild!.textContent = key === id ? "BAN 候補" : "";
        }
      };
      this.cards.set(id, card);
      list.append(card);
    }
    this.dialog.showModal();
  }

  wait(mine: RankedMap) {
    this.title.textContent = "BAN 確定";
    this.hint.textContent = "相手チームの確定を待っています。";
    this.lock.disabled = true;
    this.lock.textContent = "相手の確定待ち";
    for (const [id, card] of this.cards) {
      card.disabled = true;
      card.setAttribute("aria-pressed", String(id === mine));
      card.lastElementChild!.textContent = id === mine ? "味方 BAN" : "";
    }
  }

  reveal({ mine, theirs, map }: BanResult, proceed: () => void) {
    this.title.textContent = mapNames[map];
    this.hint.textContent = mine === theirs
      ? "両チームが同じマップをBANしました。残り3マップから抽選しました。"
      : "両チームのBANを除き、残り2マップから抽選しました。";
    for (const [id, card] of this.cards) {
      const banned = id === mine || id === theirs;
      card.disabled = true;
      card.removeAttribute("aria-pressed");
      card.className = id === map ? "chosen" : banned ? "banned" : "unused";
      card.lastElementChild!.textContent = id === map ? "✓ マップ決定"
        : !banned ? "抽選対象" : mine === theirs ? "両チーム BAN" : id === mine ? "味方 BAN" : "敵 BAN";
    }
    this.dialog.oncancel = e => e.preventDefault();
    this.lock.disabled = false;
    this.lock.textContent = "出撃準備へ　→";
    this.lock.onclick = () => {
      this.lock.disabled = true;
      proceed();
    };
    this.lock.focus();
  }
}
