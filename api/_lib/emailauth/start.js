// GET  /api/auth/email/start  -> { enabled }  (email codes work once Zend email is live with a verified sender)
// POST /api/auth/email/start { email, purpose: "signup"|"login"|"reset" } -> emails a 6-digit code.
const { emailReady } = require("../messaging/config");
const { sendEmail, validEmail } = require("../messaging/email");
const { ip, audit, rpc, supa } = require("../messaging/route");
const c = require("./code");

const FOOTER = "You are receiving this because this address was entered on BAID X. If it wasn't you, ignore this email: nothing happens without the code. BAID X, East Legon, Accra, Ghana · www.baid-x.com";
const WHAT = { signup: "create your BAID X account", login: "sign in to BAID X", reset: "reset your BAID X password" };

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") return res.status(200).json({ enabled: emailReady() });
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).end(); }
  if (!emailReady()) return res.status(503).json({ error: "Email codes aren't available yet." });
  try {
    const email = c.normEmail(req.body && req.body.email), purpose = req.body && req.body.purpose;
    if (!validEmail(email) || email.length > 254) return res.status(400).json({ error: "Enter a valid email address." });
    if (!WHAT[purpose]) return res.status(400).json({ error: "Unsupported request." });

    const [a, b, existing] = await Promise.all([
      rpc("rl_hit", { p_key: `eotp:start:e:${email}`, p_window_s: 600, p_max: 3 }),
      rpc("rl_hit", { p_key: `eotp:start:ip:${ip(req)}`, p_window_s: 3600, p_max: 10 }),
      rpc("auth_user_by_email", { p_email: email }),
    ]);
    const lim = [a, b].find((x) => x.ok && x.json && x.json.allowed === false);
    if (lim) { res.setHeader("Retry-After", String(lim.json.retry_after_s)); return res.status(429).json({ error: "Too many attempts. Please wait a few minutes.", retry_after_s: lim.json.retry_after_s }); }
    if (!a.ok || !b.ok || !existing.ok) return res.status(503).json({ error: "Try again shortly." });

    const userId = typeof existing.json === "string" && existing.json ? existing.json : null;
    if (purpose === "signup" && userId) return res.status(409).json({ error: "This email already has an account. Sign in instead." });
    if (purpose !== "signup" && !userId) return res.status(200).json({ ok: true, expires_in: c.EXPIRY_MIN * 60 }); // no enumeration

    const day = await rpc("rl_hit", { p_key: "eotp:start:all", p_window_s: 86400, p_max: 300 });
    if (!day.ok) return res.status(503).json({ error: "Try again shortly." });
    if (day.json && day.json.allowed === false) { await audit("eotp.daily_cap_reached", null, {}); return res.status(429).json({ error: "Email codes are busy right now. Please try again later." }); }

    // only the newest code works
    await supa(`/rest/v1/email_otp_requests?email=eq.${encodeURIComponent(email)}&status=eq.sent`, { method: "PATCH", body: { status: "expired" } });
    const code = c.makeCode();
    const ins = await supa("/rest/v1/email_otp_requests", { method: "POST", headers: { Prefer: "return=representation" }, body: { email, purpose, user_id: userId, code_hash: c.hashCode(email, code), expires_at: new Date(Date.now() + c.EXPIRY_MIN * 60000).toISOString() } });
    const row = ins.ok && Array.isArray(ins.json) ? ins.json[0] : null;
    if (!row) return res.status(500).json({ error: "Something went wrong." });
    try {
      await sendEmail({ to: email, subject: `BAID X code: ${code}`, footer: FOOTER,
        text: `Your BAID X code is ${code}\n\nEnter it to ${WHAT[purpose]}. It works for ${c.EXPIRY_MIN} minutes.\n\nNever share this code. BAID X staff will never ask you for it.` });
    } catch (e) {
      await Promise.all([
        supa(`/rest/v1/email_otp_requests?id=eq.${row.id}`, { method: "PATCH", body: { status: "failed" } }),
        audit("eotp.start_failed", row.id, { kind: e && e.kind, status: e && e.status, detail: e && e.detail, purpose, email: c.maskEmail(email) }),
      ]);
      return res.status(502).json({ error: "We couldn't email the code. Try again shortly." });
    }
    await audit("eotp.started", row.id, { purpose, email: c.maskEmail(email) });
    return res.status(200).json({ ok: true, expires_in: c.EXPIRY_MIN * 60 });
  } catch { return res.status(500).json({ error: "Something went wrong." }); }
};
