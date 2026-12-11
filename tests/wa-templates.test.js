// WhatsApp template library (api/_lib/messaging/wa-library.js): template wording rules, per-member filling and suggestions,
// sending one template to one member from Mission Control, Zend sync, and the hourly automations. No real network.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { install, reply, env, run } = require("./_mock");
const lib = require("../api/_lib/messaging/wa-library");
const { syncLibrary, statusOf } = require("../api/_lib/messaging/wa-sync");
const admin = require("../api/messaging-admin");
const scheduler = require("../api/sms-scheduler");
const has = (u, s) => u.includes(s);
const A = { authorization: "Bearer t" };
const post = (body) => run(admin, { method: "POST", headers: A, body });
const staffOk = [(u) => has(u, "admin_sms_overview"), reply(200, {})];
const who = (can) => [(u) => has(u, "platform_whoami"), reply(200, { can })];
const userRoute = [(u) => has(u, "/auth/v1/user"), reply(200, { id: "admin-1" })];
const aud = [(u) => has(u, "audit_logs"), reply(201)];
const rl = (ok = true) => [(u) => has(u, "rl_hit"), reply(200, { allowed: ok })];
const UID = "11111111-2222-3333-4444-555555555555";
const CTX = { user_id: UID, role: "worker", account_status: "active", name: "KWAME MENSAH", phone: "0241234567", opted_out: false, verification: "pending_verification", rejection_reason: null,
  missing_docs: ["a photo of the front of your Ghana Card", "a photo of the back of your Ghana Card"], missing_profile: ["a profile photo or logo"], plan: null, created_at: "2026-01-01T00:00:00Z", last_sign_in_at: new Date().toISOString(), jobs_posted: 0, sends: {} };
const ctxRoute = (ctx = CTX) => [(u) => has(u, "rpc/wa_member_context"), reply(200, ctx)];
const tplRow = (st = "approved") => [(u) => has(u, "/rest/v1/wa_templates?key=eq."), reply(200, [{ key: "verify_finish", zend_id: "zid-1", wa_status: st }])];

