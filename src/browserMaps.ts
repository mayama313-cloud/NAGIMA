// Vite loads just one layout. The synchronous server bundle uses mapData.ts instead.
import { storedMap } from "./mapChoice.ts";
const loaders = {
  ascent: () => import("./ascent.ts"),
  sapporo: () => import("./sapporo.ts"),
  okinawa: () => import("./okinawa.ts"),
  egypt: () => import("./egypt.ts"),
  school: () => import("./school.ts"),
  hospital: () => import("./hospital.ts"),
};
const id = storedMap();
export const currentMap = () => id;
// A failed ES module import stays rejected in this document. Retry once in
// a fresh document, always on the requested map (including ranked resumes).
const retryKey = "nagima.map.retry." + id;
const selected = await loaders[id]().catch(error => {
  try {
    if (!sessionStorage.getItem(retryKey)) {
      sessionStorage.setItem(retryKey, "1");
      location.reload();
    }
  } catch { /* Storage can be unavailable in an embedded arena. */ }
  const label = document.getElementById("loadStep");
  if (label) {
    label.textContent = "マップを取得できませんでした。";
    const retry = document.createElement("button");
    retry.textContent = "再試行";
    retry.onclick = () => location.reload();
    label.append(retry);
  }
  throw error;
}) as Partial<typeof import("./mapData.ts")>;
try { sessionStorage.removeItem(retryKey); } catch {}
export const {
  ascentLayout, ascentInfo, sapporoLayout, sapporoInfo, okinawaLayout, okinawaInfo,
  schoolLayout, schoolInfo, schoolDoors = [], schoolSlices, slabs, stairGround, covered, nearBand,
  lift, bandOfZ, doorBoxes, navLinks, navBlocked, stairCells, FLOOR, CEILING, BAND, DOOR_HEIGHT,
  climb, inStair, doorKinds, surfaceAt, rooms, bandRow,
  egyptLayout, egyptInfo, egyptHeights, egyptCrypt, inTunnel, onMidStairs, midStairs, tunnelRooms,
} = selected;
