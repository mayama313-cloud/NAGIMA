import { mapNames } from "./mapChoice.ts";
import { hz, type Recorder, type Recording, type Tape, type Mode } from "./replay.ts";
import { crosshairSnapshot } from "./crosshair.ts";

export type Entry = { id: string; date: number; seat: number; heart: boolean; size: number; tape: Tape };
export const capacity = 512 * 1024 * 1024;
export const autoSave = (mode: Mode) => mode !== "デスマッチ";
export const visible = (row: Entry, mode: string, heart: boolean) =>
  (!heart || row.heart) && (!mode || row.tape.mode === mode);
const usage = (rows: Entry[]) => rows.reduce((n, r) => n + r.size, 0);
const size = (n: number) => (n / 1048576).toFixed(2) + " MiB";
export function eviction(rows: Entry[], bytes: number, limit: number) {
  let total = usage(rows) + bytes;
  const remove: Entry[] = [];
  for (const r of rows.filter((r) => !r.heart).sort((a, b) => a.date - b.date)) {
    if (total <= limit) break;
    remove.push(r);
    total -= r.size;
  }
  if (total > limit) throw Error("容量不足です。履歴の削除かお気に入りの解除が必要です。");
  return remove;
}
async function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("nagima-history", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("matches", { keyPath: "id" });
      request.result.createObjectStore("videos");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () =>
      reject(Error("履歴を開けません。ブラウザの保存設定をご確認ください。"));
  });
}
async function transaction<T>(
  write: boolean,
  work: (matches: IDBObjectStore, videos: IDBObjectStore, done: (v: T) => void) => void,
) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["matches", "videos"], write ? "readwrite" : "readonly");
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(Error("保存領域を確認してください。変更は反映されませんでした。"));
      work(tx.objectStore("matches"), tx.objectStore("videos"), (v) => (result = v));
    });
  } finally {
    db.close();
  }
}
type Draft = ReturnType<Recorder["checkpoint"]> & { id: string };
const drafts = () => IDBKeyRange.bound(["rank"], ["rank", []]);
export class RankedHistory {
  private id: string;
  private pages = 0;
  private pending = Promise.resolve();
  constructor(id: string) {
    this.id = id;
  }
  async resume(rec: Recorder) {
    try {
      const [draft, ...pages] = await transaction<[Draft, ...Uint8Array[]]>(false, (_, v, done) => {
        const read = v.getAll(drafts());
        read.onsuccess = () => done(read.result as [Draft, ...Uint8Array[]]);
      });
      if (draft && draft.id === this.id && rec.resume(draft, pages)) this.pages = pages.length;
    } catch {
      /* History is optional when browser storage is unavailable. */
    }
  }
  save(rec: Recorder) {
    if (rec.tape.error) return this.clear();
    const draft = rec.checkpoint();
    this.pending = this.pending
      .then(() =>
        transaction<void>(true, (_, v) => {
          if (!this.pages) v.delete(drafts());
          v.put({ ...draft, id: this.id }, ["rank", -1]);
          for (let i = this.pages; i < draft.pages; i++) v.put(rec.parts[i], ["rank", i]);
        }),
      )
      .then(() => {
        this.pages = draft.pages;
      })
      .catch(() => {
        this.pages = 0;
      });
    return this.pending;
  }
  clear() {
    this.pending = this.pending
      .then(() =>
        transaction<void>(true, (_, v) => {
          v.delete(drafts());
        }),
      )
      .catch(() => {});
    return this.pending;
  }
}
const all = () =>
  transaction<Entry[]>(false, (m, _, done) => {
    const r = m.getAll();
    r.onsuccess = () => done(r.result);
  });
export const recording = (id: string) =>
  transaction<[Entry, Blob]>(false, (m, v, done) => {
    const row = m.get(id),
      blob = v.get(id);
    blob.onsuccess = () => done([row.result, blob.result]);
  });
const erase = (id: string) =>
  transaction<void>(true, (m, v) => {
    m.delete(id);
    v.delete(id);
  });
async function save(entry: Entry, parts: Uint8Array[]) {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  const free = (estimate?.quota ?? Infinity) - (estimate?.usage ?? 0);
  const rows = await all();
  const limit = Math.min(capacity * 0.95, usage(rows) + free * 0.95);
  const old = eviction(rows, entry.size, limit);
  if (
    old.length &&
    !confirm(
      "容量上限に近づきました。次の古い試合を削除して保存しますか？\n" +
        old.map((r) => new Date(r.date).toLocaleString() + "　" + r.tape.mode).join("\n"),
    )
  )
    return false;
  const blob = new Blob(parts as Uint8Array<ArrayBuffer>[]);
  // Recheck hearts in the same transaction as eviction and insertion.
  return transaction<boolean>(true, (m, v, done) => {
    const read = m.getAll();
    read.onsuccess = () => {
      const current: Entry[] = read.result;
      const removed = current.filter((r) => !r.heart && old.some((o) => o.id === r.id));
      if (usage(current) - usage(removed) + entry.size > limit) return done(false);
      for (const r of removed) {
        m.delete(r.id);
        v.delete(r.id);
      }
      m.add(entry);
      v.add(blob, entry.id);
      done(true);
    };
  });
}

