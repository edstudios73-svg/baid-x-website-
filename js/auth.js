(() => {
  "use strict";
  const { sb, $, $$, esc, toast, ROLES, categoriesFor, loadMe } = window.BX;

  const COUNTRIES = [
    { n: "Ghana", f: "🇬🇭", d: "233" }, { n: "Nigeria", f: "🇳🇬", d: "234" }, { n: "Côte d'Ivoire", f: "🇨🇮", d: "225" },
    { n: "Togo", f: "🇹🇬", d: "228" }, { n: "Burkina Faso", f: "🇧🇫", d: "226" }, { n: "Kenya", f: "🇰🇪", d: "254" },
    { n: "United Kingdom", f: "🇬🇧", d: "44" }, { n: "United States", f: "🇺🇸", d: "1" },
  ];
  const FLOWS = { signup: ["phone", "code", "name", "cat", "pass"], onboard: ["name", "cat"], reset: ["phone", "code", "pass"], login: ["phone", "code"] };
  const OTP_LEN = 6;
  const HOME = "index.html#/home";

  // "Pro" paths (workers, project managers, suppliers) and "Client" paths (home clients, companies) are different joins.
  const GROUPS = {
    pro: { roles: ["worker", "project-manager", "business"], title: "Join as a professional", sub: "Pick how you work on BAID X." },
    client: { roles: ["individual-employer", "company"], title: "Join to hire", sub: "Hiring for your home, or for your company?" },
  };
  const params = new URLSearchParams(location.search);
  let GROUP = GROUPS[params.get("group")] || null;
  let ROLE_KEYS = GROUP ? GROUP.roles : Object.keys(ROLES);
  // with no group in the link, the page opens on the professional / client entry
  // "Get started" / "Create account" (mode=signup) opens straight on all five account types
  const START = GROUP || params.get("mode") === "signup" ? "type" : "entry";
  const S = { role: ROLE_KEYS[0], mode: "signup", country: COUNTRIES[0], phone: "", name: "", cat: null, user: null, siMode: "phone", via: "phone", email: "", history: [START], view: START, gate: null };
  if (ROLE_KEYS.includes(params.get("role"))) S.role = params.get("role");

  /* ---------- navigation ---------- */
  function show(view, { push = true } = {}) {
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `v-${view}`));
    if (push && S.view !== view) S.history.push(view);
    S.view = view; document.body.dataset.view = view;
    const flow = FLOWS[S.mode] || [];
    const idx = flow.indexOf(view);
    $("#head").classList.toggle("hide", S.history.length <= 1 || view === "entry");
    $("#progress").style.visibility = idx >= 0 ? "visible" : "hidden";
    $("#stepLabel").textContent = idx >= 0 ? `Step ${idx + 1} of ${flow.length}` : "";
    $("#bar").style.width = idx >= 0 ? `${((idx + 1) / flow.length) * 100}%` : "0";
    window.scrollTo(0, 0);
    const focus = { phone: S.via === "email" ? "#emailIn" : "#phone", name: "#name", pass: "#pass", signin: S.siMode === "phone" ? "#siPhone" : "#siEmail" }[view];
    if (focus) setTimeout(() => $(focus)?.focus({ preventScroll: true }), 320);
    if (view === "code") setTimeout(() => $$("#otp input")[0]?.focus(), 320);
  }
  function back() {
    if (S.history.length <= 1) { location.href = "index.html"; return; }
    S.history.pop();
    const prev = S.history[S.history.length - 1];
    show(prev, { push: false });
  }
  $("#back").addEventListener("click", back);

  /* ---------- entry: one panel per account type, each with Sign in and Create account ---------- */
  const GATES = {
    worker: ["Electricians, masons, plumbers and more", ["Get verified and found", "Jobs and payouts"]],
    company: ["Construction and service companies", ["Run projects", "Approve every payment"]],
    "project-manager": ["Run site delivery for companies", ["Crew and tasks", "Reports and requests"]],
    business: ["Materials and equipment for sale or rent", ["Catalog and orders", "Reach real projects"]],
    "individual-employer": ["Homeowners hiring for their home", ["Hire verified people", "Pay through escrow"]],
  };
  $("#gates").innerHTML = Object.keys(ROLES).filter((k) => GATES[k]).map((k, i) => `<article class="gate" data-gate="${k}" style="animation-delay:${i * 60}ms">
      <div class="g-top"><span class="g-ic">${ROLES[k].icon}</span><div><b>${esc(ROLES[k].label)}</b><small>${esc(GATES[k][0])}</small></div></div>
      <ul>${GATES[k][1].map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
      <div class="g-acts"><button class="btn-light" data-gate-act="signin">Sign in</button><button class="btn-ghost" data-gate-act="signup">Create account</button></div>
    </article>`).join("");
  $$(".gate").forEach((g) => g.addEventListener("click", (e) => {
    const b = e.target.closest("[data-gate-act]"); if (!b) return;
    const key = g.dataset.gate; GROUP = null; ROLE_KEYS = Object.keys(ROLES); S.role = key; S.intent = false;
    if (b.dataset.gateAct === "signin") {
      S.gate = key; S.mode = "signin";
      $("#signinSub").textContent = `${ROLES[key].label} sign-in. Use the phone or email on your account.`;
      $("#siErr").textContent = "";
      show("signin");
      return;
    }
    // the panel already says which account this is, so creating goes straight to the phone step
    S.gate = null; S.mode = "signup"; S.skipChooser = true; resetPhoneView(); show("phone");
  }));

  // Creating an account always lists all five account types; the side the visitor came from is pre-selected.
  function openCreate(preselect, push = true) {
    GROUP = null; ROLE_KEYS = Object.keys(ROLES); S.gate = null;
    S.mode = "signup"; S.skipChooser = true; S.role = ROLE_KEYS.includes(preselect) ? preselect : ROLE_KEYS[0];
    $("#typeTitle").textContent = "Create your account"; $("#typeSub").textContent = "Choose the account that fits how you use BAID X.";
    $("#goSignin").hidden = true; $("#goSignup").textContent = "Continue"; $("#goSignup").className = "btn-light wide"; $(".browse").hidden = true;
    renderTypes(); show("type", { push });
  }

  $$(".gate").forEach((g) => g.addEventListener("pointermove", (e) => { const r = g.getBoundingClientRect(); g.style.setProperty("--x", `${e.clientX - r.left}px`); g.style.setProperty("--y", `${e.clientY - r.top}px`); }));

  /* ---------- 0. choose type ---------- */
  function renderTypes() {
    $("#types").innerHTML = ROLE_KEYS.map((k) => [k, ROLES[k]]).map(([k, r]) =>
      `<button class="type ${S.role === k ? "on" : ""}" role="radio" aria-checked="${S.role === k}" data-role="${k}">${r.icon}<span>${esc(r.label)}</span></button>`).join("");
    $("#typeBlurb").textContent = ROLES[S.role].blurb;
  }
  $("#types").addEventListener("click", (e) => {
    const b = e.target.closest("[data-role]"); if (!b) return;
    S.role = b.dataset.role; renderTypes();
  });
  $("#goSignup").addEventListener("click", () => {
    if (S.mode === "onboard") { prepName(); show("name"); return; }
    if (S.intent) { S.intent = false; openCreate(S.role); return; } // "New here? Create an account" from sign-in: pick from all five first
    S.mode = "signup"; resetPhoneView(); show("phone");
  });
  $("#goSignin").addEventListener("click", () => {
    if (!S.skipChooser && ACCS().length && params.get("add") !== "1") { openChooser(); return; }
    S.mode = "signin";
    $("#signinSub").textContent = S.intent ? `Signing in as ${ROLES[S.role].label}.` : "Sign in to your BAID X account.";
    $("#siErr").textContent = "";
    show("signin");
  });

  /* ---------- country sheet ---------- */
  let ccTarget = null;
  $$("[data-cc]").forEach((b) => b.addEventListener("click", () => {
    ccTarget = b;
    $("#ccList").innerHTML = COUNTRIES.map((c, i) => `<button data-i="${i}"><span>${c.f}</span><span>${esc(c.n)}</span><span>+${c.d}</span></button>`).join("");
    $("#sheet").hidden = false; $("#sheetBg").hidden = false;
  }));
  const closeSheet = () => { $("#sheet").hidden = true; $("#sheetBg").hidden = true; };
  $("#sheetBg").addEventListener("click", closeSheet);
  $("#ccList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]"); if (!b) return;
    S.country = COUNTRIES[+b.dataset.i];
    $$("[data-cc]").forEach((x) => { x.firstChild.textContent = `${S.country.f} `; x.querySelector("span").textContent = `+${S.country.d}`; });
    closeSheet();
  });

  // Accepts 020 607 1106, 20 607 1106, +233 20 607 1106, 233… and 00233…; Ghana numbers must be
  // 9 digits after 233 starting 2, 3 or 5, the same rule the server applies (api/_lib/messaging/phone.js)
  function toE164(raw) {
    let d = String(raw).replace(/\D/g, "").replace(/^00/, "");
    if (d.startsWith(S.country.d) && d.length > S.country.d.length + 7) d = d.slice(S.country.d.length);
    d = d.replace(/^0+/, "");
    if (S.country.d === "233") return /^[235]\d{8}$/.test(d) ? `+233${d}` : null;
    return d.length >= 7 && d.length <= 12 ? `+${S.country.d}${d}` : null;
  }
  function friendly(err) {
    const m = String(err?.message || err || "").toLowerCase();
    if (/provider|sms|twilio|unsupported phone|phone.*not.*enabled/.test(m)) return "Phone sign-up isn't switched on yet.";
    if (/invalid login|invalid credentials/.test(m)) return "Wrong phone, email or password.";
    if (/email.*(not confirmed|not verified)/.test(m)) return "Confirm your email first, or sign in with a code instead.";
    if (/expired|invalid.*token|token.*invalid/.test(m)) return "That code is wrong or has expired.";
    if (/rate|too many|seconds/.test(m)) return "Too many attempts. Please wait a moment and try again.";
    return err?.message || "Something went wrong. Please try again.";
  }
  // Phone accounts: the server sets the password (Supabase would demand a "current password" a phone user doesn't have).
  async function savePassword(password) {
    if (!phoneApi && !emailApi) return sb.auth.updateUser({ password });
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch("/api/auth/phone/password", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session?.access_token || ""}` }, body: JSON.stringify({ password }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: { message: j.error || "We couldn't save your password. Try again." } };
    // the server ends old sessions when it sets the password and hands back a fresh one
    if (j.session?.access_token) await sb.auth.setSession({ access_token: j.session.access_token, refresh_token: j.session.refresh_token });
    return {};
  }
    // when an error message appears, the field above it shakes (no change needed at each call site)
  $$(".err").forEach((el) => new MutationObserver(() => {
    if (!el.textContent.trim()) return;
    const box = el.closest(".view"), f = box && box.querySelector(".field-row, .pw, .field"); if (!f) return;
    f.classList.remove("shake"); void f.offsetWidth; f.classList.add("shake"); setTimeout(() => f.classList.remove("shake"), 600);
  }).observe(el, { childList: true, characterData: true, subtree: true }));
  const setBusy = (btn, on, label) => { btn.disabled = on; btn.classList.toggle("is-loading", on); if (label) btn.textContent = label; };

  /* ---------- 1. phone ---------- */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduced = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The code step: by phone (SMS and WhatsApp together) or by email, for sign-up, sign-in with a code, and password reset.
  const SUBS = {
    signup: { phone: "We'll send a code to this number by SMS and WhatsApp.", email: "We'll email you a code to confirm this address." },
    reset: { phone: "We'll send a code by SMS and WhatsApp to the number on your account.", email: "We'll email a code to the address on your account." },
    login: { phone: "We'll send a code by SMS and WhatsApp to the number on your account.", email: "We'll email a code to the address on your account." },
  };
  const emailOk = (e) => /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(String(e).trim());
  function contact() { return S.via === "email" ? (emailOk($("#emailIn").value) ? $("#emailIn").value.trim().toLowerCase() : null) : toE164($("#phone").value); }
  function resetPhoneView() {
    if (!emailApi) S.via = "phone";
    const m = SUBS[S.mode] ? S.mode : "signup";
    $("#phoneTitle").textContent = m === "reset" ? "Reset password" : m === "login" ? "Sign in with a code" : S.via === "email" ? "Your email" : "Phone number";
    $("#phoneSub").textContent = SUBS[m][S.via];
    $("#viaSeg").hidden = !emailApi;
    $$("#viaSeg button").forEach((x) => x.classList.toggle("on", x.dataset.via === S.via));
    $("#phoneRow").hidden = S.via !== "phone"; $("#emailIn").hidden = S.via !== "email";
    $("#phoneErr").textContent = ""; checkContact();
  }
  function checkContact() {
    const ok = !!contact(); $("#phoneNext").disabled = !ok;
    $("#phone").closest(".field-row").classList.toggle("valid", S.via === "phone" && ok);
  }
  $("#viaSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-via]"); if (!b) return;
    S.via = b.dataset.via; resetPhoneView(); setTimeout(() => $(S.via === "email" ? "#emailIn" : "#phone").focus(), 50);
  });
  $("#phone").addEventListener("input", () => { $("#phoneErr").textContent = ""; checkContact(); });
  $("#emailIn").addEventListener("input", () => { $("#phoneErr").textContent = ""; checkContact(); });
  ["#phone", "#emailIn"].forEach((q) => $(q).addEventListener("keydown", (e) => e.key === "Enter" && !$("#phoneNext").disabled && $("#phoneNext").click()));
  $("#phoneNext").addEventListener("click", async () => {
    const to = contact(); if (!to) return;
    setBusy($("#phoneNext"), true, "Continue");
    moment("sending");
    const [ok] = await Promise.all([sendCode(to), wait(reduced() ? 0 : 900)]); // the dots show for a beat, so a fast network doesn't flash
    moment(null);
    setBusy($("#phoneNext"), false, "Continue");
    if (ok) { if (S.via === "email") S.email = to; else S.phone = to; prepCode(); show("code"); }
  });
  const purpose = () => (S.mode === "reset" ? "reset" : S.mode === "login" ? "login" : "signup");
  // Email codes work once Zend email is live; the server says so.
  let emailApi = false;
  fetch("/api/auth/email/start").then((r) => r.json()).then((j) => { emailApi = j && j.enabled === true; if (S.view === "phone") resetPhoneView(); }).catch(() => {});
  // Phone codes go through Zend only when the server says so (flag off by default); otherwise the original path is untouched.
  let phoneApi = false;
  fetch("/api/auth/phone/start").then((r) => r.json()).then((j) => { phoneApi = j && j.enabled === true; }).catch(() => {});
  async function sendCode(to) {
    if (S.via === "email") {
      const r = await fetch("/api/auth/email/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: to, purpose: purpose() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { $("#phoneErr").textContent = j.error || "We couldn't email the code. Try again shortly."; return false; }
      return true;
    }
    const phone = to;
    if (phoneApi) {
      const r = await fetch("/api/auth/phone/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, purpose: purpose() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { $("#phoneErr").textContent = j.error || "We couldn't send the code. Try again shortly."; return false; }
      return true;
    }
    const { error } = await sb.auth.signInWithOtp({ phone, options: { shouldCreateUser: S.mode === "signup" } });
    if (error) { $("#phoneErr").textContent = friendly(error); return false; }
    return true;
  }

  /* ---------- 2. confirm code ---------- */
  let resendTimer, resendLeft = 0;
  function buildOtp() {
    $("#otp").innerHTML = Array.from({ length: OTP_LEN }, (_, i) => `<input style="--i:${i}" inputmode="numeric" maxlength="1" autocomplete="${i ? "off" : "one-time-code"}" aria-label="Digit ${i + 1}" />`).join("");
  }
  function otpValue() { return $$("#otp input").map((i) => i.value).join(""); }
  function prepCode() {
    buildOtp(); $("#codeErr").textContent = ""; $("#codeNext").disabled = true;
    $("#codeSub").textContent = S.via === "email" ? `Enter the 6-digit code we emailed to ${S.email}. If it isn't in your inbox, check spam.` : `Enter the 6-digit code sent to ${shownPhone()} by SMS or WhatsApp. Either code works.`;
    const art = $(".code-art"); art.classList.remove("go"); void art.offsetWidth; art.classList.add("go");
    startResend();
  }
  function startResend() {
    clearInterval(resendTimer); resendLeft = 30; paintResend();
    resendTimer = setInterval(() => { resendLeft--; paintResend(); if (resendLeft <= 0) clearInterval(resendTimer); }, 1000);
  }
  function paintResend() { const b = $("#resend"); b.disabled = resendLeft > 0; b.textContent = resendLeft > 0 ? `Resend code in ${resendLeft}s` : "Resend code"; }
  $("#resend").addEventListener("click", async () => { if (await sendCode(S.via === "email" ? S.email : S.phone)) { toast("New code sent."); startResend(); } else show("phone"); });
  $("#otp").addEventListener("input", (e) => {
    const inputs = $$("#otp input"), i = inputs.indexOf(e.target);
    const digits = e.target.value.replace(/\D/g, "");
    if (digits.length > 1) { digits.slice(0, OTP_LEN).split("").forEach((d, k) => { if (inputs[k]) inputs[k].value = d; }); inputs[Math.min(digits.length, OTP_LEN) - 1].focus(); }
    else { e.target.value = digits; if (digits && inputs[i + 1]) inputs[i + 1].focus(); }
    inputs.forEach((x) => x.classList.toggle("fill", !!x.value));
    $("#codeErr").textContent = "";
    const full = otpValue().length === OTP_LEN; $("#codeNext").disabled = !full;
    if (full) verifyCode();
  });
  $("#otp").addEventListener("keydown", (e) => {
    const inputs = $$("#otp input"), i = inputs.indexOf(e.target);
    if (e.key === "Backspace" && !e.target.value && inputs[i - 1]) { inputs[i - 1].focus(); inputs[i - 1].value = ""; }
  });
  $("#codeNext").addEventListener("click", verifyCode);
  /* ---- OTP motion: checking wave, wrong-code shake, and the full-screen moments ---- */
  function buzz(p) { try { navigator.vibrate && navigator.vibrate(p); } catch { /* not supported */ } }
  function shownTarget() { return S.via === "email" ? S.email : shownPhone(); }
  function shownPhone() { return S.phone.replace(/^\+233(\d{2})(\d{3})(\d{4})$/, "+233 $1 $2 $3"); }
  // the screen blurs with bouncing dots while a code is sent or checked; a right code turns a lock into a green check
  function moment(kind) {
    const m = $("#moment");
    if (!kind) { m.classList.remove("on"); setTimeout(() => { if (!m.classList.contains("on")) m.hidden = true; }, 320); return; }
    m.hidden = false; m.dataset.kind = kind;
    if (kind !== "ok") $("#momentLabel").textContent = kind === "sending" ? "Sending code\u2026" : "Verifying\u2026";
    else $("#momentPhone").textContent = `${shownTarget()} is confirmed.`;
    requestAnimationFrame(() => m.classList.add("on"));
  }
  async function playOk() {
    $("#otp").classList.remove("is-checking"); $("#otp").classList.add("is-ok"); moment("ok"); buzz([14, 40, 22]);
    await wait(reduced() ? 600 : 2100);
    moment(null);
  }
  async function playBad() {
    moment(null);
    const otp = $("#otp"); otp.classList.remove("is-checking"); otp.classList.add("is-bad"); buzz([40, 50, 40, 50, 60]);
    await wait(reduced() ? 150 : 560);
    otp.classList.remove("is-bad"); otp.classList.add("is-clearing");
    await wait(reduced() ? 50 : 420);
    $$("#otp input").forEach((i) => { i.value = ""; i.classList.remove("fill"); }); otp.classList.remove("is-clearing");
  }
  let verifying = false;
  async function verifyCode() {
    if (verifying) return; verifying = true; setBusy($("#codeNext"), true, "Continue"); $("#otp").classList.add("is-checking"); moment("verifying");
    const beat = wait(reduced() ? 0 : 900);
    let data, error;
    if (S.via === "email" || phoneApi) {
      const r = S.via === "email"
        ? await fetch("/api/auth/email/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: S.email, code: otpValue() }) })
        : await fetch("/api/auth/phone/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: S.phone, code: otpValue() }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.session) { const x = await sb.auth.setSession({ access_token: j.session.access_token, refresh_token: j.session.refresh_token }); data = x.data; error = x.error; }
      else error = { message: j.error || "That code isn't right." };
    } else ({ data, error } = await sb.auth.verifyOtp({ phone: S.phone, token: otpValue(), type: "sms" }));
    await beat;
    setBusy($("#codeNext"), false, "Continue");
    if (error) { $("#codeErr").textContent = friendly(error); $("#codeNext").disabled = true; await playBad(); verifying = false; $$("#otp input")[0].focus(); return; }
    await playOk(); $("#otp").classList.remove("is-ok"); verifying = false;
    S.user = data.user;
    if (S.mode === "reset") { prepPass(); show("pass"); return; }
    if (S.mode === "login") { landSignedIn($("#codeErr")); return; }
    if ((phoneApi || S.via === "email") && S.mode === "signup") { prepName(); show("name"); return; } // brand-new account: no role yet, skip the lookup
    const me = await loadMe();
    if (me?.role) { location.href = HOME; return; }
    prepName(); show("name");
  }

  /* ---------- 3. name ---------- */
  function prepName() {
    const r = ROLES[S.role];
    $("#nameTitle").textContent = r.nameTitle; $("#nameSub").textContent = r.nameHelp; $("#name").placeholder = r.namePh;
    $("#nameNext").disabled = $("#name").value.trim().length < 2;
  }
  $("#name").addEventListener("input", () => { S.name = $("#name").value.trim(); $("#nameNext").disabled = S.name.length < 2; });
  $("#name").addEventListener("keydown", (e) => e.key === "Enter" && !$("#nameNext").disabled && $("#nameNext").click());
  $("#nameNext").addEventListener("click", () => { prepCat(); show("cat"); });

  /* ---------- 4. category ---------- */
  function prepCat() {
    const r = ROLES[S.role], c = categoriesFor(S.role);
    $("#catTitle").textContent = r.catTitle; $("#catSub").textContent = r.catHelp;
    $("#catSearchWrap").hidden = c.items.length < 12; $("#catQ").value = "";
    renderCats();
  }
  const ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.500"/><path d="M9 7V5.500A1.500 1.500 0 0 1 10.500 4h3A1.500 1.500 0 0 1 15 5.500V7M3 13h18"/></svg>';
  function renderCats() {
    const { grouped, items } = categoriesFor(S.role);
    const q = $("#catQ").value.trim().toLowerCase();
    const list = items.filter((i) => !q || `${i.name} ${i.desc || ""}`.toLowerCase().includes(q));
    if (!list.length) { $("#cats").innerHTML = '<div class="empty-cat">No matches</div>'; return; }
    let html = "", last = "";
    list.forEach((i) => {
      if (grouped && i.group !== last) { html += `<div class="cat-group">${esc(i.group)}</div>`; last = i.group; }
      html += `<button class="cat ${S.cat?.id === i.id ? "on" : ""}" data-id="${esc(i.id)}"><span class="ic">${ICON}</span><span><b>${esc(i.name)}</b>${!grouped && i.desc ? `<small>${esc(i.desc)}</small>` : ""}</span></button>`;
    });
    $("#cats").innerHTML = html;
  }
  $("#catQ").addEventListener("input", renderCats);
  $("#cats").addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]"); if (!b) return;
    S.cat = categoriesFor(S.role).items.find((i) => i.id === b.dataset.id); renderCats();
    setTimeout(() => { if (S.mode === "onboard") finishProfile(); else { prepPass(); show("pass"); } }, 60);
  });

  /* ---------- 5. password ---------- */
  // the sign-in service's own rule (Supabase Auth): 8+ characters with a small letter, a capital, a number and a symbol
  const rules = { len: (p) => p.length >= 8, low: (p) => /[a-z]/.test(p), up: (p) => /[A-Z]/.test(p), num: (p) => /\d/.test(p), sym: (p) => /[!@#$%^&*()_+\-=\[\]{};'\\:"|<>?,./`~]/.test(p) };
  function prepPass() {
    const reset = S.mode === "reset";
    $("#passTitle").textContent = reset ? "Set a new password" : "Create a password";
    $("#passNext").textContent = reset ? "Save password" : "Create account";
    $("#passLegal").hidden = reset; $("#pass").value = ""; checkPass();
  }
  function checkPass() {
    const p = $("#pass").value; let ok = true;
    $$("#rules li").forEach((li) => { const pass = rules[li.dataset.r](p); li.classList.toggle("ok", pass); ok = ok && pass; });
    $("#passNext").disabled = !ok; $("#passErr").textContent = "";
    // strength: Weak / Fair while a rule is missing; Good when all pass; Strong at 12+ characters
    const passed = Object.values(rules).filter((f) => f(p)).length, lvl = !p ? 0 : !ok ? (passed >= 4 ? 2 : 1) : p.length >= 12 ? 4 : 3;
    const [word, col] = [["", "#9a9a9a"], ["Weak", "#f87171"], ["Fair", "#ffffff"], ["Good", "#7dd3fc"], ["Strong", "#34d399"]][lvl];
    $$("#meter i").forEach((b, k) => { b.classList.toggle("on", k < lvl); b.style.setProperty("--mc", col); });
    $("#meterL").style.setProperty("--mc", col); $("#meterL").textContent = word;
  }
  $("#pass").addEventListener("input", checkPass);
  $("#pass").addEventListener("keydown", (e) => e.key === "Enter" && !$("#passNext").disabled && $("#passNext").click());
  $("#passNext").addEventListener("click", async () => {
    const label = $("#passNext").textContent; setBusy($("#passNext"), true, label);
    if (S.mode !== "reset") { await finishProfile(label, $("#pass").value); return; } // password + profile are saved together
    const { error } = await savePassword($("#pass").value);
    if (error) { setBusy($("#passNext"), false, label); $("#passErr").textContent = friendly(error); return; }
    if (S.mode === "reset") { toast("Password updated."); const me = await loadMe(); setTimeout(() => (location.href = me?.role ? HOME : "auth.html?onboard=1"), 700); return; }
  });

  /* ---------- create the profile row (db trigger adds account_roles) ---------- */
  async function finishProfile(label = "Create account", password) {
    const btn = $("#passNext");
    const { data: { session } } = await sb.auth.getSession(); const user = session?.user; // local read: no network round trip
    if (!user) { toast("Your session expired. Please sign in again."); show("type"); return; }
    const phone = user.phone ? `+${String(user.phone).replace(/^\+/, "")}` : S.phone || null; // no phone (Google or email) is stored as "not given"
    const email = S.via === "email" && S.email && user.email === S.email ? S.email : null; // only the address they just confirmed with an email code; phone sign-ups add theirs in Edit profile
    const name = S.name, cat = S.cat?.id;
    const rows = {
      worker: { full_name: name, phone_number: phone, primary_job_category_id: cat },
      company: { company_name: name, contact_phone: phone, contact_email: email, industry_sector: cat },
      "project-manager": { full_name: name, phone_number: phone, email, specialization: cat },
      business: { business_name: name, contact_person_name: name, contact_phone: phone, contact_email: email, specialty: S.cat?.name },
      "individual-employer": { full_name: name, phone_number: phone, email, profile_sections: { need_category: S.cat?.name } },
    };
    setBusy(btn, true, label);
    // the password first, then the profile: a password the sign-in service refuses must not leave an account without one
    // (a retry is safe: an existing profile row is accepted)
    const pw = password ? await savePassword(password) : {};
    if (pw.error) { setBusy(btn, false, label); $("#passErr").textContent = friendly(pw.error); return; }
    const ins = await sb.from(ROLES[S.role].table).insert({ id: user.id, ...rows[S.role] });
    let error = ins.error && ins.error.code !== "23505" ? ins.error : null;
    // a duplicate is fine only when it is this user's own profile (a retry); otherwise another account holds the number
    if (!error && ins.error) {
      const { data: mine } = await sb.from(ROLES[S.role].table).select("id").eq("id", user.id).maybeSingle();
      if (!mine) error = { message: "This phone number or email is already on another BAID X account. Sign in with it instead." };
    }
    if (error) { setBusy(btn, false, label); const m = friendly(error); if (S.view === "pass") $("#passErr").textContent = m; else toast(m); return; }
    location.href = HOME;
  }

  /* ---------- sign in ---------- */
  $("#seg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-m]"); if (!b) return;
    S.siMode = b.dataset.m;
    $$("#seg button").forEach((x) => x.classList.toggle("on", x === b));
    $("#siPhoneRow").hidden = S.siMode !== "phone"; $("#siEmail").hidden = S.siMode !== "email"; $("#siErr").textContent = "";
  });
  $$("[data-eye]").forEach((b) => b.addEventListener("click", () => {
    const inp = b.parentElement.querySelector("input"); const on = inp.type === "password";
    inp.type = on ? "text" : "password"; b.classList.toggle("on", on);
  }));
  $("#doSignin").addEventListener("click", async () => {
    const password = $("#siPass").value; let cred;
    if (S.siMode === "phone") { const phone = toE164($("#siPhone").value); if (!phone) return ($("#siErr").textContent = "Enter a valid phone number."); cred = { phone, password }; }
    else { const email = $("#siEmail").value.trim(); if (!/^\S+@\S+\.\S+$/.test(email)) return ($("#siErr").textContent = "Enter a valid email address."); cred = { email, password }; }
    if (!password) return ($("#siErr").textContent = "Enter your password.");
    setBusy($("#doSignin"), true, "Sign in");
    let error;
    if (S.siMode === "phone" && phoneApi) { // server maps the number to its account; Supabase's phone provider is not used
      const r = await fetch("/api/auth/phone/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: cred.phone, password }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.session) ({ error } = await sb.auth.setSession({ access_token: j.session.access_token, refresh_token: j.session.refresh_token }));
      else error = { message: j.error || "That number or password isn't right." };
    } else ({ error } = await sb.auth.signInWithPassword(cred));
    setBusy($("#doSignin"), false, "Sign in");
    if (error) { $("#siErr").textContent = friendly(error); return; }
    landSignedIn($("#siErr"));
  });
  // After any sign-in (password or code): the account has to be the type they chose, then home (or finish the profile).
  async function landSignedIn(errEl) {
    const me = await loadMe();
    const want = S.intent ? S.role : S.gate;
    if (want && me?.role && me.role !== want) {
      await sb.auth.signOut();
      errEl.textContent = `That is a ${ROLES[me.role].label} account. Go back and use ${ROLES[me.role].label} sign in.`;
      return;
    }
    if (me?.role) location.href = HOME; else startOnboard();
  }
  $("#siPass").addEventListener("keydown", (e) => e.key === "Enter" && $("#doSignin").click());
  // "Sign in with a code instead" and "Forgot password?" open the code step on the same tab (phone or email), already filled in
  function openCodeStep(mode) {
    S.mode = mode; S.via = S.siMode === "email" && emailApi ? "email" : "phone";
    if (S.via === "email") $("#emailIn").value = $("#siEmail").value.trim(); else $("#phone").value = $("#siPhone").value;
    resetPhoneView(); show("phone");
  }
  $("#codeSignin").addEventListener("click", () => openCodeStep("login"));
  $("#forgot").addEventListener("click", async () => {
    if (S.siMode === "phone" || emailApi) { openCodeStep("reset"); return; }
    const email = $("#siEmail").value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return ($("#siErr").textContent = "Enter your email above first.");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}${location.pathname}` });
    if (error) $("#siErr").textContent = friendly(error); else toast("Password reset link sent. Check your email.");
  });
  $$("[data-legal]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); toast("Terms and Privacy pages are coming soon."); }));

  /* ---------- onboarding for signed-in users with no role yet ---------- */
  function startOnboard() { S.mode = "onboard"; S.history = ["type"]; S.view = "type"; renderTypes(); $("#goSignin").hidden = true; $("#goSignup").textContent = "Continue"; show("type", { push: false }); }

  // Sign in from the guest page: pick the account type first, then the credentials step follows.
  function signinIntent() {
    S.mode = "signin"; S.intent = true;
    $("#typeTitle").textContent = GROUP ? (params.get("group") === "pro" ? "Professional sign-in" : "Client sign-in") : "Sign in";
    $("#typeSub").textContent = "Choose your account type to continue.";
    $("#goSignin").textContent = "Continue";
    $("#goSignup").textContent = "New here? Create an account";
    $("#goSignup").onclick = null;
    show("type", { push: false });
  }

  /* ---------- Continue with: accounts remembered on this device ---------- */
  const ACCS = () => window.BX.accounts.list();
  const maskPhone = (p) => { const d = String(p || "").replace(/\D/g, ""); return d ? `+${d.slice(0, 3)} ••• ${d.slice(-3)}` : ""; };
  function renderChoose() {
    $("#accList").innerHTML = ACCS().map((a) => {
      const role = ROLES[a.role]?.account || "Account", where = a.phone ? maskPhone(a.phone) : a.email || "";
      const av = a.photo ? `style="background-image:url('${esc(a.photo)}')"` : "";
      return `<button class="acc-opt" data-acc="${esc(a.id)}"><span class="av" ${av}>${a.photo ? "" : esc(String(a.name).trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase())}</span><span class="tx"><b>${esc(a.name)}</b><small>${esc(role)}${where ? " · " + esc(where) : ""}</small></span><span class="st ${a.r ? "on" : ""}">${a.r ? "Continue" : "Password"}</span></button>`;
    }).join("");
  }
  function openChooser() { S.mode = "signin"; S.history = ["choose"]; S.view = "choose"; renderChoose(); show("choose", { push: false }); }
  function prefillSignin(a) {
    S.intent = false; S.mode = "signin";
    if (a.phone) {
      const d = String(a.phone).replace(/\D/g, ""), c = COUNTRIES.find((x) => d.startsWith(x.d)); if (c) S.country = c;
      $$("[data-cc]").forEach((x) => { x.firstChild.textContent = `${S.country.f} `; x.querySelector("span").textContent = `+${S.country.d}`; });
      S.siMode = "phone"; $("#siPhone").value = d;
    } else if (a.email) { S.siMode = "email"; $("#siEmail").value = a.email; }
    $$("#seg button").forEach((x) => x.classList.toggle("on", x.dataset.m === S.siMode));
    $("#siPhoneRow").hidden = S.siMode !== "phone"; $("#siEmail").hidden = S.siMode !== "email";
    $("#signinSub").textContent = `Welcome back, ${a.name}. Enter your password to continue.`; $("#siErr").textContent = ""; $("#siPass").value = "";
    show("signin");
  }
  $("#accList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-acc]"); if (!b) return;
    const a = ACCS().find((x) => x.id === b.dataset.acc); if (!a) return;
    if (a.r) {
      b.disabled = true; b.querySelector(".st").textContent = "…";
      const r = await window.BX.accounts.switchTo(a.id);
      if (r.ok) { location.href = HOME; return; }
      b.disabled = false; renderChoose(); toast("Please enter your password to continue.");
    }
    prefillSignin(a);
  });
  $("#useOther").addEventListener("click", () => {
    S.skipChooser = true;
    if (!params.get("group")) { S.history = ["choose"]; show("entry"); return; }
    S.history = ["choose"]; signinIntent(); S.history = ["choose", "type"];
  });
  $("#chooseNew").addEventListener("click", () => {
    S.history = ["choose"]; openCreate(GROUP?.roles[0]);
  });

  /* ---------- boot ---------- */
  if (GROUP) { $("#typeTitle").textContent = GROUP.title; $("#typeSub").textContent = GROUP.sub; }
  renderTypes();
  sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") { S.mode = "reset"; prepPass(); show("pass"); } });
  // "Forgot your current password?" in Profile signs out and lands here: reset with a code sent by SMS and WhatsApp
  if (params.get("mode") === "reset") { S.mode = "reset"; resetPhoneView(); show("phone"); }
  (async () => {
    const me = await loadMe();
    if (window.BX_RECOVERY) return; // the PASSWORD_RECOVERY event below opens the "set a new password" step
    const adding = params.get("add") === "1"; // "Add another account" from the profile: stay here even though someone is signed in
    if (me?.role && S.mode !== "reset" && !adding) { location.replace(HOME); return; }
    if (me && !me.role && !adding) { startOnboard(); return; }
    if (params.get("acc") && ACCS().some((x) => x.id === params.get("acc"))) { S.mode = "signin"; prefillSignin(ACCS().find((x) => x.id === params.get("acc"))); return; }
    if (params.get("mode") === "signin") { if (ACCS().length && !adding) openChooser(); else if (GROUP) signinIntent(); else show("entry", { push: false }); }
    else if (params.get("mode") === "signup" && !adding && (params.get("role") || GROUP)) openCreate(params.get("role") || GROUP?.roles[0], false);
    else if (!GROUP && S.mode !== "reset") show("entry", { push: false });
  })();

})();
