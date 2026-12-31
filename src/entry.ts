const id = new URLSearchParams(location.search).get("replay");
if (id) {
  document.querySelector("main")!.hidden = true;
  import("./player.ts")
    .then((m) => m.play(id))
    .catch((error) => {
      const panel = document.getElementById("preflight")!;
      panel.hidden = false;
      const close = document.createElement("button");
      close.textContent = "履歴に戻る";
      close.onclick = () => parent.postMessage("replayExit", location.origin);
      panel.replaceChildren("リプレイを開けません　" + error.message, close);
    });
} else {
  void import("./main.ts");
}
