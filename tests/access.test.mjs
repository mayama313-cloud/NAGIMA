import test from "node:test";
import assert from "node:assert/strict";
import { checkAccess } from "../server/access.mjs";

test("room creation, joining, and reconnecting require a current invite", () => {
  const origin = "https://example.workers.dev";
  const code = crypto.randomUUID().replaceAll("-", "");
  const env = { ONLINE_INVITES: "a".repeat(32) + "," + code };
  function request(path, headers = {}, method = "GET") {
    const url = new URL("/rooms/" + path, origin);
    return checkAccess(new Request(url, { method, headers }), env, url);
  }
  const login = (value, source = origin) =>
    request("access", { Origin: source, "X-Nagima-Invite": value }, "POST");
  assert.equal(login("b".repeat(32)).status, 401);
  assert.equal(login(code, "https://example.org").status, 403);
  const auth = login(code);
  assert.equal(auth.status, 204);
  const cookie = auth.headers.get("Set-Cookie");
  assert.match(cookie, /HttpOnly; SameSite=Strict; Secure/);
  const headers = { Cookie: cookie.split(";")[0] };
  assert.equal(request("access", headers).status, 204);
  for (const path of ["ABCDEF123456", "ABCDEF123456?create=1"]) {
    assert.equal(request(path).status, 401);
    assert.equal(request(path, headers), undefined);
  }
  env.ONLINE_INVITES = "a".repeat(32);
  assert.equal(request("ABCDEF123456", headers).status, 401);
  delete env.ONLINE_INVITES;
  assert.equal(request("ABCDEF123456", headers).status, 503);
});
