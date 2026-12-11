// POST /api/auth/email/verify { email, code } -> Supabase session.
//   signup: creates the account with this (now confirmed) email; the password is set on the next step.
//   login / reset: signs in to the existing account without changing its password (reset then sets a new one).
const { emailReady } = require("../messaging/config");
const { ip, audit, rpc, supa } = require("../messaging/route");
const id = require("../messaging/identity");
const c = require("./code");

const MSG = { wrong_code: "That code isn't right.", expired: "That code expired. Request a new one.", no_pending_code: "No code is waiting for this email. Request a new one.", already_verified: "That code was already used." };

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).end(); }
  if (!emailReady()) return res.status(503).json({ error: "Email codes aren't available yet." });
  try {
    const email = c.normEmail(req.body && req.body.email), code = String((req.body && req.body.code) || "");
    if (!email || !/^\d{6}$/.test(code)) return res.status(400).json({ error: "Enter the code you received." });
    const [a, b, q] = await Promise.all([
      rpc("rl_hit", { p_key: `eotp:verify:e:${email}`, p_window_s: 600, p_max: 10 }),
      rpc("rl_hit", { p_key: `eotp:verify:ip:${ip(req)}`, p_window_s: 600, p_max: 30 }),
      supa(`/rest/v1/email_otp_requests?email=eq.${encodeURIComponent(email)}&status=eq.sent&order=created_at.desc&limit=1&select=id,purpose,user_id,code_hash,attempts,expires_at`),
    ]);
    const lim = [a, b].find((x) => x.ok && x.json && x.json.allowed === false);
    if (lim) { res.setHeader("Retry-After", String(lim.json.retry_after_s)); return res.status(429).json({ error: "Too many attempts. Please wait a few minutes." }); }
    if (!a.ok || !b.ok) return res.status(503).json({ error: "Try again shortly." });

    const row = q.ok && Array.isArray(q.json) ? q.json[0] : null;
    if (!row) return res.status(400).json({ ok: false, reason: "no_pending_code", error: MSG.no_pending_code });
    const expire = () => supa(`/rest/v1/email_otp_requests?id=eq.${row.id}&status=eq.sent`, { method: "PATCH", body: { status: "expired" } });
    if (Date.parse(row.expires_at) <= Date.now() || row.attempts >= c.MAX_TRIES) { await expire(); return res.status(400).json({ ok: false, reason: "expired", error: MSG.expired }); }

    // count the try first (compare-and-set on the old count), so parallel guesses can't exceed the limit
    const tried = await supa(`/rest/v1/email_otp_requests?id=eq.${row.id}&status=eq.sent&attempts=eq.${row.attempts}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: { attempts: row.attempts + 1 } });
    if (!tried.ok || !Array.isArray(tried.json) || tried.json.length !== 1) return res.status(409).json({ ok: false, reason: "wrong_code", error: "Please try that code again." });
    const left = c.MAX_TRIES - row.attempts - 1;
    if (!c.sameHash(row.code_hash, c.hashCode(email, code))) {
      if (left <= 0) await expire();
      await audit("eotp.rejected", row.id, { left, email: c.maskEmail(email) });
      return res.status(400).json({ ok: false, reason: left <= 0 ? "expired" : "wrong_code", attempts_remaining: Math.max(left, 0), error: left <= 0 ? MSG.expired : MSG.wrong_code });
    }
    const claim = await supa(`/rest/v1/email_otp_requests?id=eq.${row.id}&status=eq.sent`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: { status: "verified", verified_at: new Date().toISOString() } });
    if (!claim.ok || !Array.isArray(claim.json) || claim.json.length !== 1) return res.status(409).json({ ok: false, reason: "already_verified", error: MSG.already_verified });

    let uid = row.user_id, t;
    if (row.purpose === "signup") {
      const tmp = id.tempPassword();
      const cu = await id.createUser(email, tmp, { signup_method: "email_otp", email_added: true });
      if (!cu.ok || !cu.json.id) {
        await audit("eotp.account_failed", row.id, { purpose: "signup", status: cu.status });
        return cu.status === 422 ? res.status(409).json({ error: "This email already has an account. Sign in instead." }) : res.status(500).json({ error: "We couldn't finish creating your account." });
      }
      uid = cu.json.id;
      t = await id.passwordGrant(email, tmp);
    } else {
      if (!uid) return res.status(400).json({ error: "Something went wrong." });
      const cur = await id.getUser(uid);
      t = cur.ok && cur.json.email ? await id.magicSession(cur.json.email) : { ok: false, status: cur.status, json: {} };
    }
    await Promise.all([
      supa(`/rest/v1/email_otp_requests?id=eq.${row.id}`, { method: "PATCH", body: { user_id: uid } }),
      audit(t.ok && t.json.access_token ? "eotp.verified" : "eotp.account_failed", row.id, { purpose: row.purpose, email: c.maskEmail(email), ...(t.ok ? {} : { status: t.status }) }, uid),
    ]);
    if (!t.ok || !t.json.access_token) return res.status(502).json({ error: "Your email is confirmed, but we couldn't sign you in. Try signing in." });
    return res.status(200).json({ ok: true, purpose: row.purpose, session: id.sessionOf(t.json) });
  } catch { return res.status(500).json({ error: "Something went wrong." }); }
};
