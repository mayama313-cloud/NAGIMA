import { drawCrosshair } from "./crosshair.ts";
import { setupHistory, offerSave, RankedHistory } from "./history.ts";
import { Recorder } from "./replay.ts";
let recorder: Recorder | undefined;
let rankHistory: RankedHistory | undefined;
let restoring: Promise<void> | undefined;
import { findLoad } from "./loads.ts";
import { RankedMatch, readRank } from "./ranked.ts";
import { setupTitle, inArena, showReady, showResult, showLoadChoices } from "./rankUI.ts";
import { Online } from "./online.ts";
import { requestOnline } from "./invite.ts";
import type { DuelScene } from "./duelPreload.ts";
let online: Online | undefined;
import { latency } from "./latency.ts";
import {
  dt,
  requestJump,
  c4Age, escapingC4,
  actors,
  p,
  input,
  state as s,
  enemySightings,
  sightingOpacity,
  visionFov,
  loadAllows,
  botDifficulty,
  setBotDifficulty,
  start,
  clear,
  mouse,
  tick,
  scopeBlur,
  guns, SMG, BORIIIK,
  cap,
  names,
  buyWeapon,
  buyArmor,
  buyNade,
  allyDonor, buyByAlly,
  weaponPrices,
  armorPrice,
  buyBruteArmor,
  bruteArmorPrice,
  buyCrackArmor,
  crackArmorPrice,
  inBuyZone,
  isPrimary,
  aimedDroppedWeapon,
  viewActor,
  addMapPing,
  mapPings,
  adr,
  type MapPingKind,
} from "./game.ts";
import { nadeNames, nadePrices, nadeTuning, nades, REMOTE, HOLE_CHARGE, inSmoke } from "./grenade.ts";
import { draw, resize, warmView } from "./view.ts";
import { equipmentFor } from "./equipment.ts";
import {
  initSettings,
  source,
  action,
  keyName,
  cancelCapture,
  applyFullscreen,
  liveCrosshair,
  toxicEnabled,
} from "./settings.ts";
import { initChat } from "./chatui.ts";
import { midStairs, tunnelRooms } from "./mapData.ts";
import { walls, area, trace, near, mapLayer, mapFloor, upperDecks, mapInfo, mapSize, mapId, mapNames, mapStorageKey, plantSites } from "./world.ts";
import { prepareTactics } from "./tactics.ts";
import { listen, music, selectAudio, titles, unlock, stopReloadSound, prepareAudio } from "./audio.ts";
s.stopReloadSound = stopReloadSound;
const el = (id: string) => document.getElementById(id)!;
const menu = document.querySelector("main")!,
  home = el("home"),
  settings = el("settings"),
  shopPanel = el("shopPanel"),
  scope = el("scope"),
  credits = document.querySelector("details")!;
const primary = el("primary") as HTMLSelectElement,
  side = el("side") as HTMLSelectElement,
  track = el("track") as HTMLSelectElement;
const hud = el("hud") as HTMLCanvasElement,
  netStatus = el("netStatus"),
  c = hud.getContext("2d")!;
const botLevelNames = ["初心者", "初級者", "中級者", "上級者", "最上級者", "超人", "達人", "名人", "伝説", "神速"];
function showBotDifficulty(level: number) {
  for (let i = 1; i <= botLevelNames.length; i++) {
    const button = el("bot-level-" + i);
    button.classList.toggle("on", i === level);
    button.setAttribute("aria-pressed", String(i === level));
  }
  el("bot-level-label").textContent =
    "LEVEL " + level + " " + botLevelNames[level - 1];
}
let savedDifficulty = 3;
try {
  const value = Number(localStorage.getItem("nagima.botDifficulty"));
  if (Number.isInteger(value) && value >= 1 && value <= botLevelNames.length)
    savedDifficulty = value;
} catch {}
setBotDifficulty(savedDifficulty || botDifficulty);
showBotDifficulty(botDifficulty);
for (let level = 1; level <= botLevelNames.length; level++)
  el("bot-level-" + level).onclick = () => {
    setBotDifficulty(level);
    showBotDifficulty(botDifficulty);
    try {
      localStorage.setItem("nagima.botDifficulty", String(botDifficulty));
    } catch {}
  };
const ranked = window.parent !== window && new URLSearchParams(location.search).has("ranked");
let match: RankedMatch | undefined;
let running = false,
  resultOpen = false,
  started = false,
  bomb = false,
  team = 1,
  changed = false,
  locking = false,
  backgroundSimulation = false;
function size() {
  resize();
  hud.width = innerWidth;
  hud.height = innerHeight;
}
size();
window.addEventListener("resize", size);
function options(show: boolean) {
  el("endDM").hidden = !started || s.bomb || !!online || ranked || resultOpen;
  releaseShortcutLock();
  if (online && !show) {
    home.hidden = settings.hidden = shopPanel.hidden = true;
    el("lobby").hidden = false;
    return;
  }
  el("lobby").hidden = true;
  cancelCapture();
  input.keys.clear();
  input.taps.clear();
  shopPanel.hidden = true;
  home.hidden = show || ranked;
  el("rankPanel").hidden = show || !ranked;
  settings.hidden = !show;
  el(show ? "creditSlot" : "footSlot").append(credits);
  el("preferences").textContent = show ? "閉じる" : "⚙ 設定";
}
el("preferences").onclick = () => options(settings.hidden == true);
el("back").onclick = () => options(false);
function choose(b: boolean, t: number) {
  bomb = b;
  team = t;
  el("team").hidden = !b;
  el("ffa").classList.toggle("on", !b);
  el("bomb").classList.toggle("on", b);
  el("t").classList.toggle("on", t === 1);
  el("ct").classList.toggle("on", t === 2);
  changed = started && (bomb !== s.bomb || (bomb && p.team !== team));
  el("play").innerHTML =
    (started && !changed ? "戦闘に戻る" : "出撃する") + " <span>⟶</span>";
}
el("ffa").onclick = () => choose(false, team);
el("bomb").onclick = () => choose(true, team);
el("t").onclick = () => choose(true, 1);
el("ct").onclick = () => choose(true, 2);
for (const name of titles) track.add(new Option(name));
initSettings();
for (const mode of ["auto", "free", "synth", "generate", "redo"]) {
  const button = el(mode) as HTMLButtonElement;
  button.onclick = async () => {
    const paid = mode === "generate" || mode === "redo";
    if (
      paid &&
      !confirm(
        titles[track.selectedIndex] +
          " の生成にはクレジットを消費する場合があります。続けますか？",
      )
    )
      return;
    source(paid ? "auto" : mode);
    prepared = false;
    button.disabled = true;
    const label = button.textContent;
    button.textContent = "処理中…";
    await selectAudio(mode, paid ? track.selectedIndex : -1);
    button.disabled = false;
    button.textContent = label;
  };
}
document.addEventListener("pointerdown", unlock);
async function lockGame() {
  if (locking || match?.finished) return;
  locking = true;
  el("hint").textContent = "";
  try {
    try {
      // 2つともクリックの操作中に呼ぶ必要があるため、待たずに続けて呼ぶ
      const lock = document.body.requestPointerLock({ unadjustedMovement: true });
      applyFullscreen();
      await lock;
    } catch {
      await document.body.requestPointerLock();
    }
  } catch {
    el(ranked ? "rankError" : online ? "roomMessage" : "hint").textContent =
      "マウスのロックが拒否されました。少し待って再度クリックしてください。";
  } finally {
    locking = false;
  }
}
el("play").onclick = lockGame;
const roomBotAverage = el("roomBotAverage") as HTMLSelectElement;
botLevelNames.forEach((name, index) => {
  const level = index + 1;
  roomBotAverage.add(new Option(`Lv.${level}　${name}`, String(level), level === 3, level === 3));
});
let oneTap = false;
function selectMode(tap: boolean) {
  oneTap = tap;
  el("tapInfo").hidden = !tap;
  el("bombInfo").hidden = tap;
  for (const id of ["modeTap", "modeBomb"]) {
    const selected = (id === "modeTap") === tap;
    el(id).classList.toggle("on", selected);
    el(id).setAttribute("aria-pressed", String(selected));
  }
}
el("modeBomb").onclick = () => selectMode(false);
el("modeTap").onclick = () => selectMode(true);
function lobby() {
  home.hidden = settings.hidden = true;
  el("lobby").hidden = false;
  el("ranked").hidden = el("online").hidden = el("preferences").hidden = true;
  document.querySelector(".tech")!.textContent = "ONLINE  / 60 HZ";
}
const duelFrame = parent !== window && new URLSearchParams(location.search).get("duel") === "online";
let duelActive = false;
function enter(code: string, create = false, from?: Online) {
  if (!/^[0-9A-F]{12}$/.test(code)) {
    const field = el("roomCode") as HTMLInputElement;
    field.setCustomValidity("12桁の部屋コードを入力してください");
    field.reportValidity();
    field.oninput = () => field.setCustomValidity("");
    field.focus();
    return;
  }
  lobby();
  const key = "nagima.room." + code;
  const token = from?.token ?? sessionStorage.getItem(key) ?? crypto.randomUUID();
  sessionStorage.setItem(key, token);
  if (!from) {
    const page = new URL(location.href);
    page.searchParams.set("room", code);
    history.replaceState(null, "", page);
  }
  chat.joinOnline();
  el("history").hidden = true;
  online = new Online(code, token, create, toxicEnabled(), Number(roomBotAverage.value), oneTap || !!from, from);
  online.onDuel = active => music(!active);
  online.onLobby = () => {
    leavingOnPurpose = true;
    (duelFrame ? parent : window).location.replace(location.pathname + "?lobby=oneTap");
  };
  online.onChat = chat.receive;
  online.onReplay = receiveReplay;
  online.onPurchase = () => { if (!shopPanel.hidden) refreshShop(); };
  el("ready").onclick = lockGame;
}
el("online").onclick = () => requestOnline(lobby);
el("createRoom").onclick = () => enter(crypto.randomUUID().slice(0,13).replace("-", "").toUpperCase(), true);
el("joinRoom").onclick = () => enter((el("roomCode") as HTMLInputElement).value.trim().toUpperCase());
el("leaveRoom").onclick = () => {
  leavingOnPurpose = true;
  (duelFrame ? parent : window).location.replace(location.pathname);
};
const room = new URLSearchParams(location.search).get("room");
el("shopResume").onclick = lockGame;
let last = 0,
  acc = 0,
  shop = false;
