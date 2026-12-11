// The WhatsApp template library used from Mission Control (one member at a time) and by the automations.
// Each entry is one Zend template (https://tryzend.com/docs/templates) that WhatsApp approves on its own, plus the SMS text
// Zend sends instead when the member is not on WhatsApp. Variables are plain text, filled per member from wa_member_context
// (see supabase/phase32_wa_templates.sql); staff can change every value before sending. Wording rules: plain, professional,
// no emoji, a fixed sentence before and after every variable (WhatsApp rejects templates that start or end with one).
const { cleanName } = require("./templates");

const SITE = "https://www.baid-x.com", HELP = "https://www.baid-x.com/contact.html";
const CATS = [["verification", "Verification"], ["profile", "Profile"], ["plans", "Plans and payments"], ["deadlines", "Tasks and deadlines"], ["work", "Jobs and work"], ["feedback", "Feedback and support"], ["general", "General"]];
const ROLE_CLIENT = ["company", "business", "individual-employer", "project-manager"];

const DAY = 86400000;
const fmtDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" });
const inDays = (n) => fmtDate(Date.now() + n * DAY);
const daysSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / DAY : 0);
const listText = (a) => (!a || !a.length ? "" : a.length === 1 ? a[0] : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const TIER = { access: "Access", pro: "Pro", premium: "Premium", enterprise: "Enterprise" };
const tierName = (t) => TIER[t] || (t ? String(t).replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "");
// first name only, tidied ("KWAME MENSAH" -> "Kwame"); "there" when the profile has no name
function firstName(raw) {
  const n = cleanName(raw);
  if (!n) return "there";
  const t = n === n.toUpperCase() || n === n.toLowerCase() ? n.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : n;
  return t.split(" ")[0];
}
const sent = (ctx, key) => (ctx.sends && ctx.sends[key]) || null;

// label: what staff see; when: shown under the label; vars: [name, label shown on the form]
// fill(ctx): default values; suggest(ctx): a short reason when this template fits the member now, else null
const T = [
  { key: "verify_finish", cat: "verification", label: "Finish verification", when: "Documents for verification are still missing",
    vars: [["name", "First name"], ["missing", "What is missing"]],
    wa: "Hello {{name}}, your BAID X account is not verified yet. Still needed: {{missing}}. Verified members are trusted first and get more work. You can finish it in your BAID X profile at " + SITE,
    sms: "BAID X: Hello {name}, your account is not verified yet. Still needed: {missing}. Finish it at www.baid-x.com",
    fill: (c) => ({ missing: listText(c.missing_docs) || "your verification documents" }),
    suggest: (c) => (c.verification === "pending_verification" && (c.missing_docs || []).length ? `Verification not finished: ${listText(c.missing_docs)} missing` : null),
    auto: { delay: 2, cooldown: 5, max: 3, help: "Members still missing verification documents this many days after joining." } },
  { key: "verify_deadline", cat: "verification", label: "Verification deadline", when: "Give a date to finish verification by",
    vars: [["name", "First name"], ["deadline", "Deadline"], ["missing", "What is missing"]],
    wa: "Hello {{name}}, please finish your BAID X verification by {{deadline}}. Still needed: {{missing}}. You can do it in your BAID X profile at " + SITE,
    sms: "BAID X: Hello {name}, please finish your verification by {deadline}. Still needed: {missing}. www.baid-x.com",
    fill: (c) => ({ deadline: inDays(7), missing: listText(c.missing_docs) || "your verification documents" }),
    suggest: (c) => (c.verification === "pending_verification" && (c.missing_docs || []).length && sent(c, "verify_finish") ? `Reminded on ${fmtDate(sent(c, "verify_finish").last)} and still not finished` : null) },
  { key: "verify_resubmit", cat: "verification", label: "Fix verification documents", when: "Verification sent back for changes",
    vars: [["name", "First name"], ["reason", "What to fix"]],
    wa: "Hello {{name}}, we could not approve your BAID X verification yet. What to fix: {{reason}}. Please upload the corrected documents in your BAID X profile at " + SITE,
    sms: "BAID X: Hello {name}, we could not approve your verification yet. What to fix: {reason}. Upload again at www.baid-x.com",
    fill: (c) => ({ reason: c.rejection_reason || "" }),
    suggest: (c) => (c.verification === "resubmit_required" ? "Verification sent back for changes" : null),
    auto: { delay: 1, cooldown: 4, max: 3, help: "Members whose verification was sent back and who have not changed anything for this many days." } },
  { key: "verify_in_review", cat: "verification", label: "Verification in review", when: "Documents received, waiting for our team",
    vars: [["name", "First name"]],
    wa: "Hello {{name}}, thank you for sending your documents. Your BAID X verification is now with our team for review, and we will let you know as soon as it is done.",
    sms: "BAID X: Hello {name}, thank you for sending your documents. Your verification is with our team and we will let you know when it is done.",
    suggest: (c) => (c.verification === "pending_verification" && !(c.missing_docs || []).length ? "All documents in, waiting for review" : null) },
  { key: "verify_approved", cat: "verification", label: "Verification approved", when: "Tell the member they are verified",
    vars: [["name", "First name"]],
    wa: "Good news, {{name}}. Your BAID X account is now verified, and your profile shows as verified to everyone on BAID X. See it at " + SITE,
    sms: "BAID X: Good news, {name}. Your account is now verified. See it at www.baid-x.com",
    suggest: (c) => (c.verification === "verified" && !sent(c, "verify_approved") ? "Verified, not told on WhatsApp yet" : null) },
  { key: "verify_rejected", cat: "verification", label: "Verification not approved", when: "Verification rejected, with the reason",
    vars: [["name", "First name"], ["reason", "Reason"]],
    wa: "Hello {{name}}, your BAID X verification was not approved. Reason: {{reason}}. If you think this is a mistake, please contact us at " + HELP,
    sms: "BAID X: Hello {name}, your verification was not approved. Reason: {reason}. Questions? www.baid-x.com/contact.html",
    fill: (c) => ({ reason: c.rejection_reason || "" }),
    suggest: (c) => (c.verification === "rejected" ? "Verification rejected" : null) },

  { key: "profile_photo", cat: "profile", label: "Add a profile photo", when: "No photo or logo yet",
    vars: [["name", "First name"]],
    wa: "Hello {{name}}, your BAID X profile has no photo yet. Profiles with a clear photo or logo get more replies. You can add one in your BAID X profile at " + SITE,
    sms: "BAID X: Hello {name}, your profile has no photo yet. Profiles with a photo get more replies. Add one at www.baid-x.com",
    suggest: (c) => ((c.missing_profile || []).includes("a profile photo or logo") ? "No profile photo or logo" : null),
    auto: { delay: 3, cooldown: 14, max: 2, help: "Members with no photo or logo this many days after joining." } },
  { key: "profile_complete", cat: "profile", label: "Complete the profile", when: "Profile details missing",
    vars: [["name", "First name"], ["missing", "What is missing"]],
    wa: "Hello {{name}}, your BAID X profile is missing {{missing}}. A complete profile helps people find and trust you. You can update it at " + SITE,
    sms: "BAID X: Hello {name}, your profile is missing {missing}. Update it at www.baid-x.com",
    fill: (c) => ({ missing: listText(c.missing_profile) || "a few details" }),
    suggest: (c) => ((c.missing_profile || []).length ? `Profile missing ${listText(c.missing_profile)}` : null) },

  { key: "plan_renewal", cat: "plans", label: "Plan renews soon", when: "Paid plan renews in the next few days",
    vars: [["name", "First name"], ["plan", "Plan"], ["date", "Renewal date"]],
    wa: "Hello {{name}}, your BAID X {{plan}} plan renews on {{date}}. Please make sure your payment method is ready so nothing stops. You can manage it at " + SITE,
    sms: "BAID X: Hello {name}, your {plan} plan renews on {date}. Make sure your payment is ready. www.baid-x.com",
    fill: (c) => ({ plan: tierName(c.plan && c.plan.tier), date: c.plan && c.plan.period_end ? fmtDate(c.plan.period_end) : "" }),
    suggest: (c) => (c.plan && c.plan.status === "active" && !c.plan.cancel && c.plan.period_end && new Date(c.plan.period_end) - Date.now() < 7 * DAY && new Date(c.plan.period_end) > Date.now() ? `Plan renews ${fmtDate(c.plan.period_end)}` : null),
    auto: { delay: 3, cooldown: 20, max: 12, help: "Paid plans renewing within this many days (the waiting period counts days before renewal)." } },
  { key: "plan_grace", cat: "plans", label: "Payment failed, plan at risk", when: "Plan in its 7-day grace period",
    vars: [["name", "First name"], ["plan", "Plan"], ["deadline", "Pay by"]],
    wa: "Hello {{name}}, we could not renew your BAID X {{plan}} plan. Please pay by {{deadline}} to keep your plan and its benefits. You can pay at " + SITE,
    sms: "BAID X: Hello {name}, we could not renew your {plan} plan. Pay by {deadline} to keep it. www.baid-x.com",
    fill: (c) => ({ plan: tierName(c.plan && c.plan.tier), deadline: c.plan && c.plan.grace_until ? fmtDate(c.plan.grace_until) : inDays(7) }),
    suggest: (c) => (c.plan && c.plan.status === "grace_period" ? "Plan payment failed, in grace period" : null),
    auto: { delay: 0, cooldown: 2, max: 3, help: "Plans in the 7-day grace period after a failed renewal." } },
  { key: "plan_ended", cat: "plans", label: "Plan ended", when: "Plan ended, back on free Access",
    vars: [["name", "First name"], ["plan", "Plan"]],
    wa: "Hello {{name}}, your BAID X {{plan}} plan has ended and your account is now on the free Access plan. You can restart your plan at any time at " + SITE,
    sms: "BAID X: Hello {name}, your {plan} plan has ended and you are on the free Access plan. Restart any time at www.baid-x.com",
    fill: (c) => ({ plan: tierName(c.plan && c.plan.tier) }),
    suggest: (c) => (c.plan && ["suspended", "expired", "cancelled"].includes(c.plan.status) ? "Plan ended" : null) },
  { key: "payment_received", cat: "plans", label: "Payment received", when: "Confirm a payment",
    vars: [["name", "First name"], ["amount", "Amount"], ["item", "What it paid for"]],
    wa: "Hello {{name}}, we received your payment of {{amount}} for {{item}}. Thank you for using BAID X.",
    sms: "BAID X: Hello {name}, we received your payment of {amount} for {item}. Thank you." },
  { key: "withdrawal_paid", cat: "plans", label: "Withdrawal paid", when: "Tell the member their money was sent",
    vars: [["name", "First name"], ["amount", "Amount"]],
    wa: "Hello {{name}}, your BAID X withdrawal of {{amount}} has been paid. It should reach your account shortly.",
    sms: "BAID X: Hello {name}, your withdrawal of {amount} has been paid. It should reach you shortly." },

  { key: "deadline_reminder", cat: "deadlines", label: "Deadline reminder", when: "Something is due soon",
    vars: [["name", "First name"], ["task", "What is due"], ["deadline", "Due by"]],
    wa: "Hello {{name}}, a reminder from BAID X: {{task}} is due by {{deadline}}. Please take care of it in your BAID X account at " + SITE,
    sms: "BAID X: Hello {name}, a reminder: {task} is due by {deadline}. www.baid-x.com",
    fill: () => ({ deadline: inDays(3) }) },
  { key: "deadline_missed", cat: "deadlines", label: "Deadline missed", when: "A deadline has passed",
    vars: [["name", "First name"], ["task", "What was due"]],
    wa: "Hello {{name}}, the deadline for {{task}} on BAID X has passed. Please sign in at " + SITE + " to sort it out as soon as you can.",
    sms: "BAID X: Hello {name}, the deadline for {task} has passed. Please sort it out at www.baid-x.com" },
  { key: "action_needed", cat: "deadlines", label: "Action needed", when: "Ask the member to do something",
    vars: [["name", "First name"], ["task", "What they need to do"]],
    wa: "Hello {{name}}, BAID X needs you to {{task}}. Please sign in at " + SITE + " to do it. Thank you.",
    sms: "BAID X: Hello {name}, we need you to {task}. Sign in at www.baid-x.com. Thank you." },
  { key: "milestone_due", cat: "deadlines", label: "Project milestone due", when: "A milestone on a project is due",
    vars: [["name", "First name"], ["milestone", "Milestone"], ["project", "Project"], ["deadline", "Due by"]],
    wa: "Hello {{name}}, the milestone {{milestone}} on the project {{project}} is due by {{deadline}}. You can check the project on BAID X at " + SITE,
    sms: "BAID X: Hello {name}, the milestone {milestone} on {project} is due by {deadline}. www.baid-x.com",
    fill: () => ({ deadline: inDays(3) }) },

  { key: "jobs_new", cat: "work", category: "marketing", label: "New jobs for you", when: "Point a worker to new jobs",
    vars: [["name", "First name"]],
    wa: "Hello {{name}}, there are new jobs on BAID X that match your skills. Have a look and apply at " + SITE,
    sms: "BAID X: Hello {name}, there are new jobs that match your skills. Apply at www.baid-x.com",
    suggest: (c) => (c.role === "worker" && c.verification === "verified" ? "Verified worker" : null) },
  { key: "job_applicants", cat: "work", label: "Applicants waiting", when: "People applied to the member's job",
    vars: [["name", "First name"], ["job", "Job title"]],
    wa: "Hello {{name}}, people have applied to your job {{job}} on BAID X and are waiting for your reply. You can review them at " + SITE,
    sms: "BAID X: Hello {name}, people applied to your job {job} and are waiting for your reply. www.baid-x.com" },
  { key: "job_post_first", cat: "work", category: "marketing", label: "Post your first job", when: "Client or company with no jobs yet",
    vars: [["name", "First name"]],
    wa: "Hello {{name}}, do you need workers for a site or project? You can post your first job on BAID X for free and hear from verified workers at " + SITE,
    sms: "BAID X: Hello {name}, need workers? Post your first job free at www.baid-x.com",
    suggest: (c) => (ROLE_CLIENT.includes(c.role) && !c.jobs_posted && daysSince(c.created_at) >= 2 ? "No jobs posted yet" : null),
    auto: { delay: 5, cooldown: 30, max: 2, help: "Clients, companies, businesses and project managers with no job this many days after joining." } },
  { key: "application_update", cat: "work", label: "Application update", when: "News on a job they applied for",
    vars: [["name", "First name"], ["job", "Job title"]],
    wa: "Hello {{name}}, there is an update on your application for {{job}} on BAID X. You can see it at " + SITE,
    sms: "BAID X: Hello {name}, there is an update on your application for {job}. www.baid-x.com" },
  { key: "comeback", cat: "work", category: "marketing", label: "We miss you", when: "Has not signed in for a long time",
    vars: [["name", "First name"]],
    wa: "Hello {{name}}, it has been a while since you visited BAID X. There are new jobs, workers and projects waiting for you at " + SITE,
    sms: "BAID X: Hello {name}, it has been a while. New jobs, workers and projects are waiting at www.baid-x.com",
    suggest: (c) => (daysSince(c.last_sign_in_at || c.created_at) > 30 ? "No sign-in for over 30 days" : null),
    auto: { delay: 30, cooldown: 45, max: 3, help: "Members who have not signed in for this many days (at least 7)." } },

  { key: "feedback_request", cat: "feedback", label: "Ask for feedback", when: "Hear how BAID X is working for them",
    vars: [["name", "First name"]],
    wa: "Hello {{name}}, how is BAID X working for you? We read every message and use it to make BAID X better. Tell us at " + HELP,
    sms: "BAID X: Hello {name}, how is BAID X working for you? Tell us at www.baid-x.com/contact.html",
    suggest: (c) => (daysSince(c.created_at) > 14 && !sent(c, "feedback_request") ? "Member for over two weeks" : null) },
  { key: "review_request", cat: "feedback", label: "Leave a review", when: "Work with someone is finished",
    vars: [["name", "First name"], ["other", "Who they worked with"]],
    wa: "Hello {{name}}, your work with {{other}} is finished. Please leave a short review on BAID X so others know who to trust. You can do it at " + SITE,
    sms: "BAID X: Hello {name}, your work with {other} is finished. Please leave a short review at www.baid-x.com" },
  { key: "support_followup", cat: "feedback", label: "Support follow-up", when: "Reply about a support request",
    vars: [["name", "First name"], ["message", "Message"]],
    wa: "Hello {{name}}, this is BAID X support about your request. {{message}}. If you need more help, contact us at " + HELP,
    sms: "BAID X support: Hello {name}. {message}. More help: www.baid-x.com/contact.html" },
  { key: "account_attention", cat: "feedback", label: "Account needs attention", when: "Something on the account needs the member",
    vars: [["name", "First name"], ["reason", "What needs attention"]],
    wa: "Hello {{name}}, your BAID X account needs your attention: {{reason}}. Please sign in at " + SITE + " or contact us at " + HELP,
    sms: "BAID X: Hello {name}, your account needs your attention: {reason}. www.baid-x.com",
    suggest: (c) => (c.account_status && c.account_status !== "active" ? `Account ${c.account_status}` : null) },

  { key: "general", cat: "general", label: "Custom message", when: "Write your own message", zend: "baidx_announce_v2",
    vars: [["message", "Message"]],
    wa: "Hello from BAID X. Here is an update for you:\n\n{{message}}\n\nYou can see more and manage your alerts at " + SITE + ".",
    sms: "BAID X: {message}" },
];
for (const t of T) { t.zend = t.zend || `baidx_${t.key}`; t.category = t.category || "transactional"; }
const BY_KEY = Object.fromEntries(T.map((t) => [t.key, t]));
const AUTO_KEYS = T.filter((t) => t.auto).map((t) => t.key);

// Values sent as WhatsApp variables: one line, no tabs, no long runs of spaces, at most 200 characters (WhatsApp's own rules).
const CTRL = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff]", "g");
function cleanParam(v) {
  return String(v == null ? "" : v).normalize("NFC").replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}
