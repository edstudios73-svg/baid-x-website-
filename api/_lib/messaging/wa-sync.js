// Keeps the WhatsApp template library (wa-library.js) in step with Zend: reads every template on the account, submits the
// ones that are missing (POST /templates, once each: a template name is unique, so a name already on Zend is never sent again)
// and reports each one's approval status. Rows are written to public.wa_templates by the caller.
const { request } = require("./client");
const { T, zendBody } = require("./wa-library");

const statusOf = (z) => (!z ? "not_submitted" : z.is_whatsapp_approved === true ? "approved" : /reject/i.test(String(z.status || "")) ? "rejected" : "pending");

async function listZend(req = request) {
  const out = [];
  for (let page = 0; page < 10; page++) {
    const j = (await req(`/templates?limit=100&offset=${page * 100}`)).json || {};
    const list = Array.isArray(j.templates) ? j.templates : [];
    out.push(...list);
    if (list.length < 100 || (Number.isInteger(j.total) && out.length >= j.total)) break;
  }
  return out;
}

// submit: true also creates the missing ones. Returns one row per library template.
async function syncLibrary({ submit = false, req = request } = {}) {
  const byName = new Map((await listZend(req)).map((z) => [z.name, z]));
  const rows = [], errors = [];
  for (const t of T) {
    let z = byName.get(t.zend) || null;
    if (!z && submit) {
      try { z = (await req("/templates", { method: "POST", body: zendBody(t) })).json || null; }
      catch (e) { errors.push({ key: t.key, kind: (e && e.kind) || "ERROR", message: String((e && e.message) || "").slice(0, 200) }); }
    }
    rows.push({ key: t.key, zend_name: t.zend, zend_id: z && z.id ? String(z.id) : null, wa_status: statusOf(z), checked_at: new Date().toISOString() });
  }
  return { rows, errors };
}
module.exports = { syncLibrary, statusOf, listZend };
