import { createChat } from "../src/chat.ts";

export function createRoomChat({ g, world }, seats, random = Math.random) {
  const { actors, names, state } = g;
  const toxic = () => seats.every((seat) => seat.toxic);
  function challenge(id, place) {
    const { tSpawn, ctSpawn, sites } = world.mapInfo;
    const point = place === "Mid"
      ? { x: (tSpawn.x + ctSpawn.x) / 2, z: (tSpawn.z + ctSpawn.z) / 2 }
      : sites[place === "A" ? 0 : 1];
    state.challenge = { id, x: point.x, z: point.z, round: state.round + 1, until: 0 };
  }
  function broadcast(message) {
    const team = actors[message.id].team;
    for (const { ws, id } of seats) {
      const ally = actors[id].team === team;
      if (!ally && message.channel === "team") continue;
      if (ws?.readyState === 1)
        ws.send(JSON.stringify({ chat: { ...message, ally } }));
    }
  }

  // Each player can trigger reactions on either side. Share bot cooldowns.
  const humans = new Set(seats.map(({ id }) => id));
  const spoke = new Map();
  const perspectives = new Map(seats.map((seat) => {
    const chat = createChat(toxic, random, challenge, spoke);
    chat.onMessage(broadcast);
    return [seat, { chat, nextSend: 0, nextPin: 0 }];
  }));
  let previous = [];
  return {
    receive(seat, data, now) {
      const view = perspectives.get(seat);
      if (data.length > 1024) return;
      const msg = JSON.parse(data);
      if (msg?.type === "pin") {
        if (now < view.nextPin || msg.round !== state.round || !["go", "alert", "crouch"].includes(msg.kind) ||
            ![msg.x, msg.y, msg.z].every(Number.isFinite) || Math.abs(msg.y) > 64) return;
        view.nextPin = now + 150;
        g.addMapPing(msg.kind, msg.x, msg.z, msg.y, actors[seat.id]);
        return;
      }
      if (now < view.nextSend) return;
      if (msg?.type !== "chat" || typeof msg.text !== "string" ||
          (msg.channel !== "all" && msg.channel !== "team")) return;
      const text = msg.text.replace(/[\x00-\x1f\x7f]/g, " ").trim();
      if (!text) return;
      view.nextSend = now + 500;
      if (state.oneTap) {
        broadcast({ id: seat.id, name: names[seat.id], channel: msg.channel, text });
      } else view.chat.send(text, msg.channel, now);
    },
    update(now) {
      if (state.oneTap) return;
      const { bomb, round, winner, matchWinner } = state;
      const players = actors.map(({ id, team, hp, kills }) => ({
        id, team, hp, kills, name: names[id], human: humans.has(id),
      }));
      for (const [{ id }, view] of perspectives) {
        const me = actors[id];
        for (const bot of players) {
          if (!bot.human && bot.team === me.team && bot.kills > previous[bot.id]?.kills)
            view.lastAllyKiller = bot.id;
        }
        view.chat.update({
          selfId: id, players, bomb, round, winner, matchWinner,
          lastAllyKiller: view.lastAllyKiller,
          awp: me.gun === 1 && !me.knifeEquipped,
          kills: (id === g.p.id ? state : g.screens[id / 5]).kills,
        }, now);
      }
      previous = players;
    },
  };
}
