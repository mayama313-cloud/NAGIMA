// チャットの表示と入力。Enterで開く／投稿、Shiftを単独で押すと宛先を切り替える。
import { createChat, type Channel, type ChatMessage, type ChatView, type Place } from "./chat.ts";

export function initChat(options: {
  sendOnline: (text: string, channel: Channel) => void;
  toxic: () => boolean;
  canOpen: () => boolean;
  onOpen: () => void;
  onChallenge: (bot: number, place: Place) => void;
}) {
  const chat = createChat(options.toxic, Math.random, options.onChallenge);
  const root = document.createElement("div");
  root.id = "chat";
  root.innerHTML =
    '<style>#chat{position:fixed;left:19px;bottom:150px;width:min(380px,70vw);z-index:5;' +
    'font:bold 13px Arial,"Yu Gothic UI",sans-serif;pointer-events:none;text-shadow:0 1px 3px #000}' +
    '#chatLog{display:flex;flex-direction:column;gap:3px;max-height:190px;overflow:hidden;justify-content:flex-end}' +
    '#chatLog div{background:#07161db3;padding:3px 8px;overflow-wrap:anywhere;flex:none}' +
    '#chatLog div.old{display:none}#chat.open #chatLog div.old{display:block}' +
    '#chatRow{display:none;margin-top:5px;background:#07161df2;border:1px solid #ffc451;align-items:center}' +
    '#chat.open #chatRow{display:flex}#chatRow span{padding:0 8px;white-space:nowrap}' +
    '#chatInput{flex:1;min-width:0;margin:0;border:0;outline:0;background:transparent;color:#fff;font:inherit;padding:7px}</style>' +
    '<div id="chatLog"></div><div id="chatRow"><span id="chatTo"></span>' +
    '<input id="chatInput" maxlength="100" autocomplete="off" placeholder="Enter:投稿　Shift:宛先切替"></div>';
  document.body.append(root);
  const log = root.querySelector("#chatLog") as HTMLElement,
    input = root.querySelector("#chatInput") as HTMLInputElement,
    to = root.querySelector("#chatTo") as HTMLElement;
  let online = false,
    open = false,
    channel: Channel = "team",
    shiftAlone = false;

  function label() {
    to.textContent = channel === "team" ? "[チーム]" : "[全体]";
    to.style.color = channel === "team" ? "#65b8ff" : "#ffc451";
  }
  function show(value: boolean) {
    open = value;
    root.classList.toggle("open", value);
    shiftAlone = false;
    input.value = "";
    if (value) {
      options.onOpen();
      label();
      input.focus();
    } else input.blur();
  }
  function receive(m: ChatMessage) {
    const row = document.createElement("div"),
      name = document.createElement("span");
    name.textContent =
      (m.channel === "all" ? "[全体] " : "[チーム] ") + m.name + ": ";
    name.style.color = m.ally ? "#65b8ff" : "#ff7777";
    // textContentを使うので、他人の入力がHTMLとして実行されない
    row.append(name, m.text);
    log.append(row);
    while (log.childElementCount > 30) log.firstElementChild!.remove();
    setTimeout(() => row.classList.add("old"), 8000);
  }
  chat.onMessage(receive);

  // windowのキャプチャで受け、入力中のキーがゲーム操作にならないようにする
  window.addEventListener("keydown", (e) => {
    const enter = e.code === "Enter" || e.code === "NumpadEnter";
    if (!open) {
      if (!enter || e.repeat || !options.canOpen()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      show(true);
      return;
    }
    e.stopImmediatePropagation();
    shiftAlone = e.key === "Shift" && !e.repeat ? true : e.repeat && e.key === "Shift" ? shiftAlone : false;
    if (e.isComposing || e.keyCode === 229) return; // 日本語の変換中
    if (enter) {
      e.preventDefault();
      if (e.repeat) return;
      if (online) options.sendOnline(input.value, channel);
      else chat.send(input.value, channel, performance.now());
      show(false);
    } else if (e.code === "Escape") show(false);
    else if (e.key === "Tab") e.preventDefault();
  }, true);
  window.addEventListener("keyup", (e) => {
    if (!open || e.key !== "Shift" || !shiftAlone) return;
    shiftAlone = false;
    channel = channel === "team" ? "all" : "team";
    label();
  }, true);
  // 入力中のクリックで射撃したり、入力欄の選択が外れたりしないようにする
  window.addEventListener("mousedown", (e) => {
    if (!open || !document.pointerLockElement) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  document.addEventListener("pointerlockchange", () => {
    if (!document.pointerLockElement && open) show(false);
  });
  return {
    receive,
    closeInput() {
      if (open) show(false);
    },
    joinOnline() {
      this.reset();
      online = true;
      channel = "all";
    },
    reset() {
      chat.reset();
      log.replaceChildren();
      if (open) show(false);
    },
    update(view: ChatView) {
      chat.update(view, performance.now());
    },
  };
}