// index.htmlを変えずに、BirdStoneとブルートアーマーの項目を追加する
const shopButton = (after: string, id: string, label: string) =>
  el(after).insertAdjacentHTML("afterend",
    `<button id="${id}" class="shopItem"><span>${label}</span><small id="${id}-detail"></small></button>`);
shopButton("buy-awp", "buy-birdstone", "BirdStone");
shopButton("buy-armor", "buy-brute", "ブルートアーマー");
primary.add(new Option("BirdStone"));
primary.add(new Option("M4A1"));
primary.add(new Option("Quarten"));
primary.add(new Option(guns[SMG]));
primary.add(new Option(guns[BORIIIK]));
const primaryGuns = [0, 1, 4, 5, 6, SMG, BORIIIK]; // 選択欄の順番と武器番号の対応
const shopWeapons = [
  { gun: 2, id: "buy-pistol" },
  { gun: 3, id: "buy-deagle" },
  { gun: 0, id: "buy-ak" },
  { gun: 1, id: "buy-awp" },
  { gun: 4, id: "buy-birdstone" },
  { gun: 5, id: "buy-m4" },
  { gun: 6, id: "buy-quarten" },
  { gun: SMG, id: "buy-smg" },
  { gun: BORIIIK, id: "buy-boriiik" },
];
shopButton("buy-deagle", "buy-smg", guns[SMG]);
shopButton("buy-ak", "buy-m4", "M4A1");
shopButton("buy-ak", "buy-quarten", "Quarten");
shopButton("buy-awp", "buy-boriiik", guns[BORIIIK]);
nadeNames.forEach((name, type) => shopButton("buy-brute", "buy-nade" + type, name));
shopButton("buy-brute", "buy-crack", "クラックアーマー");
// 購入画面を「武器」「アーマー」「投げもの」に分けて並べ直す
const shopGroups: [string, string[]][] = [
  ["武器", ["buy-pistol", "buy-deagle", "buy-smg", "buy-birdstone", "buy-m4", "buy-ak", "buy-quarten", "buy-boriiik", "buy-awp"]],
  ["アーマー", ["buy-armor", "buy-brute", "buy-crack"]],
  ["投げもの（1ラウンドに1つ購入）", nadeNames.map((_, type) => "buy-nade" + type)],
];
const shopRoot = document.createElement("div");
shopRoot.style.cssText = "grid-column:1/-1;width:100%;display:flex;flex-direction:column;gap:10px";
el("buy-pistol").before(shopRoot);
for (const [title, ids] of shopGroups) {
  const section = document.createElement("section"),
    heading = document.createElement("h3"),
    items = document.createElement("div");
  heading.textContent = title;
  heading.style.cssText = "margin:0 0 4px;font-size:14px;text-align:left";
  items.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px";
  items.append(...ids.map(el));
  section.append(heading, items);
  shopRoot.append(section);
}
// DMで持つ投げもの
const nadeSelect = document.createElement("select");
nadeSelect.setAttribute("aria-label", "DMの投げもの");
for (const name of nadeNames) nadeSelect.add(new Option("投げもの: " + name));
nadeSelect.selectedIndex = s.nade;
side.after(nadeSelect);
nadeSelect.onchange = () => (s.nade = nadeSelect.selectedIndex);
const money = new Intl.NumberFormat("en-US");
const dollars = (amount: number) => "$" + money.format(amount);
function loadLabel(a: typeof p) {
  return a.team === p.team ? findLoad(a.loadId)?.name ?? "制限なし" : "";
}
const shopRows = Array.from({ length: 4 }, () => {
  const row = document.createElement("div");
  const cells = Array.from({ length: 3 }, () => document.createElement("span"));
  row.append(...cells);
  el("shopTeam").append(row);
  return { row, cells };
});
function refreshShopTeam() {
  let i = 0;
  for (const a of actors) {
    if (a.id >= s.count || a === p || a.team !== p.team) continue;
    const { row, cells } = shopRows[i++];
    if (row.hidden) row.hidden = false;
    const values = [names[a.id], loadLabel(a), dollars(a.cash)];
    cells.forEach((cell, index) => {
      if (cell.textContent !== values[index]) cell.textContent = values[index];
    });
  }
  for (; i < shopRows.length; i++) shopRows[i].row.hidden = true;
}
const canAfford = (price: number) => p.cash >= price || !!allyDonor(price);
const shortLabel = (price: number) => allyDonor(price) ? " 右クリックで味方が購入" : " 資金不足";
// 味方が代わりに買える項目は、ボタンを少し黄色がからせる
const allyStyle = document.createElement("style");
allyStyle.textContent = "button.shopItem.ally-buy { background-image: linear-gradient(rgba(255,210,40,.22), rgba(255,210,40,.22)) !important; border-color: rgba(255,210,40,.6) }";
document.head.append(allyStyle);
function markAllyBuy() {
  const items: [string, number][] = [
    ...shopWeapons.map((item): [string, number] => [item.id, weaponPrices[item.gun]]),
    ...nadePrices.map((price, type): [string, number] => ["buy-nade" + type, price]),
    ["buy-armor", armorPrice],
    ["buy-brute", bruteArmorPrice],
    ["buy-crack", crackArmorPrice],
  ];
  for (const [id, price] of items) {
    const button = el(id) as HTMLButtonElement;
    // 所持中・購入時間外などで押せないボタンは黄色にしない
    button.classList.toggle("ally-buy", !button.disabled && !!allyDonor(price));
  }
}
function refreshShop(message = "") {
  el("shopRound").textContent = String(s.round).padStart(2, "0");
  el("shopBalance").textContent = loadLabel(p) + " / 所持金 " + dollars(p.cash);
  refreshShopTeam();
  for (const [id, value] of [["buy-armor", 50], ["buy-brute", 100], ["buy-crack", 125]] as const)
    el(id).hidden = !loadAllows(p, "armor", value);
  el("shopStatus").textContent = message;
  for (const item of shopWeapons) {
    const price = weaponPrices[item.gun],
      owned = p.primaryGun === item.gun || p.sideGun === item.gun,
      button = el(item.id) as HTMLButtonElement;
    button.hidden = !loadAllows(p, "weapons", item.gun);
    button.disabled = !s.buyTicks || !canAfford(price) || owned;
    el(item.id + "-detail").textContent = owned
      ? dollars(price) + " 所持中"
      : p.cash < price
        ? dollars(price) + shortLabel(price)
        : dollars(price) + " 購入後 " + dollars(p.cash - price);
  }
  nadePrices.forEach((price, type) => {
    const button = el("buy-nade" + type) as HTMLButtonElement;
    button.hidden = !loadAllows(p, "nades", type);
    button.disabled = !s.buyTicks || !canAfford(price) || p.nade >= 0 || p.nadeBought;
    el("buy-nade" + type + "-detail").textContent = p.nade === type
      ? dollars(price) + " 所持中"
      : p.nadeBought
        ? "このラウンドは購入済み"
      : p.nade >= 0
        ? dollars(price) + " 投げもの所持中"
        : p.cash < price
          ? dollars(price) + shortLabel(price)
          : dollars(price) + " 購入後 " + dollars(p.cash - price);
  });
  for (const section of shopRoot.querySelectorAll("section"))
    section.hidden = !section.querySelector("button:not([hidden])");
  (el("buy-crack") as HTMLButtonElement).disabled =
    !s.buyTicks || !canAfford(crackArmorPrice) || p.armor >= 125;
  el("buy-crack-detail").textContent = p.armor >= 125
    ? dollars(crackArmorPrice) + " 装備済み (AR 125)"
    : p.cash < crackArmorPrice
      ? dollars(crackArmorPrice) + shortLabel(crackArmorPrice)
      : dollars(crackArmorPrice) + " AR 125 (購入後 " + dollars(p.cash - crackArmorPrice) + ")";
  const armorButton = el("buy-armor") as HTMLButtonElement;
  armorButton.disabled = !s.buyTicks || !canAfford(armorPrice) || p.armor >= 50;
  (el("buy-brute") as HTMLButtonElement).disabled =
    !s.buyTicks || !canAfford(bruteArmorPrice) || p.armor >= 100;
  el("buy-brute-detail").textContent = p.armor >= 100
    ? dollars(bruteArmorPrice) + " 装備済み (AR 100)"
    : p.cash < bruteArmorPrice
      ? dollars(bruteArmorPrice) + shortLabel(bruteArmorPrice)
      : dollars(bruteArmorPrice) + " AR 100 (購入後 " + dollars(p.cash - bruteArmorPrice) + ")";
  el("buy-armor-detail").textContent = p.armor >= 50
    ? dollars(armorPrice) + " 装備済み (AR " + p.armor + ")"
    : p.cash < armorPrice
      ? dollars(armorPrice) + shortLabel(armorPrice)
      : dollars(armorPrice) + " AR 50 (購入後 " + dollars(p.cash - armorPrice) + ")";
  markAllyBuy();
}
nadeNames.forEach((name, type) => {
  el("buy-nade" + type).onclick = () =>
    online ? online.queue(30 + type) : refreshShop(buyNade(type) ? name + " を購入しました" : "購入できません");
});
for (const item of shopWeapons)
  el(item.id).onclick = () =>
    online ? online.queue(20 + item.gun) : refreshShop(buyWeapon(item.gun) ? guns[item.gun] + " を購入しました" : "購入できません");