/* ---------- the library itself ---------- */
test("library: unique keys and Zend names; every variable used in both texts; no emoji; WhatsApp text never starts or ends with a variable", () => {
  const keys = new Set(), names = new Set();
  for (const t of lib.T) {
    assert.ok(!keys.has(t.key) && !names.has(t.zend), t.key); keys.add(t.key); names.add(t.zend);
    const waVars = [...t.wa.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]), smsVars = [...t.sms.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(waVars)].sort(), t.vars.map(([k]) => k).sort(), `${t.key}: WhatsApp variables`);
    assert.deepEqual([...new Set(smsVars)].sort(), t.vars.map(([k]) => k).sort(), `${t.key}: SMS variables`);
    assert.ok(!/^\s*\{\{/.test(t.wa) && !/\}\}\s*\.?\s*$/.test(t.wa), `${t.key}: variable at an edge`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(t.wa + t.sms + t.label), `${t.key}: emoji`);
    assert.ok(t.wa.length <= 1024 && t.sms.length <= 320, `${t.key}: length`);
    assert.ok(["transactional", "marketing"].includes(t.category) && lib.CATS.some(([c]) => c === t.cat), t.key);
    assert.ok(/^baidx_[a-z0-9_]+$/.test(t.zend), t.key);
  }
  assert.ok(lib.T.length >= 25, "a real library");
  assert.equal(lib.BY_KEY.general.zend, "baidx_announce_v2", "custom message reuses the approved announce template");
});
test("library: the automations in code are exactly the ones the database seeds and selects", () => {
  const sql = fs.readFileSync(path.join(__dirname, "../supabase/phase32_wa_templates.sql"), "utf8");
  const seeded = [...sql.matchAll(/\('([a-z_]+)', \d+, \d+, \d+\)/g)].map((m) => m[1]).sort();
  const selected = [...sql.slice(sql.indexOf("function public.wa_auto_candidates")).matchAll(/when '([a-z_]+)' then/g)].map((m) => m[1]).sort();
  assert.deepEqual(seeded, [...lib.AUTO_KEYS].sort()); assert.deepEqual(selected, [...lib.AUTO_KEYS].sort());
  assert.match(sql, /enabled boolean not null default false/, "automations start OFF");
  assert.match(sql, /'wa_automations_enabled', 'false'::jsonb/, "master switch starts OFF");
  assert.doesNotMatch(sql, /\bdrop table\b|\bdelete from\b|\btruncate\b/i, "additive only");
});
test("filling: first name, what is missing, dates; suggestions match the member's situation", () => {
  const d = lib.defaults(lib.BY_KEY.verify_finish, CTX);
  assert.equal(d.name, "Kwame"); assert.equal(d.missing, "a photo of the front of your Ghana Card and a photo of the back of your Ghana Card");
  assert.equal(lib.defaults(lib.BY_KEY.verify_finish, { ...CTX, name: "" }).name, "there");
  assert.match(lib.defaults(lib.BY_KEY.verify_deadline, CTX).deadline, /^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
  const sug = lib.suggestions(CTX).map((s) => s.key);
  assert.ok(sug.includes("verify_finish") && sug.includes("profile_photo")); assert.ok(!sug.includes("verify_resubmit") && !sug.includes("verify_approved"));
  const later = lib.suggestions({ ...CTX, sends: { verify_finish: { n: 1, last: "2026-12-01T00:00:00Z" } } }).map((s) => s.key);
  assert.ok(later.includes("verify_deadline"), "already reminded: suggest a deadline");
  const rs = lib.suggestions({ ...CTX, verification: "resubmit_required", rejection_reason: "Photo is blurry" });
  assert.ok(rs.some((s) => s.key === "verify_resubmit")); assert.equal(lib.defaults(lib.BY_KEY.verify_resubmit, { ...CTX, rejection_reason: "Photo is blurry" }).reason, "Photo is blurry");
  const grace = { ...CTX, plan: { tier: "pro", status: "grace_period", grace_until: "2026-12-20T00:00:00Z" } };
  assert.ok(lib.suggestions(grace).some((s) => s.key === "plan_grace")); assert.equal(lib.defaults(lib.BY_KEY.plan_grace, grace).plan, "Pro");
});
test("values: one line, no control characters, no {{ }}, at most 200 characters; every value required", () => {
  const t = lib.BY_KEY.verify_resubmit;
  assert.deepEqual(lib.checkParams(t, { name: " Ama\n\tSerwaa ", reason: "x".repeat(300) }).params, { name: "Ama Serwaa", reason: "x".repeat(200) });
  assert.ok(lib.checkParams(t, { name: "Ama", reason: "  " }).error);
  assert.ok(lib.checkParams(t, { name: "Ama", reason: "see {{other}}" }).error);
  assert.equal(lib.render(t.sms, { name: "Ama", reason: "Blurry photo" }, true), "BAID X: Hello Ama, we could not approve your verification yet. What to fix: Blurry photo. Upload again at www.baid-x.com");
});

/* ---------- sync with Zend ---------- */
test("sync: reads statuses, submits only templates missing on Zend (each once), never resubmits an existing name", async () => {
  assert.equal(statusOf(null), "not_submitted"); assert.equal(statusOf({ status: "active", is_whatsapp_approved: true }), "approved");
  assert.equal(statusOf({ status: "pending_approval" }), "pending"); assert.equal(statusOf({ status: "rejected" }), "rejected");
  const posts = [];
  const req = async (p, o = {}) => { if (o.method === "POST") { posts.push(o.body.name); return { json: { id: "new-" + o.body.name, status: "pending_approval" } }; } return { json: { templates: [{ id: "a1", name: "baidx_announce_v2", status: "active", is_whatsapp_approved: true }, { id: "n1", name: "baidx_verify_finish", status: "pending_approval" }], total: 2 } }; };
  const ro = await syncLibrary({ submit: false, req });
  assert.equal(posts.length, 0, "refresh only reads");
  assert.equal(ro.rows.find((r) => r.key === "general").wa_status, "approved"); assert.equal(ro.rows.find((r) => r.key === "verify_resume"), undefined);
  assert.equal(ro.rows.find((r) => r.key === "verify_deadline").wa_status, "not_submitted");
  const out = await syncLibrary({ submit: true, req });
  assert.equal(posts.length, lib.T.length - 2); assert.ok(!posts.includes("baidx_announce_v2") && !posts.includes("baidx_verify_finish"));
  assert.equal(out.rows.find((r) => r.key === "verify_deadline").zend_id, "new-baidx_verify_deadline");
});

/* ---------- Mission Control: one member ---------- */
test("wa_member: needs users:VIEW; returns suggestions, filled values, masked phone, history", async () => {
  env({ MESSAGING_LIVE: "true" });
  install([staffOk, who([]), userRoute]); assert.equal((await post({ action: "wa_member", user_id: UID })).status, 403);
  install([staffOk, who(["users:VIEW"]), ctxRoute(), [(u) => has(u, "wa_templates?select"), reply(200, [{ key: "verify_finish", wa_status: "approved" }])], [(u) => has(u, "notification_logs?user_id"), reply(200, [{ status: "sent", meta: { wa_template: "verify_finish", source: "auto", whatsapp: true }, created_at: "2026-12-10T10:00:00Z" }])]]);
  const r = await post({ action: "wa_member", user_id: UID });
  assert.equal(r.status, 200); assert.ok(r.json.suggestions.some((s) => s.key === "verify_finish")); assert.equal(r.json.defaults.verify_finish.name, "Kwame");
  assert.ok(!JSON.stringify(r.json).includes("0241234567") && !JSON.stringify(r.json).includes("241234567"), "full number never returned");
  assert.equal(r.json.history[0].source, "auto"); assert.equal(r.json.wa_status.verify_finish, "approved");
});
test("wa_send: WhatsApp with the approved template and the SMS text as fallback; logged once; audit", async () => {
  env({ MESSAGING_LIVE: "true" });
  const logs = [];
  const calls = install([staffOk, who(["users:EDIT"]), userRoute, aud, rl(), ctxRoute(), tplRow("approved"),
    [(u, o) => has(u, "notification_logs") && o.method === "POST", (u, o) => { logs.push(JSON.parse(o.body)); return reply(201); }],
    [(u) => has(u, "notification_logs?user_id"), reply(200, [])],
    [(u, o) => has(u, "zend.test/messages") && o.method === "POST", reply(200, { id: "msg-9", status: "pending" })]]);
  const r = await post({ action: "wa_send", user_id: UID, key: "verify_finish", params: { name: "Kwame", missing: "your Ghana Card" } });
  assert.equal(r.status, 200); assert.equal(r.json.whatsapp, true);
  const sent = calls.filter((c) => has(c.url, "zend.test/messages") && c.method === "POST");
  assert.equal(sent.length, 1, "attempted once");
  assert.deepEqual(sent[0].body.preferred_channels, ["whatsapp", "sms"]); assert.equal(sent[0].body.template_id, "zid-1");
  assert.deepEqual(sent[0].body.template_params, { name: "Kwame", missing: "your Ghana Card" });
  assert.match(sent[0].body.body, /^BAID X: Hello Kwame, your account is not verified yet\. Still needed: your Ghana Card\./);
  assert.equal(sent[0].body.to, "+233241234567");
  assert.equal(logs.length, 1); assert.equal(logs[0].meta.wa_template, "verify_finish"); assert.equal(logs[0].meta.source, "admin"); assert.equal(logs[0].provider_ref, "msg-9");
});
test("wa_send: SMS only until WhatsApp approves; refuses opted-out members, missing values, double sends, no permission, live off", async () => {
  env({ MESSAGING_LIVE: "true" });
  const zend = [(u, o) => has(u, "zend.test/messages") && o.method === "POST", reply(200, { id: "m", status: "pending" })], nl = [(u, o) => has(u, "notification_logs") && o.method === "POST", reply(201)], none = [(u) => has(u, "notification_logs?user_id"), reply(200, [])];
  let calls = install([staffOk, who(["users:EDIT"]), userRoute, aud, rl(), ctxRoute(), tplRow("pending"), nl, none, zend]);
  let r = await post({ action: "wa_send", user_id: UID, key: "verify_finish", params: { name: "Kwame", missing: "x" } });
  assert.equal(r.status, 200); assert.equal(r.json.whatsapp, false);
  const b = calls.find((c) => has(c.url, "zend.test/messages")).body; assert.deepEqual(b.preferred_channels, ["sms"]); assert.equal(b.template_id, undefined);

  calls = install([staffOk, who(["users:EDIT"]), userRoute, aud, rl(), ctxRoute({ ...CTX, opted_out: true }), tplRow(), nl, none, zend]);
  r = await post({ action: "wa_send", user_id: UID, key: "verify_finish", params: { name: "Kwame", missing: "x" } });
  assert.equal(r.status, 409); assert.ok(!calls.some((c) => has(c.url, "zend.test")), "opted out: nothing sent");

  calls = install([staffOk, who(["users:EDIT"]), userRoute, aud, rl(), ctxRoute(), tplRow(), nl, none, zend]);
  assert.equal((await post({ action: "wa_send", user_id: UID, key: "verify_finish", params: { name: "Kwame" } })).status, 400);
  assert.equal((await post({ action: "wa_send", user_id: UID, key: "nope", params: {} })).status, 400);
  assert.equal((await post({ action: "wa_send", user_id: "x", key: "verify_finish", params: {} })).status, 400);

  calls = install([staffOk, who(["users:EDIT"]), userRoute, aud, rl(), ctxRoute(), tplRow(), nl, [(u) => has(u, "notification_logs?user_id"), reply(200, [{ id: "recent" }])], zend]);
  assert.equal((await post({ action: "wa_send", user_id: UID, key: "verify_finish", params: { name: "K", missing: "x" } })).status, 409, "double click");
  assert.ok(!calls.some((c) => has(c.url, "zend.test")));

  install([staffOk, who(["users:VIEW"]), userRoute]);
  assert.equal((await post({ action: "wa_send", user_id: UID, key: "verify_finish", params: { name: "K", missing: "x" } })).status, 403);
  env();
  calls = install([staffOk, who(["users:EDIT"]), userRoute]);
  assert.equal((await post({ action: "wa_send", user_id: UID, key: "verify_finish", params: { name: "K", missing: "x" } })).status, 409, "live off");
});
test("wa_auto_save / wa_auto_master / wa_sync need finance:ADMINISTER and check their input", async () => {
  env({ MESSAGING_LIVE: "true" });
  install([staffOk, who(["users:EDIT"]), userRoute]);
  for (const action of ["wa_auto_save", "wa_auto_master", "wa_sync"]) assert.equal((await post({ action, key: "verify_finish", enabled: true })).status, 403, action);
  const patches = [];
  install([staffOk, who(["finance:ADMINISTER"]), userRoute, aud, [(u, o) => has(u, "wa_automations?key=eq.") && o.method === "PATCH", (u, o) => { patches.push(JSON.parse(o.body)); return reply(200, [{ key: "verify_finish" }]); }]]);
  assert.equal((await post({ action: "wa_auto_save", key: "payment_received", enabled: true, delay_days: 1, cooldown_days: 1, max_sends: 1 })).status, 400, "not an automation");
  assert.equal((await post({ action: "wa_auto_save", key: "verify_finish", enabled: true, delay_days: -1, cooldown_days: 1, max_sends: 1 })).status, 400);
  assert.equal((await post({ action: "wa_auto_save", key: "verify_finish", enabled: true, delay_days: 2, cooldown_days: 5, max_sends: 3 })).status, 200);
  assert.deepEqual({ ...patches[0], updated_at: 0 }, { enabled: true, delay_days: 2, cooldown_days: 5, max_sends: 3, updated_at: 0, updated_by: "admin-1" });
});

/* ---------- automations ---------- */
const SECRET = "s3cret";
const secretRoute = [(u) => has(u, "app_secrets"), reply(200, [{ v: SECRET }])];
test("scheduler wa_auto: sends each rule's template to the members it fits, filled from their profile; skips when the master switch is off", async () => {
  env({ MESSAGING_LIVE: "true" });
  const patches = [], logs = [];
  const job = { id: "job-1", kind: "wa_auto", payload: {} };
  const base = [secretRoute, [(u) => has(u, "sms_jobs_claim"), reply(200, [job])], [(u, o) => has(u, "/rest/v1/sms_jobs?id=") && o.method === "PATCH", (u, o) => { patches.push(JSON.parse(o.body)); return reply(204); }], aud, rl()];
  let calls = install([...base, [(u) => has(u, "wa_automations_enabled"), reply(200, [{ value: false }])]]);
  await run(scheduler, { method: "POST", headers: { "x-push-secret": SECRET }, body: {} });
  assert.equal(patches[0].status, "skipped"); assert.ok(!calls.some((c) => has(c.url, "zend.test")));

  patches.length = 0;
  calls = install([...base, [(u) => has(u, "wa_automations_enabled"), reply(200, [{ value: true }])], [(u) => has(u, "wa_automations?enabled=eq.true"), reply(200, [{ key: "verify_finish" }])],
    [(u) => has(u, "rpc/wa_auto_candidates"), reply(200, [UID])], ctxRoute(), tplRow("approved"),
    [(u, o) => has(u, "notification_logs") && o.method === "POST", (u, o) => { logs.push(JSON.parse(o.body)); return reply(201); }],
    [(u, o) => has(u, "zend.test/messages") && o.method === "POST", reply(200, { id: "auto-1", status: "pending" })]]);
  await run(scheduler, { method: "POST", headers: { "x-push-secret": SECRET }, body: {} });
  const sent = calls.filter((c) => has(c.url, "zend.test/messages"));
  assert.equal(sent.length, 1); assert.equal(sent[0].body.template_params.name, "Kwame"); assert.match(sent[0].body.template_params.missing, /Ghana Card/);
  assert.equal(logs[0].meta.source, "auto"); assert.equal(patches[0].status, "sent"); assert.equal(patches[0].result.verify_finish.sent, 1);
});
