// Only authorized room requests continue to the Durable Object.
export function checkAccess(req, env, url) {
  const reply = (status, headers = {}) =>
    new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });
  const invites = (env.ONLINE_INVITES ?? "").toLowerCase().split(/[,\s]+/).filter(s => /^[0-9a-f]{32}$/.test(s));
  if (!invites.length) return reply(503);
  const secure = url.protocol === "https:";
  const name = secure ? "__Secure-nagima" : "nagimaLocal";
  if (!secure && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    return reply(403);
  const login = url.pathname === "/rooms/access";
  if (login && req.method === "POST") {
    if (req.headers.get("Origin") !== url.origin) return reply(403);
    const code = req.headers.get("X-Nagima-Invite")?.toLowerCase();
    if (!invites.includes(code)) return reply(401);
    return reply(204, {
      "Set-Cookie": `${name}=${code}; Path=/rooms/; Max-Age=2592000; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`,
    });
  }
  const cookie = (req.headers.get("Cookie") ?? "").split(";")
    .map(s => s.trim()).find(s => s.startsWith(name + "="));
  if (!invites.includes(cookie?.slice(name.length + 1))) return reply(401);
  if (login) return reply(req.method === "GET" ? 204 : 405);
}