function defaults(t, ctx) {
  const base = { name: firstName(ctx && ctx.name) };
  const out = { ...base, ...(t.fill ? t.fill(ctx || {}) : {}) };
  return Object.fromEntries(t.vars.map(([k]) => [k, cleanParam(out[k])]));
}
// Checks the values staff send. Returns { params } or { error }.
function checkParams(t, raw) {
  const params = {};
  for (const [k, label] of t.vars) {
    const v = cleanParam(raw && raw[k]);
    if (!v) return { error: `Fill in "${label}".` };
    if (/\{\{|\}\}/.test(v)) return { error: `"${label}" can't contain {{ or }}.` };
    params[k] = v;
  }
  return { params };
}
const render = (text, params, sms) => String(text).replace(sms ? /\{(\w+)\}/g : /\{\{(\w+)\}\}/g, (m, k) => (params[k] !== undefined ? params[k] : m));
function suggestions(ctx) {
  const out = [];
  for (const t of T) { if (!t.suggest) continue; try { const why = t.suggest(ctx || {}); if (why) out.push({ key: t.key, why }); } catch { /* a rule never breaks the list */ } }
  return out;
}
// Zend's template body (what POST /templates takes)
function zendBody(t) {
  return { name: t.zend, description: `BAID X: ${t.label}`, category: t.category, variables: t.vars.map(([k]) => ({ name: k, type: "text", required: true })),
    channel_variants: [{ channel: "whatsapp", content: t.wa, footer: "BAID X by Baiden Creatives" }] };
}
// What staff see in Mission Control (no functions)
const publicList = () => T.map((t) => ({ key: t.key, cat: t.cat, label: t.label, when: t.when, vars: t.vars, wa: t.wa, sms: t.sms, zend: t.zend, category: t.category, auto: t.auto || null }));

module.exports = { T, BY_KEY, CATS, AUTO_KEYS, defaults, checkParams, render, suggestions, zendBody, publicList, cleanParam, firstName, listText, fmtDate };
