// Email sign-in codes. Zend's OTP service only covers SMS and WhatsApp, so for email the server makes the code, emails it
// through Zend email, and keeps only an HMAC of it (email_otp_requests.code_hash). 6 digits, 10 minutes, 5 tries, newest only.
const crypto = require("crypto");
const LENGTH = 6, EXPIRY_MIN = 10, MAX_TRIES = 5;
const key = () => process.env.OTP_PEPPER || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const makeCode = () => String(crypto.randomInt(0, 10 ** LENGTH)).padStart(LENGTH, "0");
const hashCode = (email, code) => crypto.createHmac("sha256", key()).update(`${String(email).toLowerCase()}:${code}`).digest("hex");
function sameHash(a, b) {
  const x = Buffer.from(String(a), "hex"), y = Buffer.from(String(b), "hex");
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
const normEmail = (e) => (typeof e === "string" ? e.trim().toLowerCase() : "");
const maskEmail = (e) => { const [u, d] = String(e).split("@"); return d ? `${u.slice(0, 1)}***@${d}` : "***"; };
module.exports = { LENGTH, EXPIRY_MIN, MAX_TRIES, makeCode, hashCode, sameHash, normEmail, maskEmail };
