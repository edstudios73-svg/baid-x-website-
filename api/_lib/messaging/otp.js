// Sign-in codes through Zend OTP (POST /otp/send, POST /otp/{id}/verify). BAID X never generates, stores, compares or expires
// codes: only Zend's OTP id is kept (sasusync_otp_requests.otp_id; the table keeps its old name). There is no test mode.
// Channels: SMS and WhatsApp together by default (ZEND_OTP_CHANNEL=both). Zend makes its own code for each send, so the
// person gets one code by SMS and one on WhatsApp, and either one works. ZEND_OTP_CHANNEL=sms or =whatsapp sends on one only.
const { cfg, requireLive } = require("./config");
const { request } = require("./client");
const { MessagingError } = require("./errors");
const { normalizeGhanaPhone } = require("./phone");

const APP = "baid_x"; // an identifier, as in Zend's examples (no spaces)
const EXPIRY_MIN = 5, LENGTH = 6;

async function sendOne(phone, channel) {
  const r = await request("/otp/send", { method: "POST", body: { phone_number: `+${phone}`, app: APP, channel, expiry: EXPIRY_MIN, length: LENGTH } });
  if (r.json.id === undefined || r.json.id === null) throw new MessagingError("UNEXPECTED", r.status, "no OTP id returned");
  return String(r.json.id);
}

// Sends on every configured channel at once. Succeeds when at least one channel accepted the code; sent lists those
// (each with Zend's otp id), failed lists the others with the error kind. Throws only when every channel failed.
async function generateOtp({ to }) {
  requireLive("Sign-in codes");
  const phone = normalizeGhanaPhone(to);
  if (!phone) throw new MessagingError("BAD_PHONE", 0, "invalid number");
  const channels = cfg().otpChannels;
  const results = await Promise.allSettled(channels.map((c) => sendOne(phone, c)));
  const sent = [], failed = [];
  results.forEach((r, i) => { if (r.status === "fulfilled") sent.push({ channel: channels[i], otpId: r.value }); else failed.push({ channel: channels[i], kind: (r.reason && r.reason.kind) || "ERROR", status: (r.reason && r.reason.status) || 0, detail: (r.reason && r.reason.detail) || "" }); });
  if (!sent.length) {
    const r0 = results[0].reason, e = r0 instanceof MessagingError ? r0 : new MessagingError("UNEXPECTED", 0, "no channel accepted the code");
    e.failed = failed; // Zend's own reason per channel (scrubbed), for the audit log
    throw e;
  }
  return { otpId: sent[0].otpId, sent, failed };
}

// Success ONLY when Zend answers success === true. A wrong code is an answer, not an exception.
// Reasons match what the phone sign-in routes already handle: verified | wrong_code | expired | no_pending_code.
async function verifyOtp({ otpId, code }) {
  requireLive("Sign-in codes");
  if (!/^\d{4,8}$/.test(String(code || ""))) return { verified: false, reason: "wrong_code", attemptsRemaining: null };
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(otpId || ""))) return { verified: false, reason: "no_pending_code", attemptsRemaining: null };
  const r = await request(`/otp/${encodeURIComponent(String(otpId))}/verify`, { method: "POST", body: { code: String(code) }, answer4xx: true });
  const j = r.json || {}, verified = r.status < 300 && j.success === true;
  const left = Number.isInteger(j.attempts_remaining) ? j.attempts_remaining : null;
  const msg = String(j.message || "").toLowerCase();
  const reason = verified ? "verified" : r.status === 404 ? "no_pending_code" : msg.includes("expire") || left === 0 ? "expired" : msg.includes("already") ? "already_verified" : "wrong_code";
  return { verified, reason, attemptsRemaining: left };
}

async function otpStatus(otpId) { requireLive("Sign-in codes"); return (await request(`/otp/${encodeURIComponent(String(otpId))}/status`)).json; }
module.exports = { generateOtp, verifyOtp, otpStatus, APP, EXPIRY_MIN };