el("buy-crack").onclick = () =>
  online ? online.queue(42) : refreshShop(buyCrackArmor() ? "クラックアーマーを購入しました" : "購入できません");
el("buy-brute").onclick = () =>
  online ? online.queue(41) : refreshShop(buyBruteArmor() ? "ブルートアーマーを購入しました" : "購入できません");
el("buy-armor").onclick = () =>
  online ? online.queue(40) : refreshShop(buyArmor() ? "アーマーを購入しました" : "購入できません");
// 右クリック：お金がある味方に代わりに買ってもらう
// code は左クリックの購入で送る番号と同じ。オンラインは +100 で代理購入になる
function onAllyBuy(id: string, code: number, price: number, name: string, buy: () => boolean) {
  el(id).oncontextmenu = event => {
    event.preventDefault();
    if (online) return online.queue(100 + code);
    const donor = buyByAlly(price, buy);
    refreshShop(donor ? names[donor.id] + " が" + name + "を買ってくれました" : "味方に代理購入してもらえません");
  };
}
for (const item of shopWeapons)
  onAllyBuy(item.id, 20 + item.gun, weaponPrices[item.gun], guns[item.gun], () => buyWeapon(item.gun));
nadeNames.forEach((name, type) => onAllyBuy("buy-nade" + type, 30 + type, nadePrices[type], name, () => buyNade(type)));
onAllyBuy("buy-armor", 40, armorPrice, "アーマー", buyArmor);
onAllyBuy("buy-brute", 41, bruteArmorPrice, "ブルートアーマー", buyBruteArmor);
onAllyBuy("buy-crack", 42, crackArmorPrice, "クラックアーマー", buyCrackArmor);
const moveKeys = [
  "KeyW", "KeyA", "KeyS", "KeyD",
  "Space", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
];
// 購入パネルの開閉では、押しっぱなしの移動キーを引き継ぐ
function resetInput() {
  mapOpen = false;
  statsOpen = false;
  pinDrag = null;
  aimPin = null;
  if (online) online.mask = 0;
  const held = shop ? [...input.keys].filter((k) => moveKeys.includes(k)) : [];
  clear();
  for (const k of held) input.keys.add(k);
}
// 5キーの試合スタッツ表示
let statsOpen = false;
function toggleStats() {
  statsOpen = !statsOpen;
  if (statsOpen) {
    mapOpen = false;
    pinDrag = null;
    aimPin = null;
  }
}
// Mキーの全体マップ。カーソルはワールド座標で持つ
let mapOpen = false,
  cursorX = 0,
  cursorZ = 0,
  pinDrag: { x: number; y: number } | null = null;
// 通常画面でホイールを押した時の、照準の先の地点
let aimPin: { x: number; y: number; z: number } | null = null;
let selectedLayer = 0;
const layeredMap = mapId === "egypt" || mapId === "okinawa";
const layerName = (layer: number) => layer < 0 ? "地下" : layer > 0 ? "ベランダ" : "地上";
const switchLayer = () => {
  if (layeredMap && pinDrag === null) selectedLayer = selectedLayer ? 0 : mapId === "egypt" ? -1 : 1;
};
function aimPoint() {
  const v = viewActor(),
    eye = v.y + v.eye,
    dx = Math.sin(v.yaw) * Math.cos(v.pitch),
    dy = Math.sin(v.pitch),
    dz = -Math.cos(v.yaw) * Math.cos(v.pitch);
  // 壁・段差、地面、最大60mのうち一番手前
  const t = Math.min(
    trace(v.x, eye, v.z, dx, dy, dz),
    mapId !== "egypt" && dy < 0 ? -eye / dy : Infinity,
    60,
  );
  // 壁の境界は手前の階・通路に含める。
  const near = Math.max(0, t - 0.01);
  return { x: v.x + dx * near, y: eye + dy * near, z: v.z + dz * near };
}
const pinThreshold = 30,
  pinColors: Record<MapPingKind, string> = { go: "#38d9ff", alert: "#ff3b3b", crouch: "#ffc252" };
