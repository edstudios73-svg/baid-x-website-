// Sends one library template to one member: WhatsApp first when that template is approved, otherwise (or when the member is
// not on WhatsApp) the SMS text. Used by Mission Control (source "admin") and the automations (source "auto"). Attempted once,
// never resent; every send is written to notification_logs with meta.wa_template so the member's history and the automations'
// cooldowns can see it. Members who switched text messages off (notification_preferences.sms_enabled) are never messaged.
const { supa, rpc, maskPhone } = require("./route");
const { sendMessage } = require("./messages");
const { normalizeGhanaPhone } = require("./phone");
const { BY_KEY, defaults, checkParams, render } = require("./wa-library");

const memberContext = async (userId) => { const r = await rpc("wa_member_context", { p_user: userId }); return r.ok && r.json && typeof r.json === "object" ? r.json : null; };
async function templateRow(key) {
  const r = await supa(`/rest/v1/wa_templates?key=eq.${encodeURIComponent(key)}&select=key,zend_id,wa_status`);
  return r.ok && Array.isArray(r.json) && r.json[0] ? r.json[0] : null;
}

// Returns { sent: true, ... } or { sent: false, reason } (reason is a short code; nothing was sent unless sent is true).
async function sendToMember({ userId, key, params: raw, source = "admin", actor = null, ctx: given = null }) {
  const t = BY_KEY[key];
  if (!t) return { sent: false, reason: "UNKNOWN_TEMPLATE" };
  const ctx = given || (await memberContext(userId));
  if (!ctx) return { sent: false, reason: "NO_MEMBER" };
  if (ctx.opted_out) return { sent: false, reason: "OPTED_OUT" };
  if (source === "auto" && ctx.account_status !== "active") return { sent: false, reason: "NOT_ACTIVE" };
  const phone = normalizeGhanaPhone(ctx.phone);
  if (!phone) return { sent: false, reason: "NO_PHONE" };
  const chk = checkParams(t, raw || defaults(t, ctx));
  if (chk.error) return { sent: false, reason: "MISSING_VALUE", error: chk.error };
  const row = await templateRow(key), approved = !!(row && row.zend_id && row.wa_status === "approved");
  const text = render(t.sms, chk.params, true).slice(0, 1600);
  const log = { user_id: userId, channel: "sms", provider: "zend", meta: { wa_template: key, source, to: maskPhone(phone), whatsapp: approved, ...(actor ? { by: actor } : {}) } };
  try {
    const r = await sendMessage({ to: phone, message: text, whatsapp: approved ? { templateId: row.zend_id, params: chk.params } : null });
    await supa("/rest/v1/notification_logs", { method: "POST", body: { ...log, status: r.queued ? "queued" : "sent", provider_ref: r.jobId, meta: { ...log.meta, channels: r.channels, estimated_cost: r.estimatedCost } } });
    return { sent: true, message_id: r.jobId, channels: r.channels, whatsapp: approved, to: maskPhone(phone) };
  } catch (e) {
    const kind = (e && e.kind) || "ERROR";
    await supa("/rest/v1/notification_logs", { method: "POST", body: { ...log, status: "failed", error: kind } });
    return { sent: false, reason: kind, maybe_sent: kind === "TIMEOUT" || kind === "NETWORK" };
  }
}
module.exports = { sendToMember, memberContext, templateRow };
