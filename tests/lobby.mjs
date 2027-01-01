export function advanceLobby(ws, info) {
  if (info.draft?.map) ws.send(JSON.stringify({ type: "confirmMap" }));
  else if (info.draft?.paired && !info.draft.mine)
    ws.send(JSON.stringify({ type: "ban", map: info.id ? "egypt" : "okinawa" }));
  else if (info.map && !info.load)
    ws.send(JSON.stringify({ type: "selectLoad", load: "スタンダード" }));
}

export function prepareLobby(sockets) {
  for (const message of [
    { type: "ban", map: "egypt" },
    { type: "confirmMap" },
    { type: "selectLoad", load: "スタンダード" },
  ]) {
    for (const ws of sockets)
      ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}
