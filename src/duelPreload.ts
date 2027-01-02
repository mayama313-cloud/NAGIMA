import { rankedMaps, type RankedMap } from "./mapBan.ts";
import type { Online } from "./online.ts";

// Each map owns its world, collision data and WebGL scene for the whole session.
export interface DuelScene {
  start(opponent: number | Online): void;
  park(): void;
}
type SceneWindow = Window & { duelScene?: DuelScene };
const scenes = new Map<RankedMap, HTMLIFrameElement>();
let active: HTMLIFrameElement | undefined;
export const playingDuel = () => !!active;

export function preloadDuels(online: boolean, progress: (count: number) => void) {
  const update = () => {
    const ready = [...scenes.values()].filter(f => (f.contentWindow as SceneWindow)?.duelScene);
    progress(ready.length);
    if (ready.length === rankedMaps.length) window.removeEventListener("message", received);
  };
  function received(e: MessageEvent) {
    if (e.origin === location.origin && e.data === "duelLoaded") update();
  }
  window.addEventListener("message", received);
  ensureDuels(online);
  update();
  return () => window.removeEventListener("message", received);
}

export function ensureDuels(online: boolean) {
  for (const map of rankedMaps) {
    if (scenes.has(map)) continue;
    const frame = document.createElement("iframe");
    frame.title = "ワンタップ";
    frame.allowFullscreen = true;
    frame.className = "duelStandby";
    frame.src = location.pathname + "?duel=" + (online ? "online" : "solo") + "&arena=" + map;
    scenes.set(map, frame);
    document.body.append(frame);
  }
}

export function retryDuels() {
  for (const frame of scenes.values()) {
    if (!(frame.contentWindow as SceneWindow)?.duelScene) frame.src = frame.src;
  }
}

export function startDuel(map: RankedMap, opponent: number | Online) {
  active = scenes.get(map)!;
  active.className = "";
  active.id = "rankArena";
  document.querySelector("main")!.inert = true;
  const target = active.contentWindow as SceneWindow;
  target.focus();
  target.duelScene!.start(opponent);
  return active;
}

export function parkDuel() {
  if (!active) return;
  (active.contentWindow as SceneWindow).duelScene!.park();
  active.className = "duelStandby";
  active.id = "";
  active = undefined;
  document.querySelector("main")!.inert = false;
}

export function disposeDuels() {
  parkDuel();
  for (const frame of scenes.values()) frame.remove();
  scenes.clear();
}
