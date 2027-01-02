import { Room } from "./room.mjs";
import { createMatch } from "./match.mjs";
import { checkAccess } from "./access.mjs";
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const response = checkAccess(req, env, url);
    if (response) return response;
    const code = url.pathname.slice(7);
    if (
      !url.pathname.startsWith("/rooms/") ||
      req.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
      req.headers.get("Origin") !== url.origin ||
      !/^[A-F0-9]{12}$/.test(code)
    )
      return new Response(null, { status: 400 });
    const id = env.ROOMS.idFromName(code);
    return env.ROOMS.get(id, { locationHint: "apac-ne" }).fetch(req);
  },
};
export class MatchRoom {
  async fetch(req) {
    const params = new URL(req.url).searchParams;
    const token = params.get("token");
    if (!token || !/^[a-f0-9-]{36}$/.test(token))
      return new Response(null, { status: 400 });
    const [client, server] = Object.values(new WebSocketPair());
    if (!this.room && params.get("create") !== "1") {
      server.accept();
      server.close(4003, "unknown");
      return new Response(null, { status: 101, webSocket: client });
    }
    this.room ??= new Room(createMatch, Math.random, params.get("botAverage"), params.get("mode") === "oneTap");
    if (
      this.room.expired ||
      !this.room.join(
        server,
        token,
        params.get("toxic") === "1",
      )
    ) {
      server.accept();
      if (this.room.returned) server.close(4005, "lobby");
      else server.close(4003, "full or expired");
    }
    return new Response(null, { status: 101, webSocket: client });
  }
}
