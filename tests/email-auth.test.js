// Email sign-in codes (server-made, emailed through Zend email, stored only as an HMAC) and sign-in by phone code.
// No real network: every fetch is scripted.
const test = require("node:test");
const assert = require("node:assert/strict");
const { install, reply, env, run } = require("./_mock");
const start = require("../api/_lib/emailauth/start");
const verify = require("../api/_lib/emailauth/verify");
const code = require("../api/_lib/emailauth/code");
const phoneVerify = require("../api/_lib/phoneauth/verify");
const has = (u, s) => u.includes(s);
const LIVE = { MESSAGING_LIVE: "true", ZEND_EMAIL_FROM: "BAID X <hello@baid-x.com>" };
const post = (h, body) => run(h, { method: "POST", body, headers: { "x-forwarded-for": "9.9.9.9" } });
const rl = (allowed = true) => [(u) => has(u, "rl_hit"), reply(200, { allowed, count: 1, retry_after_s: 60 })];
const aud = [(u) => has(u, "audit_logs"), reply(201)];
const userBy = (id) => [(u) => has(u, "auth_user_by_email"), reply(200, id)];
const soon = () => new Date(Date.now() + 600000).toISOString();

test("email codes are off until Zend email is live: GET says so, POSTs refuse without any call", async () => {
  env(); const calls = install([[() => true, reply(200, {})]]);
  assert.equal((await run(start, { method: "GET" })).json.enabled, false);
  assert.equal((await post(start, { email: "a@b.com", purpose: "signup" })).status, 503);
  assert.equal((await post(verify, { email: "a@b.com", code: "123456" })).status, 503);
  assert.equal(calls.length, 0);
  env(LIVE); assert.equal((await run(start, { method: "GET" })).json.enabled, true);
});

test("start: bad email / purpose 400; signup on a used email 409; login for an unknown email looks sent but sends nothing", async () => {
  env(LIVE); let calls = install([rl(), userBy(null), aud]);
  assert.equal((await post(start, { email: "nope", purpose: "signup" })).status, 400);
  assert.equal((await post(start, { email: "x@phone.baidx.invalid", purpose: "signup" })).status, 400);
  assert.equal((await post(start, { email: "a@b.com", purpose: "hack" })).status, 400);
  const r = await post(start, { email: "a@b.com", purpose: "login" }); assert.equal(r.status, 200);
  assert.ok(!calls.some((c) => has(c.url, "email/send") || has(c.url, "email_otp_requests")));
  install([rl(), userBy("u-1"), aud]); assert.equal((await post(start, { email: "A@B.com", purpose: "signup" })).status, 409);
  install([rl(false), userBy(null), aud]); assert.equal((await post(start, { email: "a@b.com", purpose: "signup" })).status, 429);
});

test("start: emails a 6-digit code, stores only its HMAC, retires older codes; a failed send marks the row failed", async () => {
  env(LIVE);
  let calls = install([rl(), userBy(null), aud,
    [(u, o) => has(u, "email_otp_requests") && o.method === "PATCH", reply(200, [])],
    [(u, o) => has(u, "email_otp_requests") && o.method === "POST", reply(201, [{ id: "r1" }])],
    [(u) => has(u, "zend.test/email/send"), reply(200, { _id: "e1" })]]);
  const r = await post(start, { email: " Ama@Example.com ", purpose: "signup" });
  assert.equal(r.status, 200);
  const ins = calls.find((c) => c.method === "POST" && has(c.url, "email_otp_requests")).body;
  const mail = calls.find((c) => has(c.url, "email/send")).body;
  const sent = /BAID X code: (\d{6})/.exec(mail.subject)[1];
  assert.equal(mail.to, "ama@example.com"); assert.equal(ins.email, "ama@example.com");
  assert.equal(ins.code_hash, code.hashCode("ama@example.com", sent)); assert.ok(!JSON.stringify(ins).includes(sent), "the code itself is never stored");
  assert.ok(!JSON.stringify(calls.filter((c) => has(c.url, "audit_logs"))).includes(sent));
  assert.ok(calls.findIndex((c) => c.method === "PATCH") < calls.findIndex((c) => c.method === "POST" && has(c.url, "email_otp_requests")), "older codes retired first");
  calls = install([rl(), userBy(null), aud,
    [(u, o) => has(u, "email_otp_requests") && o.method === "PATCH", reply(200, [])],
    [(u, o) => has(u, "email_otp_requests") && o.method === "POST", reply(201, [{ id: "r1" }])],
    [(u) => has(u, "zend.test/email/send"), reply(400, { message: "Domain not verified" })]]);
  assert.equal((await post(start, { email: "ama@example.com", purpose: "signup" })).status, 502);
  assert.ok(calls.some((c) => c.method === "PATCH" && c.body && c.body.status === "failed"));
});

