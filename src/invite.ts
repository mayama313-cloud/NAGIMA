export function requestOnline(proceed: () => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#inviteDialog")!;
  const form = document.querySelector<HTMLFormElement>("#inviteForm")!;
  const field = document.querySelector<HTMLInputElement>("#inviteCode")!;
  const submit = document.querySelector<HTMLButtonElement>("#inviteSubmit")!;
  const status = document.getElementById("inviteStatus")!;
  const controller = new AbortController();
  dialog.onclose = () => {
    controller.abort();
    field.value = "";
  };
  document.getElementById("inviteBack")!.onclick = () => dialog.close();
  const send = (code?: string) => fetch("/rooms/access", {
    signal: controller.signal, cache: "no-store",
    method: code ? "POST" : "GET",
    headers: code ? { "X-Nagima-Invite": code } : {},
  });
  async function check(code?: string) {
    field.hidden = submit.hidden = true;
    status.textContent = "利用権限を確認しています…";
    let response;
    try {
      response = await send(code);
      if (code && response.status === 204) response = await send();
    } catch {
      if (!controller.signal.aborted) status.textContent = "通信に失敗しました。戻って再度お試しください。";
      return;
    }
    if (!dialog.open || controller.signal.aborted) return;
    if (response.status === 204) {
      dialog.close();
      proceed();
      return;
    }
    if (response.status !== 401) {
      status.textContent = "オンライン対戦は現在利用できません。";
      return;
    }
    status.textContent = code ? "招待コードとCookieの設定を確認してください。" :
      "招待コードを入力してください。このブラウザーで30日間記憶します。";
    field.hidden = submit.hidden = false;
    field.focus();
    field.select();
  }
  form.onsubmit = event => {
    event.preventDefault();
    const code = field.value.trim();
    if (!/^[0-9a-f]{32}$/i.test(code)) {
      status.textContent = "32桁の招待コードを入力してください。";
      return;
    }
    void check(code);
  };
  dialog.showModal();
  void check();
}