const el = (id: string) => document.getElementById(id)!;
const message = (e: unknown) => (e instanceof Error ? e.message : "履歴を読み込めません");
export function offerSave(recording: Recording, seat: number, crosshair?: Tape["crosshair"]) {
  const { parts } = recording;
  const tape = { ...recording.tape };
  if (crosshair) tape.crosshair = crosshairSnapshot(crosshair);
  const button = el("saveReplay") as HTMLButtonElement,
    status = el("saveStatus");
  const back = el("rankBack") as HTMLButtonElement;
  button.hidden = !!tape.error;
  back.disabled = false;
  if (tape.error) {
    status.textContent = tape.error;
    return;
  }
  const entry: Entry = {
    tape,
    seat,
    id: crypto.getRandomValues(new Uint32Array(4)).join("-"),
    date: Date.now(),
    heart: false,
    size: tape.bytes + new Blob([JSON.stringify(tape)]).size,
  };
  let saved = false;
  function refresh() {
    status.textContent = (saved ? "履歴に保存済み" : "履歴に保存しません") + "　" + size(entry.size);
    button.textContent = saved ? "保存しない" : "履歴に保存";
  }
  async function toggle() {
    button.disabled = back.disabled = true;
    status.textContent = "履歴を更新中…";
    try {
      if (saved) {
        await erase(entry.id);
        saved = false;
      } else saved = await save(entry, parts);
      refresh();
    } catch (e) {
      status.textContent = message(e);
    } finally {
      button.disabled = back.disabled = false;
    }
  }
  button.onclick = toggle;
  refresh();
  if (autoSave(tape.mode)) void toggle();
}
export const clock = (frame: number) => {
  const seconds = Math.floor(frame / hz);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
};
function button(label: string, click: () => void) {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = click;
  return b;
}
function score(t: Tape, i: number) {
  const s = t.scores[i];
  return (
    "K " +
    s.kills +
    "　D " +
    s.deaths +
    "　KD " +
    (s.kills / Math.max(1, s.deaths)).toFixed(2) +
    (t.mode === "デスマッチ" ? "　DMG/分 " : "　ADR ") +
    s.adr
  );
}
export function setupHistory(menuMusic?: (on: boolean) => void) {
  const dialog = el("historyDialog") as HTMLDialogElement;
  const mode = el("historyMode") as HTMLSelectElement,
    heart = el("onlyHeart") as HTMLInputElement;
  const list = el("historyList"),
    detail = el("historyDetail"),
    status = el("historyStatus");
  let selected = "",
    player: HTMLIFrameElement | undefined;
  const fail = (e: unknown) => (status.textContent = message(e));
  async function refresh() {
    try {
      const rows = await all();
      status.textContent =
        size(usage(rows)) + " / 512 MiB　·　95%を超えると確認後に古い試合から削除（♥ は保護）";
      const matches = rows
        .filter((r) => visible(r, mode.value, heart.checked))
        .sort((a, b) => b.date - a.date);
      list.replaceChildren();
      detail.replaceChildren();
      if (!matches.length)
        list.textContent = rows.length ? "条件に合う試合はありません" : "まだ試合履歴はありません";
      if (!matches.some((r) => r.id === selected)) selected = matches[0]?.id ?? "";
      for (const r of matches) {
        const t = r.tape;
        const line = document.createElement("div");
        const fav = button(r.heart ? "♥" : "♡", async () => {
          try {
            await transaction<void>(true, (m) => {
              const get = m.get(r.id);
              get.onsuccess = () => {
                if (get.result) m.put({ ...get.result, heart: !get.result.heart });
              };
            });
            await refresh();
          } catch (e) {
            fail(e);
          }
        });
        fav.setAttribute("aria-label", "お気に入り");
        fav.setAttribute("aria-pressed", String(r.heart));
        const title = t.mode + "　" + (mapNames[t.map] ?? t.map);
        const summary = button(
          title +
            "\n" +
            new Date(r.date).toLocaleString() +
            "　ロード " +
            (t.load || "—") +
            "\n" +
            score(t, r.seat),
          () => {
            selected = r.id;
            void refresh();
          },
        );
        line.append(fav, summary);
        list.append(line);
        if (r.id !== selected) continue;
        summary.className = "on";
        const heading = document.createElement("h3");
        heading.textContent = title;
        const info = document.createElement("p");
        info.textContent =
          (t.mode === "デスマッチ" ? "" : "T " + t.t + " − " + t.ct + " CT　") +
          clock(t.frames - 1) +
          "　" +
          size(r.size) +
          (t.start > 0 ? "　途中から記録（tick " + t.start + "）" : "");
        detail.append(heading, info);
        for (const [i, name] of t.names.entries()) {
          const row = document.createElement("div");
          row.textContent = name + "　" + score(t, i);
          if (i === r.seat) row.className = "mine";
          detail.append(row);
        }
        const play = button("▶　リプレイを再生", () => {
          player = document.createElement("iframe");
          menuMusic?.(false);
          player.allow = "autoplay";
          player.title = "リプレイ";
          player.src =
            location.pathname +
            "?arena=" +
            encodeURIComponent(t.map) +
            "&replay=" +
            encodeURIComponent(r.id);
          dialog.append(player);
        });
        play.className = "yellow";
        detail.append(
          play,
          button("削除", async () => {
            if (!confirm(title + " の試合履歴とリプレイを削除しますか？")) return;
            try {
              await erase(r.id);
              await refresh();
            } catch (e) {
              fail(e);
            }
          }),
        );
      }
    } catch (e) {
      fail(e);
    }
  }
  function stop() {
    if (player) menuMusic?.(true);
    player?.remove();
    player = undefined;
  }
  window.addEventListener("message", (e) => {
    if (
      player &&
      e.source === player.contentWindow &&
      e.origin === location.origin &&
      e.data === "replayExit"
    )
      stop();
  });
  dialog.onclose = stop;
  el("history").onclick = () => {
    dialog.showModal();
    void refresh();
  };
  el("historyClose").onclick = () => dialog.close();
  mode.onchange = heart.onchange = refresh;
}