const row = (over = {}) => ({ id: "r1", purpose: "signup", user_id: null, code_hash: code.hashCode("ama@example.com", "123456"), attempts: 0, expires_at: soon(), ...over });
const pending = (r) => [(u, o) => has(u, "email_otp_requests?email=") && o.method === "GET", reply(200, r ? [r] : [])];
const patch = (fn) => [(u, o) => has(u, "email_otp_requests?id=") && o.method === "PATCH", fn || reply(200, [{ id: "r1" }])];

test("verify: wrong code counts a try and says how many are left; the last wrong try expires it; no pending code 400", async () => {
  env(LIVE);
  let calls = install([rl(), pending(row()), patch(), aud]);
  let r = await post(verify, { email: "ama@example.com", code: "000000" });
  assert.equal(r.status, 400); assert.equal(r.json.reason, "wrong_code"); assert.equal(r.json.attempts_remaining, 4);
  assert.ok(has(calls.find((c) => c.method === "PATCH").url, "attempts=eq.0"), "compare-and-set on the try count");
  install([rl(), pending(row({ attempts: 4 })), patch(), aud]);
  r = await post(verify, { email: "ama@example.com", code: "000000" }); assert.equal(r.json.reason, "expired");
  install([rl(), pending(row({ expires_at: new Date(Date.now() - 1000).toISOString() })), patch(), aud]);
  r = await post(verify, { email: "ama@example.com", code: "123456" }); assert.equal(r.json.reason, "expired");
  install([rl(), pending(null), aud]);
  assert.equal((await post(verify, { email: "ama@example.com", code: "123456" })).json.reason, "no_pending_code");
});

test("verify (signup): right code creates the account with a confirmed email and returns a session", async () => {
  env(LIVE);
  const calls = install([rl(), pending(row()), patch(), aud,
    [(u, o) => has(u, "/auth/v1/admin/users") && o.method === "POST", reply(200, { id: "u-9" })],
    [(u) => has(u, "grant_type=password"), reply(200, { access_token: "at", refresh_token: "rt", expires_in: 3600, token_type: "bearer" })]]);
  const r = await post(verify, { email: "ama@example.com", code: "123456" });
  assert.equal(r.status, 200); assert.equal(r.json.session.access_token, "at");
  const cu = calls.find((c) => has(c.url, "/admin/users") && c.method === "POST").body;
  assert.equal(cu.email, "ama@example.com"); assert.equal(cu.email_confirm, true);
});

test("verify (login): signs in through a one-time magic-link token, never changing the password", async () => {
  env(LIVE);
  const calls = install([rl(), pending(row({ purpose: "login", user_id: "u-1" })), patch(), aud,
    [(u) => has(u, "/auth/v1/admin/users/u-1"), reply(200, { id: "u-1", email: "ama@example.com" })],
    [(u) => has(u, "/admin/generate_link"), reply(200, { hashed_token: "h1" })],
    [(u) => has(u, "/auth/v1/verify"), reply(200, { access_token: "at2", refresh_token: "rt2" })]]);
  const r = await post(verify, { email: "ama@example.com", code: "123456" });
  assert.equal(r.status, 200); assert.equal(r.json.session.access_token, "at2");
  assert.deepEqual(calls.find((c) => has(c.url, "/auth/v1/verify")).body, { type: "magiclink", token_hash: "h1" });
  assert.ok(!calls.some((c) => c.method === "PUT"), "password untouched");
});

test("phone verify (login): a phone code signs in to the account via magic link, password untouched", async () => {
  env({ MESSAGING_LIVE: "true", MESSAGING_PHONE_AUTH: "true" });
  const calls = install([rl(), aud,
    [(u, o) => has(u, "sasusync_otp_requests?phone=") && o.method === "GET", reply(200, [{ otp_id: "o1", purpose: "login", user_id: "u-1", created_at: new Date().toISOString() }])],
    [(u) => has(u, "zend.test/otp/o1/verify"), reply(200, { success: true })],
    [(u, o) => has(u, "sasusync_otp_requests?otp_id=") && o.method === "PATCH", reply(200, [{ otp_id: "o1" }])],
    [(u) => has(u, "/auth/v1/admin/users/u-1"), reply(200, { id: "u-1", email: "p233552148347@phone.baidx.invalid" })],
    [(u) => has(u, "/admin/generate_link"), reply(200, { hashed_token: "h1" })],
    [(u) => has(u, "/auth/v1/verify"), reply(200, { access_token: "at3", refresh_token: "rt3" })]]);
  const r = await post(phoneVerify, { phone: "0552148347", code: "123456" });
  assert.equal(r.status, 200); assert.equal(r.json.session.access_token, "at3");
  assert.ok(!calls.some((c) => c.method === "PUT"), "password untouched");
});

test("email route is registered on the Worker", () => {
  const { match } = require("../cloudflare/routes");
  assert.deepEqual(match("/api/auth/email/start").query, { op: "start" });
});
