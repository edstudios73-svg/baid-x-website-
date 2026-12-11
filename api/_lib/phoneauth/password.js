// POST /api/auth/phone/password { password }  (Authorization: Bearer <session of the user who just verified a phone code>)
// Sets the account's password right after sign-up / reset. Supabase's own "update password" call asks for the CURRENT password,
// which a phone user doesn't have (the session was minted from a one-time code), so the server does it, but only when:
//   * the caller's session is valid,
//   * that same user verified a phone code in the last 30 minutes, and
//   * that verification has not already been used to set a password (one use only).
const { cfg, emailReady } = require("../messaging/config");
const id = require("../messaging/identity");
const { audit, rpc, supa } = require("../messaging/route");

// 8+ characters (<= 72 bytes) with a small letter, a capital, a number and a symbol: Supabase Auth's own rule, which the
// page shows. Anything looser passed here and was then refused by Auth (422), leaving the new account without a password.
const strong = (p) => typeof p === "string" && p.length >= 8 && Buffer.byteLength(p) <= 72 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[!@#$%^&*()_+\-=\[\]{};'\\:"|<>?,./`~]/.test(p);
const RULE = "Use at least 8 characters with a small letter, a capital letter, a number and a symbol.";

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).end(); }
  if (!cfg().phoneAuth && !emailReady()) return res.status(503).json({ error: "Phone sign-in isn't available yet." });
  try {
    const token = String(req.headers.authorization || "").replace(/^Bearer /i, "");
    if (!token) return res.status(401).json({ error: "Please verify your number again." });
    const password = req.body && req.body.password;
    if (!strong(password)) return res.status(400).json({ error: RULE });
    const me = await supa("/auth/v1/user", { token });
    const uid = me.ok && me.json && me.json.id;
    if (!uid) return res.status(401).json({ error: "Please verify your number again." });
    const lim = await rpc("rl_hit", { p_key: `phone:setpw:${uid}`, p_window_s: 3600, p_max: 10 });
    if (!lim.ok) return res.status(503).json({ error: "Try again shortly." });
    if (lim.json.allowed === false) return res.status(429).json({ error: "Too many attempts. Please wait a few minutes." });

    // claim the newest unused verification for this user, by phone code or by email code (atomic: only one request can win)
    const since = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const recent = `user_id=eq.${uid}&status=eq.verified&password_set_at=is.null&verified_at=gte.${encodeURIComponent(since)}&order=verified_at.desc&limit=1`;
    const [qp, qe] = await Promise.all([supa(`/rest/v1/sasusync_otp_requests?${recent}&select=otp_id`), supa(`/rest/v1/email_otp_requests?${recent}&select=id`)]);
    const pRow = qp.ok && Array.isArray(qp.json) ? qp.json[0] : null, eRow = qe.ok && Array.isArray(qe.json) ? qe.json[0] : null;
    if (!pRow && !eRow) return res.status(403).json({ error: "Please verify your number again to set a password." });
    const where = pRow ? `/rest/v1/sasusync_otp_requests?otp_id=eq.${encodeURIComponent(pRow.otp_id)}` : `/rest/v1/email_otp_requests?id=eq.${eRow.id}`;
    const row = { otp_id: pRow ? pRow.otp_id : eRow.id };
    const claim = await supa(`${where}&password_set_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: { password_set_at: new Date().toISOString() } });
    if (!claim.ok || !Array.isArray(claim.json) || claim.json.length !== 1) return res.status(409).json({ error: "That was already used. Verify your number again." });

    const u = await id.updateUser(uid, { password });
    if (!u.ok) {
      await supa(where, { method: "PATCH", body: { password_set_at: null } }); // let them retry
      await audit("phone.password_failed", row.otp_id, { status: u.status }, uid);
      // 422 is Auth refusing the password itself (its strength rule); say so instead of a vague failure
      return u.status === 422 ? res.status(400).json({ error: RULE }) : res.status(502).json({ error: "We couldn't save your password. Try again." });
    }
    await audit("phone.password_set", row.otp_id, {}, uid);
    // Changing a password makes Supabase end the user's existing sessions, which silently broke the session this browser holds
    // (database calls kept working until the token expired, but every server call and the refresh failed). Mint a fresh session now.
    const email = me.json.email, t = email ? await id.passwordGrant(email, password) : null;
    if (t && t.ok && t.json.access_token) return res.status(200).json({ ok: true, session: id.sessionOf(t.json) });
    return res.status(200).json({ ok: true });
  } catch { return res.status(500).json({ error: "Something went wrong." }); }
};