const pinLabels = { go: "↑ 行け", alert: "↓ 警戒", crouch: "→ しゃがめ" };
function dragKind(): MapPingKind | null {
  if (!pinDrag) return null;
  const { x, y } = pinDrag;
  if (x >= pinThreshold && x > Math.abs(y)) return "crouch";
  return y <= -pinThreshold ? "go" : y >= pinThreshold ? "alert" : null;
}
const pinHint = (kind: MapPingKind | null) => kind ? pinLabels[kind] + "ピン" : "↑ 行け　→ しゃがめ　↓ 警戒";
const bigMap = () => {
  const size = Math.min(hud.width, hud.height) * 0.76;
  return {
    size,
    k: size * mk / 144,
    left: (hud.width - size) / 2,
    top: (hud.height - size) / 2,
  };
};
function toggleMap() {
  mapOpen = !mapOpen;
  pinDrag = null;
  aimPin = null;
  if (!mapOpen) return;
  statsOpen = false;
  const viewer = viewActor();
  selectedLayer = mapLayer(viewer);
  cursorX = viewer.x;
  cursorZ = viewer.z;
  input.held = input.shot = input.zoom = false;
}
function mapMouse(dx: number, dy: number) {
  if (pinDrag !== null) {
    pinDrag.x += dx;
    pinDrag.y += dy;
    return;
  }
  const { k } = bigMap();
  cursorX = Math.max(-mapSize / 2, Math.min(mapSize / 2, cursorX + dx / k));
  cursorZ = Math.max(-mapSize / 2, Math.min(mapSize / 2, cursorZ + dy / k));
}
function releasePin() {
  const kind = dragKind();
  const at = aimPin ?? { x: cursorX, z: cursorZ, y: mapFloor(cursorX, cursorZ, selectedLayer) };
  if (kind && at.y !== undefined) {
    const pin = addMapPing(kind, at.x, at.z, at.y);
    if (pin) online?.sendPing(pin);
  }
  pinDrag = null;
  aimPin = null;
}
function drawPin(kind: MapPingKind, x: number, y: number, r: number) {
  c.fillStyle = pinColors[kind];
  c.strokeStyle = white;
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x - r, y - r * 1.6);
  c.lineTo(x, y - r * 2.6);
  c.lineTo(x + r, y - r * 1.6);
  c.closePath();
  c.fill();
  c.stroke();
}
function pinOpacity(x: number, y: number) {
  const center = Math.hypot(x - hud.width / 2, y - hud.height / 2) / Math.min(hud.width, hud.height);
  return 0.23 + 0.77 * Math.min(1, Math.max(0, (center - 0.04) / 0.13));
}
function drawPins(originX: number, originY: number, k: number, r: number, layer = mapLayer(viewActor())) {
  for (const pin of mapPings) {
    if (pin.team !== p.team || pin.until <= s.tick || mapLayer(pin) !== layer) continue;
    const x = originX + pin.x * k, y = originY + pin.z * k;
    c.save();
    c.globalAlpha *= Math.max(0.5, pinOpacity(x, y));
    drawPin(pin.kind, x, y, r);
    c.restore();
  }
}
// ゲーム画面上のピン。画面外や背後の時は端に寄せて方向を示す
function drawWorldPins() {
  const v = viewActor(),
    w = hud.width,
    h = hud.height,
    fov = visionFov(s.zoom),
    focal = h / 2 / Math.tan((fov * Math.PI) / 360),
    sy = Math.sin(v.yaw),
    cy = Math.cos(v.yaw),
    sp = Math.sin(v.pitch),
    cp = Math.cos(v.pitch),
    margin = 36;
  for (const pin of mapPings) {
    if (pin.team !== p.team || pin.until <= s.tick) continue;
    // 学校では、別の階のピンも実際にある方向に出す
    const at = near(v, pin), py = at.y,
      dx = at.x - v.x,
      dy = py - (v.y + v.eye),
      dz = at.z - v.z,
      depth = dx * sy * cp + dy * sp - dz * cy * cp,
      right = dx * cy + dz * sy,
      up = -dx * sy * sp + dy * cp + dz * cy * sp;
    let x = w / 2 + (right * focal) / Math.max(depth, 0.1),
      y = h / 2 - (up * focal) / Math.max(depth, 0.1);
    if (depth <= 0.1) {
      x = right < 0 ? margin : w - margin;
      y = h / 2;
    }
    x = Math.max(margin, Math.min(w - margin, x));
    y = Math.max(margin + 30, Math.min(h - 110, y));
    c.save();
    c.globalAlpha = pinOpacity(x, y);
    drawPin(pin.kind, x, y, 9);
    text(
      pinLabels[pin.kind].slice(2) + " " +
        (mapLayer(pin) !== mapLayer(v) ? layerName(mapLayer(pin)) + " " : "") +
        Math.round(Math.hypot(dx, dy, dz)) + "m",
      x, y + 17, pinColors[pin.kind], small, "center",
    );
    c.restore();
  }
}
function drawBigMap() {
  const { size, k, left, top } = bigMap(),
    cx = left + size / 2,
    cy = top + size / 2,
    now = s.tick * dt;
  drawMap(left, top, size, selectedLayer);
  if (layeredMap) {
    text(layerName(selectedLayer) + " ホイール上下・中クリックで階を切替", cx, top - 11, gold, small, "center");
  }

  // 味方（自分以外の生存メンバー）
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (a === p || a.hp <= 0 || a.team !== p.team || mapLayer(a) !== selectedLayer) continue;
    c.fillStyle = "#4fd8ff";
    c.fillRect(cx + a.x * k - 4, cy + a.z * k - 4, 8, 8);
  }

  // 索敵中の敵・直前に見えた位置（残像）
  const sightings = enemySightings[p.team];
  if (sightings) {
    c.fillStyle = "#ff4b4b";
    for (let i = 0; i < s.count; i++) {
      if (actors[i].team === p.team || actors[i].hp <= 0) continue;
      const sighting = sightings[i];
      if (mapLayer(sighting) !== selectedLayer) continue;
      if (sighting.visible) {
        c.globalAlpha = 1;
        c.fillRect(cx + sighting.x * k - 4.5, cy + sighting.z * k - 4.5, 9, 9);
      } else {
        const alpha = sightingOpacity(sighting.lostAt, now);
        if (!alpha) continue;
        c.globalAlpha = alpha;
        c.beginPath();
        c.arc(cx + sighting.x * k, cy + sighting.z * k, 4, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  // 自分
  if (p.hp > 0 && mapLayer(p) === selectedLayer) {
    c.fillStyle = white;
    c.fillRect(cx + p.x * k - 5, cy + p.z * k - 5, 10, 10);
  }

  drawPins(cx, cy, k, 8, selectedLayer);
  const x = cx + cursorX * k,
    y = cy + cursorZ * k;
  const valid = mapFloor(cursorX, cursorZ, selectedLayer) !== undefined;
  c.strokeStyle = valid ? gold : "#ff6868";
  if (!valid) text("この階には設置できません", x, y + 29, "#ff9999", small, "center");
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, 9, 0, Math.PI * 2);
  c.moveTo(x - 14, y);
  c.lineTo(x + 14, y);
  c.moveTo(x, y - 14);
  c.lineTo(x, y + 14);
  c.stroke();
  if (pinDrag !== null) {
    const kind = dragKind();
    text(
      pinHint(kind),
      x, y - 22, kind ? pinColors[kind] : white, small, "center",
    );
  }
  text("左クリックを押したまま ↑ 行け／→ しゃがめ／↓ 警戒　M：閉じる",
    cx, top + size + 22, white, small, "center");
}
function formatKd(kills: number, deaths: number) {
  return deaths === 0 ? kills.toFixed(2) : (kills / deaths).toFixed(2);
}
function formatWeapon(a: (typeof actors)[number]) {
  const active = a.knifeEquipped ? "KNIFE" : guns[a.gun];
  const extras: string[] = [];
  if (a.primaryGun >= 0 && a.primaryGun !== a.gun) extras.push(guns[a.primaryGun]);
  if (a.sideGun >= 0 && a.sideGun !== a.gun && !(a.primaryGun < 0 && a.sideGun === 2)) {
    extras.push(guns[a.sideGun]);
  }
  return extras.length ? `${active} (${extras.join("/")})` : active;
}
function drawTeamTable(
  title: string,
  accent: string,
  rows: (typeof actors)[number][],
  left: number,
  top: number,
  width: number,
  isAlly: boolean,
) {
  const rowH = s.bomb ? 52 : 38,
    headerH = 34,
    height = headerH + Math.max(1, rows.length) * rowH + 10;
  c.fillStyle = "#07161ee8";
  c.fillRect(left, top, width, height);
  c.strokeStyle = accent;
  c.lineWidth = 2;
  c.strokeRect(left, top, width, height);

  text(title, left + 14, top + 22, accent, small, "left");
  const colK = left + width * (s.bomb ? 0.34 : 0.44),
    colD = left + width * (s.bomb ? 0.44 : 0.54),
    colKd = left + width * (s.bomb ? 0.56 : 0.66),
    colAdr = left + width * (s.bomb ? 0.70 : 0.79),
    right = left + width - 14;

  text("K", colK, top + 22, "#b8cbd4", small, "center");
  text("D", colD, top + 22, "#b8cbd4", small, "center");
  text("K/D", colKd, top + 22, "#b8cbd4", small, "center");
  text("ADR", colAdr, top + 22, "#b8cbd4", small, "center");
  if (s.bomb) text(isAlly ? "所持金" : "開始時残高", right, top + 22, "#b8cbd4", small, "right");
  else if (isAlly) text("武器", right, top + 22, "#b8cbd4", small, "right");

  c.strokeStyle = "#ffffff24";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(left + 10, top + headerH);
  c.lineTo(left + width - 10, top + headerH);
  c.stroke();

  rows.forEach((a, idx) => {
    const y = top + headerH + idx * rowH;
    if (a === p) {
      c.fillStyle = "#ffc25222";
      c.fillRect(left + 4, y + 2, width - 8, rowH - 4);
    }
    const alive = a.hp > 0;
    const label = a === p ? "YOU" : names[a.id];
    const nameColor = a === p ? gold : alive ? white : "#85959e";
    text(label, left + 14, y + 24, nameColor, small, "left");
    if (s.bomb && a.id === s.carrier) {
      text("C4", left + 14 + Math.min(95, c.measureText(label).width + 8), y + 24, gold, small, "left");
    }
    text(String(a.kills), colK, y + 24, alive ? white : "#9cb0ba", small, "center");
    text(String(a.deaths), colD, y + 24, alive ? white : "#9cb0ba", small, "center");
    text(formatKd(a.kills, a.deaths), colKd, y + 24, alive ? white : "#9cb0ba", small, "center");
    text(adr(a).toFixed(1), colAdr, y + 24, alive ? gold : "#cfa556", small, "center");
    if (s.bomb) {
      const cash = isAlly ? a.cash : a.roundStartCash;
      text(cash === null ? "—" : dollars(cash), right, y + 24, gold, small, "right");
      if (isAlly) {
        text(loadLabel(a), left + 14, y + 43, "#9cdbea", "bold 13px Arial");
        text(formatWeapon(a), right, y + 43, "#a4dfbf", "bold 13px Arial", "right");
      }
      c.fillStyle = "#ffffff18";
      c.fillRect(left + 10, y + rowH - 1, width - 20, 1);
    } else if (isAlly) {
      text(formatWeapon(a), right, y + 24, alive ? "#7dffb3" : "#7fa38e", small, "right");
    }
  });
}
function sortByKills(list: (typeof actors)[number][]) {
  return [...list].sort((a, b) => {
    if (b.kills !== a.kills) return b.kills - a.kills;
    const adrDiff = adr(b) - adr(a);
    if (Math.abs(adrDiff) > 1e-6) return adrDiff;
    const kdA = a.deaths === 0 ? a.kills : a.kills / a.deaths;
    const kdB = b.deaths === 0 ? b.kills : b.kills / b.deaths;
    if (kdB !== kdA) return kdB - kdA;
    return a.id - b.id;
  });
}
function drawStatsOverlay() {
  const scale = s.bomb ? Math.min(1, hud.width / 880, hud.height / 440) : 1;
  const w = hud.width / scale,
    h = hud.height / scale;
  c.save();
  c.scale(scale, scale);
  c.fillStyle = "#040d139c";
  c.fillRect(0, 0, w, h);

  const allies = sortByKills(actors.slice(0, s.count).filter((a) => a.team === p.team));
  const enemies = sortByKills(actors.slice(0, s.count).filter((a) => a.team !== p.team));
  const panelW = Math.min(540, (w - 84) / 2),
    gap = 24,
    totalW = panelW * 2 + gap,
    startX = (w - totalW) / 2,
    startY = s.bomb ? Math.max(75, Math.min(h - 354, h / 2 - 135)) : Math.max(96, h * 0.22);

  text(
    s.bomb ? `MATCH STATS  ·  ROUND ${s.round}` : "MATCH STATS  ·  DEATHMATCH",
    w / 2,
    startY - 34,
    gold,
    large,
    "center",
  );
  text(
    s.bomb
      ? `T ${s.t}  —  ${s.ct} CT`
      : "ADRは1分あたりの平均与ダメージを表示",
    w / 2,
    startY - 10,
    "#c8dae2",
    small,
    "center",
  );

  const allyLabel = s.bomb
    ? `味方 (${p.team === 1 ? "T" : "CT"})`
    : "味方";
  const enemyLabel = s.bomb
    ? `敵 (${p.team === 1 ? "CT" : "T"})`
    : "敵";

  drawTeamTable(allyLabel, "#4fd8ff", allies, startX, startY, panelW, true);
  drawTeamTable(enemyLabel, "#ff6b6b", enemies, startX + panelW + gap, startY, panelW, false);

  text("5：スタッツを閉じる", w / 2, h - 32, white, small, "center");
  c.restore();
}
// タイトルのマップ選択。地形は起動時に作るので、切り替えたら読み込み直す
const mapSelect = document.createElement("select");
mapSelect.setAttribute("aria-label", "マップ");
for (const [id, name] of Object.entries(mapNames))
  mapSelect.add(new Option("マップ: " + name, id, id === mapId, id === mapId));
el("play").before(mapSelect);
mapSelect.onchange = () => {
  try {
    localStorage.setItem(mapStorageKey, mapSelect.value);
    leavingOnPurpose = true;
    location.reload();
  } catch {
    mapSelect.value = mapId; // 保存できない環境では切り替えられない
  }
};
// ミニマップの1mあたりのピクセル数（44mのマップで3）
const mk = 132 / mapSize;
const shopOpen = () => !running && !shopPanel.hidden;
const chat = initChat({
  sendOnline: (text, channel) => online?.sendChat(text, channel),
  toxic: toxicEnabled,
  // 敵の「come to 〜」：そのボットは次のラウンド、宣言した場所へ来る
  onChallenge: (id, place) => {
    const point = place === "Mid"
      ? {
          x: (mapInfo.tSpawn.x + mapInfo.ctSpawn.x) / 2,
          z: (mapInfo.tSpawn.z + mapInfo.ctSpawn.z) / 2,
        }
      : mapInfo.sites[place === "A" ? 0 : 1];
    s.challenge = { id, x: point.x, z: point.z, round: s.round + 1, until: 0 };
  },
  canOpen: () => (!online || online.live) && started && (running || shopOpen()),
  // 入力を始めたら、押しっぱなしの操作を止める
  onOpen: () => {
    if (online) online.mask = 0;
    input.keys.clear();
    input.taps.clear();
    input.held = input.shot = false;
  },
});
if (room) requestOnline(() => enter(room));
else if (new URLSearchParams(location.search).get("lobby") === "oneTap") {
  selectMode(true);
  requestOnline(lobby);
}
function updateChat() {
  chat.update({
    selfId: p.id,
    bomb: s.bomb,
    round: s.round,
    winner: s.winner,
    matchWinner: s.matchWinner,
    players: actors.slice(0, s.count).map((a, id) => ({
      id, name: names[id], team: a.team, hp: a.hp,
    })),
    awp: p.gun === 1 && !p.knifeEquipped,
    kills: s.kills,
    lastAllyKiller: s.lastAllyKiller,
  });
}
function pause(buy: boolean) {
  shop = buy && s.bomb && s.buyTicks > 0 && !s.matchWinner;
  backgroundSimulation = shop;
  resetInput();
  document.exitPointerLock();
}
function handleCancelMatch() {
  if (!match || !match.canCancel()) return;
  running = shop = backgroundSimulation = false;
  resetInput();
  chat.reset();
  scope.style.display = "none";
  c.clearRect(0, 0, hud.width, hud.height);
  if (document.pointerLockElement) document.exitPointerLock();
  menu.hidden = false;
  options(false);
  try {
    showResult(match.cancel());
    void rankHistory?.clear();
  } catch {
    saveError();
  }
}
// Ctrl+W は keydown が届く前に処理されることがある。全画面のプレイ中だけ W を要求する。
type KeyboardLock = { lock(keys: string[]): Promise<void>; unlock(): void };
let shortcutLock: (() => void) | undefined;
function releaseShortcutLock() {
  shortcutLock?.();
  shortcutLock = undefined;
}
function syncShortcutLock() {
  if (!document.fullscreenElement || (!running && !shopOpen())) {
    releaseShortcutLock();
    return;
  }
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
  if (shortcutLock || !keyboard?.lock || !action("KeyW")) return;
  const unlock = () => keyboard.unlock();
  shortcutLock = unlock;
  keyboard.lock(["KeyW"]).catch(() => {
    // 未対応・許可拒否時にも C でしゃがめる。
    if (shortcutLock === unlock) shortcutLock = undefined;
  });
}
document.addEventListener("fullscreenchange", syncShortcutLock);
// 全画面でない時や未対応ブラウザでは Ctrl+W を止められないので、閉じる前に確認を出す
let leavingOnPurpose = false;
window.addEventListener("beforeunload", (e) => {
  if (!started || resultOpen || match?.finished || leavingOnPurpose) return;
  e.preventDefault();
  e.returnValue = "";
});
const preflight = el("preflight");
const progress = el("loadProgress") as HTMLProgressElement;
preflight.hidden = true;
let preparing = false, prepared = false, attempt = 0;
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

async function prepareMatch(active: () => boolean) {
  const equipment = equipmentFor(!!online || s.bomb, ranked ? actors.slice(0, s.count) : undefined);
  function step(label: string, value: number) {
    if (!active()) return;
    progress.value = Math.round(value);
    el("loadStep").textContent = mapNames[mapId] + "　" + label + "　" + progress.value + "%";
  }
  async function optional(work: (current: () => boolean) => Promise<void>) {
    let pending = true;
    let timer: number | undefined;
    try {
      await Promise.race([work(() => pending && active()), new Promise<void>((_, reject) => {
        timer = window.setTimeout(() => reject(Error("Preparation timed out")), 8000);
      })]);
    } catch (err) {
      console.warn("事前ロードを一部省略します", err);
    } finally {
      pending = false;
      clearTimeout(timer);
    }
  }
  step("地形・当たり判定", 10);
  await nextFrame();
  if (!online) await optional(async current => {
    let fraction = 0;
    while (current() && fraction < 1) {
      fraction = prepareTactics(6, equipment.bomb);
      step("ボットの経路", 12 + fraction * 23);
      await nextFrame();
    }
  });
  if (!active()) return;
  step("音声", 35);
  await optional(current => prepareAudio(equipment, part => {
    if (current()) step("音声", 35 + part * 35);
  }));
  if (!active()) return;
  step("装備・シェーダー", 75);
  await nextFrame();
  if (!active()) return;
  await optional(current => warmView(equipment, current));
  if (!active()) return;
  step("描画の準備", 95);
  await optional(async current => {
    draw(false, 0);
    await nextFrame();
    if (current()) draw(false, 0);
  });
  step("準備完了", 100);
  await nextFrame();
}

document.addEventListener("pointerlockchange", async () => {
  const token = ++attempt;
  preparing = false;
  preflight.hidden = true;
  running = document.pointerLockElement === document.body;
  resetInput();
  menu.hidden = running;
  music(!running);
  if (resultOpen || (online && !online.load) || (ranked && (!match || match.finished || p.loadId === ""))) {
    if (running) document.exitPointerLock();
    return;
  }
  if (running) {
    backgroundSimulation = false;
    shopPanel.hidden = true;
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    const first = primaryGuns[primary.selectedIndex],
      second = side.selectedIndex + 2;
    const replace = first !== s.primary || second !== s.side;
    if (!online && (!started || changed)) {
      s.primary = first;
      s.side = second;
      recorder = new Recorder(bomb ? "爆破" : "デスマッチ");
      start(bomb, team);
      recorder.capture();
      chat.reset();
      started = true;
      prepared = false;
      changed = false;
    } else if (!online && !s.bomb && replace) {
      s.primary = first;
      s.side = second;
      p.primaryGun = first;
      p.sideGun = second;
      p.gun = first;
      p.reload = p.bloom = s.zoom = 0;
      p.cool = 32;
    }
    shop = false;
    if (!prepared && !online?.ready) {
      const active = () => token === attempt && preparing && document.pointerLockElement === document.body;
      running = false;
      preparing = true;
      preflight.hidden = false;
      try {
        await prepareMatch(active);
      } catch (err) {
        console.warn("通常起動に切り替えます", err);
      }
      if (!active()) return;
      preparing = false;
      prepared = true;
      preflight.hidden = true;
      running = true;
      resetInput();
    }
    if (online) {
      online.deploy();
      el("ready").textContent = "戦闘に戻る";
      started = true;
    }
    last = performance.now();
    acc = 0;
  } else {
    scope.style.display = "none";
    c.clearRect(0, 0, hud.width, hud.height);
    if (shop && s.bomb) {
      home.hidden = el("rankPanel").hidden = true;
      settings.hidden = true;
      shopPanel.hidden = false;
      refreshShop();
    } else {
      shopPanel.hidden = true;
      if (ranked) {
        checkpoint();
        showReady(true, !!match?.canCancel(), handleCancelMatch);
        options(false);
      } else {
        choose(s.bomb, p.team);
        options(!online);
      }
      shop = false;
    }
  }
  syncShortcutLock();
});
window.addEventListener("blur", () => {
  if (running) pause(false);
  else input.keys.clear();
});
const pulses = new Set<string>();
function press(code: string, event: Event) {
  if (code === "Mouse1") {
    if (mapOpen) switchLayer();
    else {
      aimPin = aimPoint();
      pinDrag = { x: 0, y: 0 };
    }
    return;
  }
  const received = latency ? performance.now() : 0;
  if (!p.hp && !s.bomb) {
    const choice = action(code, true);
    if (choice) {
      const i = Number(choice.slice(5)) - 1;
      if (isPrimary(i)) {
        s.primary = i;
        primary.selectedIndex = primaryGuns.indexOf(i);
      }
      else {
        s.side = i;
        side.selectedIndex = i - 2;
      }
      return;
    }
  }
  const key = action(code);
  if (!key) return;
  // マップ表示中は、クリックはピン操作にして射撃やズームをしない
  if (mapOpen && key.startsWith("Mouse")) {
    if (key === "Mouse0") pinDrag = { x: 0, y: 0 };
    return;
  }
  input.keys.add(key);
  const moving = ["KeyW", "KeyA", "KeyS", "KeyD"].includes(key);
  if (moving) input.taps.add(key);
  if (p.hp && !s.end && (moving || key === "Space"))
    latency?.receive(code, key, event.timeStamp, received);
  switch (key) {
    case "Mouse0":
      input.held = input.shot = true;
      break;
    case "Mouse2":
      input.zoom = true;
      break;
    case "WheelUp":
    case "WheelDown":
      input.slot = isPrimary(p.gun) ? 2 : 1;
      break;
    case "Digit1":
      input.slot = 1;
      break;
    case "Digit2":
      input.slot = 2;
      break;
    case "Digit3":
      input.slot = 3;
      break;
    case "Digit4":
      input.slot = 4;
      break;
    case "Space":
      requestJump(latency ? received : performance.now());
      break;
    case "KeyR":
      input.reload = true;
      break;
    case "KeyF":
      input.pickup = true;
      break;
    case "KeyL":
      if (mapId === "school") input.toggleLight = true;
      break;
    case "KeyG":
      input.drop = true;
      break;
    case "KeyB":
      // 爆破モードでは、スポーンから離れていると開かない
      if (!s.bomb || inBuyZone(p)) pause(true);
      break;
    case "KeyP":
      pause(false);
      break;
  }
  online?.sample(event.timeStamp);
}
function release(code: string) {
  if (code === "Mouse1") {
    if (aimPin) releasePin();
    return;
  }
  const key = action(code);
  if (key === "Mouse0" && mapOpen && pinDrag !== null) releasePin();
  input.keys.delete(key);
  if (key === "Mouse0") input.held = false;
}
function active(e: Event) {
  return (
    running &&
    document.pointerLockElement === document.body &&
    !(
      e.target instanceof Element &&
      e.target.closest("input,textarea,select,[contenteditable=true]")
    )
  );
}
document.addEventListener("keydown", (e) => {
  if (shopOpen()) {
    const key = action(e.code);
    if (key === "KeyB" || moveKeys.includes(key)) {
      // Space でフォーカス中の購入ボタンが押されるのを防ぐ
      e.preventDefault();
      if (e.repeat) return;
      if (key === "KeyB") lockGame();
      else press(e.code, e);
      return;
    }
  }
  if (!running) {
    if (!resultOpen && e.code === "Escape" && el("lobby").hidden) options(false);
    return;
  }
  if (!active(e)) return;
  e.preventDefault();
  if (!e.repeat) {
    if (e.code === "Escape") pause(false);
    else if (e.code === "Digit5" || action(e.code) === "Digit5") toggleStats();
    else if (action(e.code) === "KeyM") toggleMap();
    else press(e.code, e);
  }
});
document.addEventListener("keyup", (e) => {
  if (active(e) || shopOpen()) {
    e.preventDefault();
    release(e.code);
  }
});
document.addEventListener(
  "onpointerrawupdate" in window ? "pointerrawupdate" : "mousemove",
  (e) => {
    if (running) {
      const m = e as MouseEvent;
      // ピン操作中は視点を動かさない
      if (mapOpen || aimPin) mapMouse(m.movementX, m.movementY);
      else mouse(m.movementX, m.movementY);
    }
  },
);
document.addEventListener("mousedown", (e) => {
  if (active(e)) {
    e.preventDefault();
    press("Mouse" + e.button, e);
  }
});
document.addEventListener("mouseup", (e) => {
  if (running) release("Mouse" + e.button);
});
for (const name of ["contextmenu", "auxclick"])
  document.addEventListener(name, (e) => {
    if (active(e)) e.preventDefault();
  });
let lastWheel = -Infinity;
document.addEventListener(
  "wheel",
  (e) => {
    if (!active(e)) return;
    e.preventDefault();
    if (aimPin || !e.deltaY || e.timeStamp - lastWheel < 125) return;
    lastWheel = e.timeStamp;
    if (mapOpen && layeredMap) {
      if (pinDrag === null) selectedLayer = mapId === "egypt" ? (e.deltaY > 0 ? -1 : 0) : (e.deltaY < 0 ? 1 : 0);
      return;
    }
    const code = e.deltaY < 0 ? "WheelUp" : "WheelDown";
    press(code, e);
    pulses.add(code);
  },
  { passive: false },
);
const nums = Array.from({ length: 5000 }, (_, i) => String(i)),
  clock = nums.map(
    (_, i) => Math.floor(i / 60) + ":" + String(i % 60).padStart(2, "0"),
  );
const carriers = names.map((n) => "C4 " + n),
  scores = nums.map((n) => n + " KILLS"),
  rates = nums.map((n) => n + " FPS"),
  ticks = nums.map((n) => n + " TICK");
let fps = 0,
  tps = 0,
  count = 0,
  base = performance.now(),
  steps = 0;
const gold = "#ffc252",
  white = "#ffffff",
  small = "bold 14px Arial",
  large = "bold 26px Arial";
function text(
  str: string,
  x: number,
  y: number,
  color = white,
  font = small,
  align: CanvasTextAlign = "left",
) {
  c.font = font;
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(str, x, y);
}
const map = document.createElement("canvas");
map.width = map.height = 144;
const plan = map.getContext("2d")!;
plan.fillStyle = "#09161dc9";
plan.fillRect(0, 0, 144, 144);
// 建物は灰色、高い遮蔽物は青緑、低い箱は茶色
for (const b of walls) {
  plan.fillStyle = b.h >= 4 ? "#7d8c91" : b.h >= 3 ? "#527379" : "#a9713d";
  plan.fillRect(
    72 + (b.x - b.w / 2) * mk,
    72 + (b.z - b.d / 2) * mk,
    b.w * mk,
    b.d * mk,
  );
}
function drawMap(left: number, top: number, size: number, layer = mapLayer(viewActor())) {
  c.drawImage(map, left, top, size, size);
  c.save();
  c.translate(left + size / 2, top + size / 2);
  c.scale(size / 144, size / 144);
  c.textAlign = "center";
  c.textBaseline = "middle";
  const below = layer < 0;
  if (layer > 0) {
    c.fillStyle = "#09161de8";
    c.fillRect(-72, -72, 144, 144);
    c.fillStyle = "#527379";
    for (const [x, z, w, d] of upperDecks) c.fillRect((x - w / 2) * mk, (z - d / 2) * mk, w * mk, d * mk);
  }
  if (mapId === "egypt") {
    if (below) {
      c.fillStyle = "#09161de8";
      c.fillRect(-72, -72, 144, 144);
    }
    for (const room of below ? tunnelRooms : [midStairs]) {
      const [x0, x1, z0, z1] = room;
      c.fillStyle = room === midStairs ? "#e9b254" : "#527379";
      c.fillRect(x0 * mk, z0 * mk, (x1 - x0) * mk, (z1 - z0) * mk);
    }
  }
  plantSites(layer).forEach((site, i) => {
    if (layer > 0 || (below && i < 2) || (!below && mapId === "egypt" && i === 2)) return;
    const egyptB = mapId === "egypt" && i > 0;
    const fontSize = Math.min(egyptB ? 10 : 15, 20 * 144 / size);
    c.font = "bold " + fontSize + "px sans-serif";
    c.fillStyle = i === 0 ? "#ffb164" : "#78e3ee";
    c.fillText(mapId === "school" || mapId === "hospital" ? "ABC"[i] : i === 0 ? "A" : !egyptB ? "B" : i === 1 ? "B 地上" : "B 地下", site.x * mk, site.z * mk - (below && size > 144 ? 13 : 0));
  });
  // 学校の地図は上から 屋上・3階・2階・1階 の順
  if (mapId === "school") {
    c.font = "bold 8px sans-serif";
    c.fillStyle = "#ffffffcc";
    c.textAlign = "left";
    ["屋上", "3F", "2F", "1F"].forEach((label, i) => c.fillText(label, -64, (16 * i - 30) * mk));
  }
  c.restore();
}
function radar() {
  const x = 91 + p.x * mk,
    y = 118 + p.z * mk;
  drawMap(19, 46, 144);
  // The normal-sound hearing radius is half the minimap's 48-unit width.
  // Clip the translucent circle to the minimap viewport.
  c.save();
  c.beginPath();
  c.rect(19, 46, 144, 144);
  c.clip();
  c.globalAlpha = 0.18;
  c.fillStyle = white;
  c.beginPath();
  c.arc(x, y, 24 * mk, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = 0.48;
  c.strokeStyle = white;
  c.lineWidth = 1;
  c.stroke();

  // 味方（自分以外の生存メンバー）
  c.globalAlpha = 1;
  c.fillStyle = "#4fd8ff";
  for (let i = 0; i < s.count; i++) {
    const a = actors[i];
    if (a === p || a.hp <= 0 || a.team !== p.team || mapLayer(a) !== mapLayer(viewActor())) continue;
    c.fillRect(88.5 + a.x * mk, 115.5 + a.z * mk, 5, 5);
  }

  const sightings = enemySightings[p.team],
    now = s.tick * dt;
  if (sightings) {
    c.fillStyle = "#ff4b4b";
    for (let i = 0; i < s.count; i++) {
      if (actors[i].team === p.team || actors[i].hp <= 0) continue;
      const sighting = sightings[i];
      if (mapLayer(sighting) !== mapLayer(viewActor())) continue;
      if (sighting.visible) {
        c.globalAlpha = 1;
        c.fillRect(89 + sighting.x * mk, 116 + sighting.z * mk, 4, 4);
      } else {
        const alpha = sightingOpacity(sighting.lostAt, now);
        if (!alpha) continue;
        c.globalAlpha = alpha;
        c.beginPath();
        c.arc(91 + sighting.x * mk, 118 + sighting.z * mk, 2.5, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  c.globalAlpha = 1;
  if (p.hp > 0 && mapLayer(p) === mapLayer(viewActor())) {
    c.fillStyle = white;
    c.fillRect(x - 3, y - 3, 6, 6);
    c.strokeStyle = white;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.sin(p.yaw) * 11, y - Math.cos(p.yaw) * 11);
    c.stroke();
  }
  drawPins(91, 118, mk, 4);
  c.restore();
}
function drawSkull(x: number, y: number) {
  c.fillStyle = white;
  c.beginPath();
  c.arc(x, y - 1.5, 7, 0, Math.PI * 2); // 頭
  c.fill();
  c.fillRect(x - 4, y + 2, 8, 6); // あご
  c.fillStyle = "#07161d";
  for (const side of [-1, 1]) {
    c.beginPath();
    c.arc(x + side * 2.8, y - 1, 2, 0, Math.PI * 2); // 目
    c.fill();
  }
  c.fillRect(x - 0.75, y + 1.5, 1.5, 2); // 鼻
  c.fillRect(x - 2, y + 5, 1, 3); // 歯の隙間
  c.fillRect(x + 1, y + 5, 1, 3);
}
// 画面上部の生存状況。左が味方、右が敵
function teamStatus(center: number) {
  const perTeam = s.count / 2,
    size = Math.max(26, Math.min(46, (center - 168) / perTeam - 5)),
    teamColor = (team: number) => (team === 1 ? "#d99a3d" : "#3da7c4");
  for (const ally of [true, false]) {
    let n = 0;
    for (let i = 0; i < s.count; i++) {
      const a = actors[i];
      if ((a.team === p.team) !== ally) continue;
      const left = ally
          ? center - 162 - (n + 1) * (size + 5)
          : center + 162 + n * (size + 5),
        mid = left + size / 2;
      n++;
      c.fillStyle = a.hp ? teamColor(a.team) : "#06121bb0";
      c.fillRect(left, 14, size, size);
      if (i === p.id) {
        c.strokeStyle = white;
        c.lineWidth = 2;
        c.strokeRect(left, 14, size, size);
      }
      if (!a.hp) {
        c.strokeStyle = "#8b969b";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(left + 9, 23);
        c.lineTo(left + size - 9, 5 + size);
        c.moveTo(left + size - 9, 23);
        c.lineTo(left + 9, 5 + size);
        c.stroke();
        continue;
      }
      // 名前の最初の5文字。味方だけ、HP・武器・C4も表示する
      text(i === p.id ? "YOU" : names[i].slice(0, 5), mid, 14 + size / 2 + 4, white, small, "center");
      if (!ally) continue;
      c.fillStyle = "#06121bd9";
      c.fillRect(left, 16 + size, size, 5);
      c.fillStyle = a.hp > 30 ? "#7dff9b" : "#ff6b5e";
      c.fillRect(left, 16 + size, (size * a.hp) / 100, 5);
      text((guns[a.gun] ?? "KNIFE").slice(0, 6), mid, 34 + size, white, small, "center");
      if (s.carrier === i) text("C4", mid, 48 + size, gold, small, "center");
    }
  }
}
function overlay() {
  const w = hud.width,
    h = hud.height,
    x = w / 2,
    y = h / 2;
  c.clearRect(0, 0, w, h);
  const v = viewActor();
  if (v.hp > 0 && inSmoke(v.x, v.y + v.eye, v.z)) {
    c.fillStyle = "#aab2b4f2";
    c.fillRect(0, 0, w, h);
  }
  if (v.hp > 0 && v.blind) {
    c.fillStyle = `rgba(255,255,255,${Math.min(1, v.blind / 160)})`;
    c.fillRect(0, 0, w, h);
  }
  c.fillStyle = "#06121bd9";
  c.fillRect(x - 152, 14, 304, 64);
  c.fillRect(22, h - 85, 218, 60);
  c.fillRect(w - 238, h - 85, 216, 60);
  if (mapId === "school" && v.hp > 0)
    text((v === p ? "[" + keyName("KeyL") + "] " : "") + "ライト " + (v.lightOn ? "ON" : "OFF"),
      22, h - (s.bomb ? 120 : 96), v.lightOn ? gold : white, small);
  text("HP", 40, h - 46, gold);
  text(nums[v.hp], 70, h - 45, white, large);
  text("AR", 142, h - 46, gold);
  text(nums[v.armor], 172, h - 45, white, large);
  if (s.bomb)
    text((p.team === 1 ? "T" : "CT") + "  " + loadLabel(p) + "  " + dollars(p.cash), 22, h - 96, gold);
  text(v.bombEquipped ? "C4" : v.kitEquipped ? "解除装置" : v.nadeEquipped ? nadeNames[v.nade] : v.knifeEquipped ? "KNIFE" : guns[v.gun],
    w - 220, h - 46, gold);
  const remote = nades.find(n => n.type === REMOTE && n.owner === v.id && !n.dud);
  if (remote)
    text(remote.fuse ? "リモコン爆弾 起爆中" : keyName("Digit4") + ": リモコン爆弾を起爆", w - 220, h - 94, gold);
  else if (v.nade >= 0 && !v.nadeEquipped)
    text(keyName("Digit4") + ": " + nadeNames[v.nade], w - 220, h - 94, white);
  if (v.bombEquipped || v.kitEquipped)
    text(v.bombEquipped ? "左長押し: 設置 " + keyName("KeyG") + ": 落とす" : "左長押し: 解除",
      w - 20, h - 70, white, small, "right");
  else if (v.nadeEquipped)
    text(v.chargeTicks ? "充填中" : v.nade === HOLE_CHARGE ? "発射  " + nadeTuning.chargeRange + "m" : "左:遠投 右:近く", w - 126,
      v.nade === REMOTE || v.nade === HOLE_CHARGE ? h - 72 : h - 46);
  else if (v.knifeEquipped)
    text("MELEE", w - 126, h - 45, white, large);
  else {
    text(nums[v.ammo[v.gun]], w - 126, h - 45, white, large);
    // BirdStoneは予備の弾数、それ以外は予備マガジンの本数
    text("予備 " + nums[v.reserve[v.gun]] + (v.gun === 4 ? "発" : "本"), w - 80, h - 46);
  }
  text(rates[fps], 20, 28);
  text(ticks[tps], 102, 28, gold);
  // HUDより先に描いて、体力や弾数がスコープの黒枠に隠れないようにする
  if (s.zoom === 3 && p.hp > 0) dmrScope();
  if (!s.zoom || s.zoom === 3) {
    radar();
    text(area(p.x, p.z, p.y), 91, 208, white, small, "center");
  }
  if (s.bomb) text(s.kills + " KILLS", x + 170, 48, gold);
  if (s.killFx) {
    const ace = s.ace,
      t = 1 - s.killFx / (ace ? 300 : 130);
    c.save();
    c.translate(x, h * (ace ? 0.32 : 0.78));
    c.globalAlpha = Math.min(1, (1 - t) * 5);
    const r = (ace ? 66 : 32) + 14 * Math.exp(-t * 18);
    c.lineWidth = 2;
    c.strokeStyle = ace ? gold : "#78ffdb";
    c.fillStyle = "#071923e0";
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      c.lineTo(Math.sin(a) * r, Math.cos(a) * r);
    }
    c.closePath();
    c.fill();
    c.stroke();
    for (const dir of [-1, 1]) {
      for (let i = 0; i < (ace ? 5 : 2); i++) {
        const start = r + 6 + i * 10;
        c.beginPath();
        c.moveTo(dir * start, 9);
        c.lineTo(dir * (start + 9), -9);
        c.stroke();
      }
    }
    text(
      ace ? "ACE" : String(s.kills),
      0,
      5,
      ace ? gold : white,
      large,
      "center",
    );
    text(ace ? "全員撃破" : "KILL", 0, ace ? 29 : 21, white, small, "center");
    c.restore();
  }
  if (s.bomb) {
    teamStatus(x);
    const leftIsT = p.team !== 2;
    const leftLabel = leftIsT ? "T" : "CT",
      rightLabel = leftIsT ? "CT" : "T",
      leftColor = leftIsT ? gold : "#71dded",
      rightColor = leftIsT ? "#71dded" : gold,
      leftScore = leftIsT ? s.t : s.ct,
      rightScore = leftIsT ? s.ct : s.t;
    text(leftLabel, x - 124, 28, leftColor, small, "center");
    text("ROUND " + s.round, x, 28, white, small, "center");
    text(rightLabel, x + 100, 28, rightColor, small, "center");
    text(nums[leftScore], x - 124, 55, leftColor, large, "center");
    text(nums[rightScore], x + 100, 55, rightColor, large, "center");
    text(
      clock[Math.max(0, Math.ceil((s.buyTicks || s.time) / 128))],
      x,
      54,
      white,
      large,
      "center",
    );
    text(
      c4Age() >= 0
        ? escapingC4() && p.hp ? "C4 爆発！ 爆風から逃げろ" : "C4 爆発"
        : s.planted
        ? "C4 設置済み " + keyName("KeyE") + " で解除装置を持ち、近くで左クリック長押し"
        : s.carrier < 0
          ? "C4 回収"
          : carriers[s.carrier],
      x,
      74,
      gold,
      small,
      "center",
    );
    if (s.carrier === p.id)
      text(
        (mapId === "egypt" ? "A / B（地上・地下）で " : mapId === "school" ? "A / B / C 内で " : "A / B 内で ") + keyName("KeyE") + " でC4を持ち、左クリック長押し",
        x,
        105,
        white,
        small,
        "center",
      );
    if (v.use && !s.winner) {
      c.fillStyle = gold;
      c.fillRect(x - 80, y + 56, (160 * v.use) / (s.planted ? 640 : 384), 5);
    }
  } else {
    text("DEATHMATCH", x, 40, gold, small, "center");
    text(scores[p.kills], x, 66, white, large, "center");
  }
  const pickup = p.hp && !s.winner && aimedDroppedWeapon(p);
  if (pickup) {
    const label = pickup.gun === -1 ? nadeNames[pickup.nade]
      : guns[pickup.gun] + "（" + pickup.ammo + "/" + cap[pickup.gun] + "・予備" + pickup.reserve + (pickup.gun === 4 ? "発" : "本") + "）";
    text(keyName("KeyF") + " 拾得 " + label, x, y + 92, gold, small, "center");
  }
  const feedTop = s.log.length && !netStatus.hidden
    ? Math.ceil(netStatus.getBoundingClientRect().bottom) + 10
    : 20;
  for (let j = 0; j < s.log.length; j++) {
    const entry = s.log[j], rowTop = feedTop + j * 29;
    c.fillStyle = "#07161de6";
    c.fillRect(w - 251, rowTop, 230, 26);
    // 右から順に：やられた側、›（HSなら骸骨）、倒した側と武器
    const color = entry.ally ? "#65b8ff" : "#ff7777",
      ty = rowTop + 19;
    let right = w - 32;
    text(entry.victim, right, ty, color, small, "right");
    right -= c.measureText(entry.victim).width + 7;
    if (entry.head) {
      drawSkull(right - 8, ty - 5);
      right -= 23;
    } else {
      text("›", right, ty, color, small, "right");
      right -= c.measureText("›").width + 7;
    }
    text(entry.killer + "   " + entry.weapon, right, ty, color, small, "right");
  }
  if (s.hurt) {
    c.strokeStyle = "#ff382985";
    c.lineWidth = s.hurt;
    c.strokeRect(0, 0, w, h);
  }
  if (s.end || s.matchWinner || !p.hp) {
    if (v !== p && !s.end && !s.matchWinner) {
      text("観戦中 " + names[v.id] + "（左クリックで切替）", x, h - 110, white, small, "center");
      return;
    }
    text(
      s.matchWinner
        ? s.matchWinner === 1
          ? "T MATCH WIN"
          : "CT MATCH WIN"
        : s.end
        ? s.winner === 1
          ? "T WIN"
          : "CT WIN"
        : s.bomb
          ? "次のラウンドを待機中"
          : "リスポーン中",
      x,
      y - 50,
      gold,
      large,
      "center",
    );
    if (!p.hp && !s.bomb) {
      c.fillStyle = "#091518dc";
      c.fillRect(x - 340, y - 18, 680, 76);
      text(
        guns.map((g, i) => keyName("Digit" + (i + 1), 1) + " " + g).join("  "),
        x,
        y + 8,
        white,
        small,
        "center",
      );
      text(guns[s.primary], x - 55, y + 40, gold, small, "center");
      text(guns[s.side], x + 55, y + 40, gold, small, "center");
    }
    return;
  }
  drawCrosshair(c, v, s.zoom, liveCrosshair);
}
let transferTimeout = 0;
function receiveReplay() {
  if (!resultOpen || !online?.recording) return;
  clearTimeout(transferTimeout);
  offerSave(online.recording, p.id, liveCrosshair);
}
el("endDM").onclick = () => {
  if (started && !s.bomb && !ranked && !online && !resultOpen) finishMatch();
};
function finishMatch() {
  resultOpen = true;
  running = shop = backgroundSimulation = false;
  resetInput();
  chat.reset();
  scope.style.display = "none";
  c.clearRect(0, 0, hud.width, hud.height);
  if (document.pointerLockElement) document.exitPointerLock();
  menu.hidden = false;
  options(false);
  home.hidden = el("lobby").hidden = true;
  el("rankPanel").hidden = false;
  try {
    showResult(match?.finish(), !!online);
    if (!s.bomb) {
      el("rankMode").textContent = "LOCAL　 /　 FFA";
      el("rankTitle").textContent = "デスマッチ終了";
      el("rankDetail").textContent = mapNames[mapId] + "　K " + p.kills + "　KD " + formatKd(p.kills, p.deaths);
    }
  } catch (error) {
    if (!match) throw error;
    saveError();
  }
  if (recorder) {
    void rankHistory?.clear();
    offerSave(recorder.finish(), p.id, liveCrosshair);
    recorder = undefined;
  } else if (online) {
    const back = el("rankBack") as HTMLButtonElement;
    back.disabled = true;
    el("saveStatus").textContent = "サーバーの記録を受信中…";
    transferTimeout = window.setTimeout(() => {
      back.disabled = false;
      el("saveStatus").textContent = "記録を受信できませんでした。サーバーのバージョンと接続をご確認ください。";
    }, 30000);
    receiveReplay();
  }
  el("rankBack").focus({ preventScroll: true });
}
function simulate() {
  if (resultOpen) return;
  // オンラインではメニューを開いている間も試合が進む。
  if (online?.live && s.matchWinner && !escapingC4()) return finishMatch();
  if (!running && !backgroundSimulation) return;
  const now = performance.now();
  acc += Math.min(125, now - last);
  last = now;
  while (acc >= dt * 1000) {
    if (!online) {
      tick(now);
      recorder?.capture();
    }
    // 爆風が通り過ぎてから最終デス数を確定する。
    if (!online && s.matchWinner && !escapingC4()) return finishMatch();
    if (match && s.tick % 256 === 0) checkpoint();
    // スポーンから離れたら、購入画面を閉じてゲームに戻る
    if (shop && !shopPanel.hidden && s.buyTicks > 0 && !inBuyZone(p)) {
      shopPanel.hidden = true;
      home.hidden = ranked;
      el("rankPanel").hidden = !ranked; // マウスを再ロックできなかった時はメニューを出す
      lockGame();
    }
    if (shop && s.buyTicks === 0) {
      shop = false;
      options(false);
      refreshShop("購入時間終了");
    }
    for (const code of pulses) release(code);
    pulses.clear();
    steps++;
    acc -= dt * 1000;
  }
}
setInterval(simulate, 4);
let scoped = false;
// Quartenのスコープ：丸い視野の外を黒くして、細い照準線と赤い点を描く
function dmrScope() {
  const w = c.canvas.clientWidth, h = c.canvas.clientHeight,
    x = w / 2, y = h / 2,
    r = Math.min(w, h) * 0.46;
  c.save();
  c.fillStyle = "#000";
  c.beginPath();
  c.rect(0, 0, w, h);
  c.arc(x, y, r, 0, Math.PI * 2, true);
  c.fill();
  // 視野の縁はレンズのように暗くする
  const lens = c.createRadialGradient(x, y, r * 0.8, x, y, r);
  lens.addColorStop(0, "rgba(0,0,0,0)");
  lens.addColorStop(1, "rgba(0,0,0,0.85)");
  c.fillStyle = lens;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#000";
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    // 外側は太く、中心の近くは細く
    for (const [from, to, width] of [[0.04, 0.45, 1], [0.45, 1, 4]]) {
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(x + dx * r * from, y + dy * r * from);
      c.lineTo(x + dx * r * to, y + dy * r * to);
      c.stroke();
    }
  }
  c.fillStyle = "#ff3b30";
  c.beginPath();
  c.arc(x, y, 2, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
function frame(now: number) {
  if ((duelFrame && !duelActive) || inArena() || preparing || (el("historyDialog") as HTMLDialogElement).open) {
    requestAnimationFrame(frame);
    return;
  }
  const live = running || shopOpen();
  if (live) {
    online?.sample();
    simulate();
    online?.display();
    if (shopOpen()) refreshShopTeam(), markAllyBuy();
    listen();
    if (!online) updateChat();
  }
  if (running) {
    overlay();
    if (statsOpen) drawStatsOverlay();
    else if (mapOpen) drawBigMap();
    else drawWorldPins();
    if (aimPin) {
      const kind = dragKind();
      text(
        pinHint(kind),
        hud.width / 2, hud.height / 2 - 36,
        kind ? pinColors[kind] : white, small, "center",
      );
    }
    count++;
    // Quartenののぞき込み(3)では、AWPのスコープは出さない
    const scopeOn = s.zoom === 1 || s.zoom === 2;
    const blur = scopeOn ? scopeBlur(viewActor()) : 0;
    if (blur) scope.style.setProperty("--focus", `blur(${(1 + 4 * blur).toFixed(2)}px)`);
    else if (scope.style.getPropertyValue("--focus")) scope.style.removeProperty("--focus");
    if (scoped !== scopeOn || (scopeOn && scope.style.display !== "block")) {
      scoped = scopeOn;
      scope.style.display = scoped ? "block" : "none";
    }
    if (now - base >= 1000) {
      fps = Math.round((count * 1000) / (now - base));
      tps = Math.round((steps * 1000) / (now - base));
      base = now;
      count = steps = 0;
    }
  }
  draw(!started || (ranked && !prepared), live ? (online ? online.renderSeconds() : acc / 1000) : 0);
  if (running) latency?.drawn();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);


function saveError() {
  el("rankError").textContent = "保存できませんでした。ブラウザの空き容量や別タブでのプレイを確認してください。";
  if (!match || s.matchWinner) el("rankPlay").hidden = true;
}
function checkpoint() {
  if (!match || match.finished || s.matchWinner) return;
  try {
    match.save();
    el("rankError").textContent = "";
    if (!restoring && recorder) return rankHistory?.save(recorder);
  } catch {
    saveError();
  }
}
if (duelFrame) {
  (window as Window & { duelScene?: DuelScene }).duelScene = {
    start(opponent) {
      if (typeof opponent === "number") return;
      duelActive = true;
      enter(opponent.code, false, opponent);
    },
    park() {
      duelActive = started = running = backgroundSimulation = false;
      resetInput();
      chat.closeInput();
      if (document.pointerLockElement) document.exitPointerLock();
      menu.hidden = false;
      el("ready").textContent = "出撃準備完了";
      (el("ready") as HTMLButtonElement).disabled = true;
      c.clearRect(0, 0, hud.width, hud.height);
      options(false);
      music(false);
    },
  };
  parent.postMessage("duelLoaded", location.origin);
} else if (ranked) {
  home.hidden = el("ranked").hidden = el("online").hidden = el("history").hidden = true;
  el("rankPanel").hidden = false;
  let selection = "";
  el("rankPlay").onclick = () => {
    if (restoring || !match || match.finished) return;
    if (p.loadId === "") {
      try {
        if (!match.selectLoad(selection)) return;
        showReady(true, match.canCancel(), handleCancelMatch);
      } catch {
        saveError();
        return;
      }
    }
    lockGame();
  };
  el("rankBack").onclick = async () => {
    backgroundSimulation = false;
    await restoring;
    await checkpoint();
    window.parent.postMessage("rankExit", location.origin);
  };
  window.addEventListener("pagehide", checkpoint);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) checkpoint();
  });
  try {
    const data = readRank();
    const session = new RankedMatch(data);
    recorder = new Recorder("ランク");
    const result = session.begin(data);
    if (!result) {
      recorder.capture();
      rankHistory = new RankedHistory(session.ticket.id);
      if (data.active) {
        const play = el("rankPlay") as HTMLButtonElement;
        restoring = rankHistory.resume(recorder).finally(() => {
          restoring = undefined;
          play.disabled = p.loadId === "" && !selection;
        });
      }
    }
    match = session;
    if (result) showResult(result);
    else {
      started = true;
      chat.reset();
      showReady(!!data.active && p.loadId !== "", session.canCancel(), handleCancelMatch);
      if (p.loadId === "") showLoadChoices(id => { selection = id; });
      if (restoring) (el("rankPlay") as HTMLButtonElement).disabled = true;
    }
  } catch {
    saveError();
  }
} else {
  el("rankBack").onclick = () => {
    if (online) return el("leaveRoom").click();
    el("saveReplay").onclick = null;
    el("saveReplay").hidden = true;
    el("saveStatus").textContent = "";
    resultOpen = started = prepared = false;
    el("resultTeams").hidden = true;
    options(false);
    choose(bomb, team);
    el("play").focus();
  };
  el("history").hidden = !!room;
  if (!room) { setupTitle(music); setupHistory(music); }
}
