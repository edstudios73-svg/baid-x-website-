/* BAID X profile features: edit profile, verification, portfolio, certifications, company link,
   account settings, help pages and public profile sheets. Every write goes through row-level security
   (own row only) or a server function; verification itself can only be decided by BAID X staff. */
(() => {
  "use strict";
  const { esc, pretty, icon, ago, JOB_CATS, REGIONS, INDUSTRIES, ROLES } = window.BX;
  const U = () => window.DASH.ui;
  const rpc = async (c, fn, args) => { const { data, error } = await c.sb.rpc(fn, args); if (error) throw error; return data; };
  const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  /* ---------- sheet ---------- */
  function openSheet(title, html) {
    const root = document.getElementById("sheetRoot");
    root.innerHTML = `<div class="sx-bg" data-close></div><div class="sx" role="dialog" aria-label="${esc(title)}"><div class="sx-h"><b>${esc(title)}</b><button class="sx-x" data-close aria-label="Close">${icon("plus", 18)}</button></div><div class="sx-b">${html}</div></div>`;
    document.body.classList.add("sx-open");
  }
  const closeSheet = () => { const r = document.getElementById("sheetRoot"); if (r) r.innerHTML = ""; document.body.classList.remove("sx-open"); };
  const refreshMe = async () => { await window.APP.refresh(); };
  const fld = (label, inner, hint) => `<label class="fl"><span>${esc(label)}</span>${inner}${hint ? `<small>${esc(hint)}</small>` : ""}</label>`;
  const inp = (name, o = {}) => `<input class="in" name="${name}" ${o.type ? `type="${o.type}"` : ""} ${o.ph ? `placeholder="${esc(o.ph)}"` : ""} ${o.val != null && o.val !== "" ? `value="${esc(o.val)}"` : ""} ${o.req ? "required" : ""} ${o.max ? `maxlength="${o.max}"` : ""} ${o.min != null ? `min="${o.min}"` : ""} ${o.step ? `step="${o.step}"` : ""} autocomplete="${o.ac || "off"}" />`;
  const area = (name, o = {}) => `<textarea class="in ta" name="${name}" rows="${o.rows || 3}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ""} maxlength="${o.max || 1000}">${esc(o.val || "")}</textarea>`;
  const sel = (name, opts, val) => `<select class="in" name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val ?? "") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const chk = (name, label, on) => `<label class="oc"><input type="checkbox" name="${name}" ${on ? "checked" : ""} /><span><b>${esc(label)}</b></span></label>`;
  const ext = (f) => (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
  const OKTYPE = /^(image\/(jpeg|png|webp|heic)|application\/pdf)$/;

  async function upload(c, bucket, file, tag) {
    if (!file || !file.size) return null;
    if (file.size > 8 * 1024 * 1024) throw new Error("That file is over 8 MB. Choose a smaller one.");
    if (file.type && !OKTYPE.test(file.type)) throw new Error("Use a photo (JPG, PNG, WebP) or a PDF.");
    const path = `${c.uid}/${tag}-${Date.now()}.${ext(file)}`;
    const { error } = await c.sb.storage.from(bucket).upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw error;
    return path;
  }
  const publicUrl = (c, bucket, path) => c.sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  async function signedUrl(c, bucket, path) { const { data } = await c.sb.storage.from(bucket).createSignedUrl(path, 600); return data?.signedUrl; }

  const TABLE = { worker: "worker_profiles", company: "company_profiles", "project-manager": "project_manager_profiles", business: "business_profiles", "individual-employer": "individual_employer_profiles" };
  const save = async (c, patch) => { const { error } = await c.sb.from(TABLE[c.role]).update(patch).eq("id", c.uid); if (error) throw error; };
  const busyBtn = (b, on, label) => { if (!b) return; b.disabled = on; b.dataset.l = b.dataset.l || b.textContent; b.textContent = on ? (label || "Saving…") : b.dataset.l; };
  const fail = (c, e) => { console.error(e); c.toast(e?.message || "Something went wrong. Please try again."); };

  /* ======================================================================
     Edit profile
     ====================================================================== */
  const EXP = [["", "Choose"], ["<1", "Under 1 year"], ["1-3", "1 to 3 years"], ["3-5", "3 to 5 years"], ["5-10", "5 to 10 years"], ["10+", "10+ years"]];
  const AVAIL = [["", "Choose"], ["full_time", "Full time"], ["part_time", "Part time"], ["contract", "Contract"], ["weekends_only", "Weekends only"]];
  const PHASE = [["", "Choose"], ["structural", "Structural"], ["electrical_mechanical", "Electrical and mechanical"], ["plumbing_water", "Plumbing and water"], ["finishing_interior", "Finishing and interior"], ["exterior_compound", "Exterior and compound"], ["support_general", "Support and general"]];
  const NET = [["", "Choose"], ["mtn_momo", "MTN MoMo"], ["telecel_cash", "Telecel Cash"], ["airteltigo_money", "AirtelTigo Money"]];
  const REG = [["", "Choose region"], ...REGIONS.map((r) => [r, r])];
  const IND = [["", "Choose"], ["real_estate_development", "Real estate development"], ["construction", "Construction"], ["property_management", "Property management"], ["architecture_engineering", "Architecture and engineering"], ["facilities_management", "Facilities management"], ["other", "Other"]];
  const SIZE = [["", "Choose"], ["1-10", "1 to 10"], ["11-50", "11 to 50"], ["51-200", "51 to 200"], ["200+", "More than 200"]];
  const ENT = [["", "Choose"], ["sole_proprietorship", "Sole proprietorship"], ["registered_company", "Registered company"], ["partnership", "Partnership"]];
  const ENG = [["", "Choose"], ["freelance", "Freelance"], ["company_affiliated", "Company affiliated"], ["both", "Both"]];
  const PAYOUT = [["name", "Account name", "text"], ["acct", "Mobile money number", "text"]];
  // [column, label, kind, extra]. kinds: text, area, number, select, bool, list (comma separated), jobcat
  const FIELDS = {
    worker: [["full_name", "Full name", "text"], ["email", "Email", "email"], ["short_bio", "Short bio", "area", { ph: "One or two lines about your work", max: 280 }], ["primary_job_category_id", "Main trade", "jobcat"], ["years_of_experience", "Experience", "select", { opts: EXP }], ["availability_type", "Availability", "select", { opts: AVAIL }], ["daily_rate_ghs", "Daily rate (GH₵)", "number"], ["has_own_tools", "I have my own tools", "bool"], ["available_for_work", "Available for work now", "bool"], ["region", "Region", "select", { opts: REG }], ["city_town", "Town", "text"], ["specific_area", "Area or neighbourhood", "text"], ["willing_to_travel_km", "Willing to travel (km)", "number"], ["languages_spoken", "Languages (comma separated)", "list"], ["highest_qualification", "Highest qualification", "text"], ["emergency_contact_name", "Emergency contact name", "text"], ["emergency_contact_phone", "Emergency contact phone", "text"], ["payout_method", "Payout network", "select", { opts: NET }], ["payout_account", "Payout number", "text"], ["payout_account_name", "Payout account name", "text"]],
    company: [["company_name", "Company name", "text"], ["company_overview", "About the company", "area", { max: 600 }], ["industry_sector", "Industry", "select", { opts: IND }], ["company_size", "Company size", "select", { opts: SIZE }], ["contact_person_name", "Contact person", "text"], ["contact_person_title", "Contact title", "text"], ["contact_email", "Contact email", "email"], ["website_url", "Website", "text"], ["region", "Region", "select", { opts: REG }], ["city_town", "Town", "text"], ["physical_address", "Address", "text"], ["payout_method", "Payout network", "select", { opts: NET }], ["payout_account", "Payout number", "text"], ["payout_account_name", "Payout account name", "text"]],
    "project-manager": [["full_name", "Full name", "text"], ["email", "Email", "email"], ["engagement_type", "How you work", "select", { opts: ENG }], ["specialization", "Main specialty", "select", { opts: PHASE }], ["specialization_tags", "Specialties (comma separated)", "list"], ["years_managing_projects", "Years managing projects", "number"], ["projects_managed_count", "Projects managed", "number"], ["certification_body", "Certification body", "text"], ["certification_number", "Certification number", "text"], ["region", "Region", "select", { opts: REG }], ["city_town", "Town", "text"], ["payout_method", "Payout network", "select", { opts: NET }], ["payout_account", "Payout number", "text"], ["payout_account_name", "Payout account name", "text"]],
    business: [["business_name", "Business name", "text"], ["short_bio", "About the business", "area", { max: 400 }], ["specialty", "What you supply", "text"], ["entity_type", "Business type", "select", { opts: ENT }], ["contact_person_name", "Contact person", "text"], ["contact_email", "Contact email", "email"], ["crew_size", "Crew size", "number"], ["years_in_operation", "Years in operation", "number"], ["service_areas", "Service areas (comma separated)", "list"], ["willing_to_travel_km", "Delivery range (km)", "number"], ["accepting_orders", "Accepting orders", "bool"], ["region", "Region", "select", { opts: REG }], ["city_town", "Town", "text"], ["physical_address", "Address", "text"], ["payout_method", "Payout network", "select", { opts: NET }], ["payout_account", "Payout number", "text"], ["payout_account_name", "Payout account name", "text"]],
    "individual-employer": [["full_name", "Full name", "text"], ["email", "Email", "email"], ["region", "Region", "select", { opts: REG }], ["city_town", "Town", "text"]],
  };
  const PHOTO = { worker: ["profile_photo_url", "portfolios", "Profile photo"], "project-manager": ["profile_photo_url", "portfolios", "Profile photo"], "individual-employer": ["profile_photo_url", "portfolios", "Profile photo"], company: ["company_logo_url", "company-logos", "Company logo"], business: ["logo_url", "logos", "Business logo"] };

  // Edit profile comes in short sections, each with one line saying why it matters (the app asks the same things step by step).
  const SECTIONS = [
    ["about", "About", "What people see first."],
    ["work", "Your work", "Helps the right people pick you."],
    ["place", "Where you work", "People nearby find you first."],
    ["contact", "Contact", "How people and BAID X reach you."],
    ["pay", "Getting paid", "Where your withdrawals go. Every withdrawal needs your password."],
    ["more", "More details (optional)", "Extra details you can add any time."],
  ];
  const SECTION_OF = {
    full_name: "about", company_name: "about", business_name: "about", short_bio: "about", company_overview: "about",
    region: "place", city_town: "place", specific_area: "place", willing_to_travel_km: "place", physical_address: "place", service_areas: "place",
    email: "contact", contact_person_name: "contact", contact_person_title: "contact", contact_email: "contact", website_url: "contact", emergency_contact_name: "contact", emergency_contact_phone: "contact",
    payout_method: "pay", payout_account: "pay", payout_account_name: "pay",
    languages_spoken: "more", highest_qualification: "more", certification_body: "more", certification_number: "more",
  };
  const HINTS = { daily_rate_ghs: "What you charge per day. You can change it any time.", willing_to_travel_km: "How far you will go for a job.", payout_account: "The mobile money number that receives your money.", languages_spoken: "Separate with commas, for example English, Twi.", specialization_tags: "Separate with commas.", service_areas: "Towns you deliver to, separated by commas.", emergency_contact_phone: "Only BAID X sees this." };
  const LABELS = { "Languages (comma separated)": "Languages you speak", "Specialties (comma separated)": "Other specialties", "Service areas (comma separated)": "Service areas", "Payout network": "Mobile money network", "Payout number": "Mobile money number", "Payout account name": "Name on the account" };

  async function editProfileView(c) {
    const { head } = U(), p = c.profile, fields = FIELDS[c.role], [pcol, , plabel] = PHOTO[c.role];
    const cats = JOB_CATS.map((j) => [j.id, j.name]);
    const field = ([col, label, kind, x = {}]) => {
      const v = p[col], hint = HINTS[col];
      label = LABELS[label] || label;
      if (kind === "text") return fld(label, inp(col, { val: v }), hint);
      // nobody gets an email at sign-up: members type their own here
      if (kind === "email") return fld(label, inp(col, { type: "email", val: window.BX.isPlaceholderEmail(v) ? "" : v, ph: "name@example.com" }));
      if (kind === "area") return fld(label, area(col, { val: v, ph: x.ph, max: x.max }), hint);
      if (kind === "number") return fld(label, inp(col, { type: "number", val: v, min: 0, step: "any" }), hint);
      if (kind === "select") return fld(label, sel(col, x.opts, v), hint);
      if (kind === "jobcat") return fld(label, sel(col, [["", "Choose a trade"], ...cats], v), hint);
      if (kind === "list") return fld(label, inp(col, { val: (v || []).join(", ") }), hint);
      if (kind === "bool") return chk(col, label, !!v);
      return "";
    };
    return head("Edit profile") + `<form class="pform" data-fx-form="edit-profile" autocomplete="off">
      <div class="fs"><h3>${esc(plabel)}</h3><div class="photo-row"><span class="av lg" ${p[pcol] ? `style="background-image:url('${esc(p[pcol])}')"` : ""}>${p[pcol] ? "" : esc(initials(p[ROLES[c.role].nameKey]))}</span><label class="btn-dark sm filebtn">Choose photo<input type="file" name="photo" accept="image/*" hidden /></label></div></div>
      <div class="fs"><h3>Cover image</h3><div class="cover-prev" id="coverPrev" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ""}>${p.cover_url ? "" : "No cover image yet"}</div><label class="btn-dark sm filebtn">Choose cover image<input type="file" name="cover" accept="image/*" hidden onchange="var f=this.files[0];if(f){var b=document.getElementById('coverPrev');b.style.backgroundImage='url('+URL.createObjectURL(f)+')';b.textContent='';}" /></label><p class="cap2">Shown at the top of your card in Discover and on your public profile. Wide photos work best.</p></div>
      ${SECTIONS.map(([key, title, why]) => {
        const mine = fields.filter((f) => (SECTION_OF[f[0]] || "work") === key);
        if (!mine.length) return "";
        const body = `<p class="cap2 fs-why">${esc(why)}</p>${mine.map(field).join("")}`;
        return key === "more" ? `<details class="fs fs-more"><summary><h3>${esc(title)}</h3></summary>${body}</details>` : `<div class="fs" data-sec="${key}"><h3>${esc(title)}</h3>${body}</div>`;
      }).join("")}
      <p class="cap2">Your phone number and verification status are changed elsewhere. Verification can only be decided by BAID X.</p>
      <button class="btn-light" type="submit" style="width:100%">Save changes</button></form>`;
  }

  async function submitEditProfile(c, form, btn) {
    const d = new FormData(form), patch = {};
    for (const [col, , kind] of FIELDS[c.role]) {
      if (kind === "bool") { patch[col] = form.querySelector(`[name="${col}"]`).checked; continue; }
      const raw = String(d.get(col) ?? "").trim();
      if (kind === "number") patch[col] = raw === "" ? null : Number(raw);
      else if (kind === "list") patch[col] = raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];
      else if (kind === "email") {
        if (raw && (!/^\S+@\S+\.\S+$/.test(raw) || raw.length > 160 || /\.invalid$/i.test(raw))) throw new Error("Enter a valid email address.");
        patch[col] = raw === "" ? null : raw.toLowerCase();
      } else patch[col] = raw === "" ? null : raw;
    }
    for (const req of ["full_name", "company_name", "business_name"]) if (req in patch && !patch[req]) throw new Error("Name can't be empty.");
    const file = form.querySelector('[name="photo"]').files[0];
    if (file) { const [col, bucket] = PHOTO[c.role]; const path = await upload(c, bucket, file, "photo"); patch[col] = publicUrl(c, bucket, path); }
    const cover = form.querySelector('[name="cover"]').files[0];
    if (cover) { const [, bucket] = PHOTO[c.role]; const path = await upload(c, bucket, cover, "cover"); patch.cover_url = publicUrl(c, bucket, path); }
    await save(c, patch);
  }

  /* ======================================================================
     Verification
     ====================================================================== */
  const CARD_FRONT = ["ghana_card_front_url", "Ghana Card, front", "ghana-cards"], CARD_BACK = ["ghana_card_back_url", "Ghana Card, back", "ghana-cards"];
  const VDOCS = {
    worker: { blurb: "Confirm who you are so clients and companies can trust your profile.", items: [["ghana_card_number", "Ghana Card number", "text", { ph: "GHA-000000000-0", req: true }], { ...{}, f: CARD_FRONT, req: true }, { f: CARD_BACK, req: true }, { f: ["profile_photo_url", "Clear photo of your face", "portfolios", true], req: true }, { f: ["qualification_doc_url", "Trade certificate or qualification (optional)", "trade-licenses"] }] },
    "project-manager": { blurb: "Confirm your identity and, if you have one, your project management certificate.", items: [["ghana_card_number", "Ghana Card number", "text", { ph: "GHA-000000000-0", req: true }], { f: CARD_FRONT, req: true }, { f: CARD_BACK, req: true }, { f: ["profile_photo_url", "Clear photo of your face", "portfolios", true], req: true }, { f: ["certification_doc_url", "Certification (optional)", "trade-licenses"] }] },
    company: { blurb: "Confirm your company is registered so workers and suppliers can trust you.", items: [["rgd_registration_number", "Registrar General (RGD) number", "text", { req: true }], ["tin_number", "Tax Identification Number (TIN)", "text", { req: true }], { f: ["business_registration_doc_url", "Business registration document", "business-docs"], req: true }, ["contact_ghana_card_number", "Contact person's Ghana Card number", "text", { req: true }], { f: ["contact_ghana_card_url", "Contact person's Ghana Card", "ghana-cards"], req: true }, { f: ["company_logo_url", "Company logo (optional)", "company-logos", true] }] },
    business: { blurb: "Confirm your business so buyers know they are dealing with a real supplier.", items: [["rgd_registration_number", "Registrar General (RGD) number", "text", { req: true }], ["tin_number", "Tax Identification Number (TIN)", "text", { req: true }], { f: ["business_registration_doc_url", "Business registration document", "business-docs"], req: true }, ["ghana_card_number", "Owner's Ghana Card number", "text", { req: true }], { f: CARD_FRONT, req: true }, { f: CARD_BACK, req: true }, { f: ["trade_license_url", "Trade licence (optional)", "trade-licenses"] }, { f: ["logo_url", "Business logo (optional)", "logos", true] }] },
    "individual-employer": { blurb: "Confirm who you are so the people you hire know you are real.", items: [["ps.ghana_card_number", "Ghana Card number", "text", { ph: "GHA-000000000-0", req: true }], { f: ["ps.ghana_card_front", "Ghana Card, front", "ghana-cards"], req: true }, { f: ["ps.ghana_card_back", "Ghana Card, back", "ghana-cards"], req: true }, { f: ["profile_photo_url", "Clear photo of your face", "portfolios", true], req: true }] },
  };
  const getV = (p, col) => (col.startsWith("ps.") ? (p.profile_sections || {})[col.slice(3)] : p[col]);
  const STATE = { pending_verification: ["Under review", "warn", "We have your documents. A BAID X reviewer will decide soon, and you'll be notified."], verified: ["Verified", "ok", "Your account is verified. This badge is separate from any paid plan."], rejected: ["Not approved", "bad", "The review was not approved. Fix the points below and submit again."], resubmit_required: ["Action needed", "warn", "Please add or replace your documents, then submit for review."] };

  async function verificationView(c) {
    const { head } = U(), p = c.profile, cfg = VDOCS[c.role], st = STATE[p.verification_status] || ["Not submitted", "", "Add your documents, then submit them for review."];
    const rows = cfg.items.map((it) => {
      if (Array.isArray(it)) { const [col, label, , o = {}] = it; const v = getV(p, col); return fld(label + (o.req ? "" : ""), inp(col, { val: v, ph: o.ph })); }
      const [col, label, , isPublic] = it.f, v = getV(p, col);
      return `<div class="doc"><span class="tx"><b>${esc(label)}</b><small>${v ? "Uploaded. Choose a file to replace it." : it.req ? "Required" : "Optional"}</small></span>${v ? `<span class="pill ok">Uploaded</span>` : ""}<label class="btn-dark sm filebtn">${v ? "Replace" : "Upload"}<input type="file" name="file:${esc(col)}" accept="image/*,application/pdf" hidden /></label></div>`;
    }).join("");
    return head("Verification") + `<div class="dcard"><h4><span>Status</span><span class="pill ${st[1]}">${esc(st[0])}</span></h4><p class="cap2">${esc(st[2])}</p>${p.rejection_reason && ["rejected", "resubmit_required"].includes(p.verification_status) ? `<div class="req"><small>Reviewer note</small><p>${esc(p.rejection_reason)}</p></div>` : ""}</div>
      <p class="sub2">${esc(cfg.blurb)}</p>
      <form class="pform" data-fx-form="verification" autocomplete="off"><div class="fs"><h3>Documents</h3><div class="doc-list">${rows}</div></div>
      <p class="cap2">Photos and PDFs up to 8 MB. Your documents are private. Only you and BAID X reviewers can open them. Verification is a separate review and is never part of a paid plan.</p>
      <button class="btn-light" type="submit" style="width:100%">${p.verification_status === "pending_verification" ? "Update and resubmit" : "Submit for review"}</button></form>`;
  }

  async function submitVerification(c, form) {
    const p = c.profile, cfg = VDOCS[c.role], patch = {}, ps = { ...(p.profile_sections || {}) };
    let usePs = false;
    for (const it of cfg.items) {
      if (Array.isArray(it)) {
        const [col, label, , o = {}] = it; const raw = String(new FormData(form).get(col) || "").trim();
        const have = getV(p, col); const val = raw || have;
        if (o.req && !val) throw new Error(`Enter your ${label.toLowerCase()}.`);
        if (raw) { if (col.startsWith("ps.")) { ps[col.slice(3)] = raw; usePs = true; } else patch[col] = raw; }
      } else {
        const [col, label, bucket, isPublic] = it.f, file = form.querySelector(`[name="file:${col}"]`).files[0], have = getV(p, col);
        if (it.req && !file && !have) throw new Error(`Add: ${label}.`);
        if (file) { const path = await upload(c, bucket, file, col.replace(/\W/g, "")); const val = isPublic ? publicUrl(c, bucket, path) : path; if (col.startsWith("ps.")) { ps[col.slice(3)] = val; usePs = true; } else patch[col] = val; }
      }
    }
    if (usePs) patch.profile_sections = ps;
    patch.verification_status = "pending_verification"; patch.profile_status = "pending_review";
    await save(c, patch);
  }



  /* ---------- Sign-in email: the member's own address, confirmed by a link, then usable to sign in ---------- */
  const EMAIL_COL = { worker: "email", company: "contact_email", "project-manager": "email", business: "contact_email", "individual-employer": "email" };
  const emailState = (c) => { const u = c.me.session.user; return { current: window.BX.isPlaceholderEmail(u.email) ? "" : u.email || "", pending: u.new_email || "" }; };
  const emailStatus = (c) => { const { current, pending } = emailState(c); return pending ? `<div class="es-warn" style="margin:0 0 12px">${icon("shield", 18)}<div><b>Waiting for confirmation.</b> We sent a link to ${esc(pending)}. Open it to finish. Until then you sign in with your phone number.</div></div>` : current ? `<div class="mk-phone"><b style="font-size:16px">${esc(current)}</b><span class="pill ok">Confirmed</span></div><p class="cap2">You can sign in with this email and your password, or with your phone number.</p>` : `<p class="cap2">Add your own email. We send a link to confirm it, then you can sign in with it as well as your phone number.</p>`; };
  async function addEmail(c, raw) {
    const email = String(raw || "").trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 160) throw new Error("Enter a valid email address.");
    if (/\.invalid$/.test(email)) throw new Error("Use your own email address.");
    if (email === emailState(c).current) throw new Error("That is already your sign-in email.");
    const { error } = await c.sb.auth.updateUser({ email, data: { email_added: true } }, { emailRedirectTo: `${location.origin}${location.pathname}` });
    if (error) throw new Error(/already|registered|exists/i.test(error.message) ? "That email is already used by another account." : /rate|seconds/i.test(error.message) ? "Please wait a minute before asking for another link." : error.message || "We couldn't send the link.");
    await window.APP.refresh();
  }

  /* ======================================================================
     Checklist steps: every checklist row opens its own screen with only its own questions.
     ====================================================================== */
  const DOCB = { ghana_card_front_url: "ghana-cards", ghana_card_back_url: "ghana-cards", "ps.ghana_card_front": "ghana-cards", "ps.ghana_card_back": "ghana-cards", contact_ghana_card_url: "ghana-cards", business_registration_doc_url: "business-docs" };
  const EXTRA = { email: ["email", "Email address", "text"], contact_email: ["contact_email", "Email address", "text"], ghana_card_number: ["ghana_card_number", "Ghana Card number", "text", { ph: "GHA-000000000-0" }], "ps.ghana_card_number": ["ps.ghana_card_number", "Ghana Card number", "text", { ph: "GHA-000000000-0" }],
    rgd_registration_number: ["rgd_registration_number", "Registrar General (RGD) number", "text"], tin_number: ["tin_number", "Tax Identification Number (TIN)", "text"], contact_ghana_card_number: ["contact_ghana_card_number", "Contact person's Ghana Card number", "text"],
    contact_person_name: ["contact_person_name", "Contact person", "text"], contact_person_title: ["contact_person_title", "Contact title", "text"], years_managing_projects: ["years_managing_projects", "Years managing projects", "number"], projects_managed_count: ["projects_managed_count", "Projects managed", "number"],
    "ps.need_category": ["ps.need_category", "Trade you hire for most", "select", { opts: [["", "Choose"], ...["Mason", "Electrician", "Plumber", "Carpenter", "Painter", "Tiler", "Roofer", "AC / HVAC Technician", "Welder", "General Handyman"].map((n) => [n, n])] }] };
  const FILES = { ghana_card_front_url: "Ghana Card, front", ghana_card_back_url: "Ghana Card, back", "ps.ghana_card_front": "Ghana Card, front", "ps.ghana_card_back": "Ghana Card, back", contact_ghana_card_url: "Contact person's Ghana Card", business_registration_doc_url: "Business registration document" };
  const CARD = (c) => (c.role === "individual-employer" ? ["ps.ghana_card_number", "ps.ghana_card_front", "ps.ghana_card_back"] : ["ghana_card_number", "ghana_card_front_url", "ghana_card_back_url"]);
  // checklist title -> { cols: [...], photo?, phone?, go?, blurb }
  const STEPS = (c) => ({
    "Phone number": { phone: true },
    "Email": { email: true, blurb: "Your own email, for notices and as another way to sign in." },
    "Basic profile": { photo: true, cols: [ROLES[c.role].nameKey], blurb: c.role === "company" || c.role === "business" ? "Your name and logo are what people see first." : "Your name and photo are what people see first." },
    "Trade category": { cols: ["primary_job_category_id", "has_own_tools"], blurb: "Pick the trade clients should find you under." },
    "Specialization": { cols: ["specialization", "specialization_tags"] },
    "Industry": { cols: ["industry_sector", "company_size"] },
    "Supply category": { cols: ["specialty", "entity_type"] },
    "What you hire for": { cols: ["ps.need_category"] },
    "About you": { cols: ["short_bio"], blurb: "One or two lines in your own words." },
    "About your company": { cols: ["company_overview"] },
    "About your business": { cols: ["short_bio"] },
    "Portfolio": { go: "portfolio", goLabel: "Open portfolio", blurb: "Add photos of finished work. They are public on your profile." },
    "Past projects": { go: "portfolio", goLabel: "Open past projects", blurb: "Add projects you have delivered." },
    "Certification": { go: "certs", goLabel: "Open certifications", blurb: "Upload a project management certificate if you have one." },
    "Location": { cols: c.role === "worker" ? ["region", "city_town", "specific_area", "willing_to_travel_km"] : c.role === "company" || c.role === "business" ? ["region", "city_town", "physical_address"] : ["region", "city_town"], blurb: "Where clients should look for you." },
    "Years of experience": { cols: ["years_of_experience"] },
    "Experience": { cols: ["years_managing_projects", "projects_managed_count"] },
    "Daily rate": { cols: ["daily_rate_ghs", "availability_type"], blurb: "What you charge per day. You can change it any time." },
    "Ghana Card": { cols: [CARD(c)[0]], files: [CARD(c)[1], CARD(c)[2]], blurb: "Private. Only you and BAID X reviewers can open it." },
    "Contact person": { cols: ["contact_person_name", "contact_person_title"] },
    "Contact Ghana Card": { cols: ["contact_ghana_card_number"], files: ["contact_ghana_card_url"], blurb: "Private. Only you and BAID X reviewers can open it." },
    "Registration documents": { cols: ["rgd_registration_number", "tin_number"], files: ["business_registration_doc_url"], blurb: "Enter your registration number or upload the certificate." },
    "Payout details": { cols: ["payout_method", "payout_account", "payout_account_name"], blurb: "Where you get paid. Withdrawals always need your password." },
  });
  const defOf = (role, col) => EXTRA[col] || (FIELDS[role] || []).find((f) => f[0] === col);
  const stepVal = (p, col) => (col.startsWith("ps.") ? (p.profile_sections || {})[col.slice(3)] : p[col]);
  const maskPhone = (v) => { const d = String(v || "").replace(/[^\d+]/g, ""); return d.length > 6 ? `${d.slice(0, d.startsWith("+") ? 6 : 3)} ••• ${d.slice(-4)}` : d; };

  async function stepView(c, arg) {
    const { head, empty } = U(), list = ROLES[c.role].checklist, idx = Math.max(0, Math.min(list.length - 1, parseInt(arg, 10) || 0)), [title, desc, test] = list[idx];
    const spec = STEPS(c)[title] || { go: "edit-profile", goLabel: "Open", blurb: desc }, p = c.profile, done = !!test(p);
    const bar = `<div class="mk-step"><span>Step ${idx + 1} of ${list.length}</span><i style="--w:${Math.round(((idx + 1) / list.length) * 100)}%"></i></div>`;
    const top = head(title, `<button class="btn-dark sm" data-go="checklist">Checklist</button>`) + bar + (spec.blurb || desc ? `<p class="sub2">${esc(spec.blurb || desc)}</p>` : "");
    if (spec.phone) return top + `<div class="fs"><h3>Your number</h3><div class="mk-phone"><b>${esc(maskPhone(p[ROLES[c.role].phoneKey]) || "Not set")}</b>${done ? `<span class="pill ok">Verified</span>` : ""}</div><p class="cap2">This number signs you in and receives your one-time codes. It was confirmed when you created your account.</p></div><button class="btn-dark" style="width:100%" data-fx="change-phone">Change number</button><button class="mk-skip" data-go="checklist">Back to checklist</button>`;
    if (spec.email) return top + `<div class="fs"><h3>Sign-in email</h3>${emailStatus(c)}<form data-fx-form="step-email">${fld("Email address", inp("email", { type: "email", req: true, ph: "you@example.com" }), "We send a confirmation link to this address.")}<button class="btn-light" type="submit" style="width:100%">Send confirmation link</button></form></div><button class="mk-skip" data-go="checklist">Back to checklist</button>`;
    if (spec.go) return top + `<button class="btn-light" style="width:100%" data-go="${spec.go}">${esc(spec.goLabel || "Open")}</button><button class="mk-skip" data-go="checklist">Back to checklist</button>`;
    const [pcol, , plabel] = PHOTO[c.role], cats = JOB_CATS.map((j) => [j.id, j.name]);
    const field = (col) => {
      const d = defOf(c.role, col); if (!d) return "";
      const [, label, kind, x = {}] = d, v = stepVal(p, col);
      if (kind === "text") return fld(label, inp(col, { val: v, ph: x.ph }));
      if (kind === "area") return fld(label, area(col, { val: v, ph: x.ph, max: x.max }));
      if (kind === "number") return fld(label, inp(col, { type: "number", val: v, min: 0, step: "any" }));
      if (kind === "select") return fld(label, sel(col, x.opts, v));
      if (kind === "jobcat") return fld(label, sel(col, [["", "Choose a trade"], ...cats], v));
      if (kind === "list") return fld(label, inp(col, { val: (v || []).join(", ") }));
      if (kind === "bool") return chk(col, label, !!v);
      return "";
    };
    const photo = spec.photo ? `<div class="fs"><h3>${esc(plabel)}</h3><div class="photo-row"><span class="av lg" ${p[pcol] ? `style="background-image:url('${esc(p[pcol])}')"` : ""}>${p[pcol] ? "" : esc(initials(p[ROLES[c.role].nameKey]))}</span><label class="btn-dark sm filebtn">Choose photo<input type="file" name="photo" accept="image/*" hidden /></label></div></div>` : "";
    const files = (spec.files || []).map((col) => `<div class="doc"><span class="tx"><b>${esc(FILES[col])}</b><small>${stepVal(p, col) ? "Uploaded. Choose a file to replace it." : "Required"}</small></span>${stepVal(p, col) ? `<span class="pill ok">Uploaded</span>` : ""}<label class="btn-dark sm filebtn">${stepVal(p, col) ? "Replace" : "Upload"}<input type="file" name="file:${esc(col)}" accept="image/*,application/pdf" hidden /></label></div>`).join("");
    return top + `<form class="pform" data-fx-form="step" data-idx="${idx}" autocomplete="off">${photo}<div class="fs"><h3>${esc(title)}</h3>${(spec.cols || []).map(field).join("")}${files}</div><button class="btn-light" type="submit" style="width:100%">Save and continue</button><button class="mk-skip" type="button" data-go="checklist">I'll do this later</button></form>`;
  }

  async function submitStep(c, form) {
    const list = ROLES[c.role].checklist, idx = +form.dataset.idx, spec = STEPS(c)[list[idx][0]] || {}, d = new FormData(form), patch = {}, ps = { ...(c.profile.profile_sections || {}) };
    let usePs = false;
    for (const col of spec.cols || []) {
      const def = defOf(c.role, col); if (!def) continue; const kind = def[2];
      let val;
      if (kind === "bool") val = form.querySelector(`[name="${col}"]`).checked;
      else { const raw = String(d.get(col) ?? "").trim(); val = kind === "number" ? (raw === "" ? null : Number(raw)) : kind === "list" ? (raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : []) : raw === "" ? null : raw; }
      if (col.startsWith("ps.")) { ps[col.slice(3)] = val; usePs = true; } else patch[col] = val;
    }
    for (const req of ["full_name", "company_name", "business_name"]) if (req in patch && !patch[req]) throw new Error("Name can't be empty.");
    const photo = form.querySelector('[name="photo"]')?.files[0];
    if (photo) { const [col, bucket] = PHOTO[c.role]; patch[col] = publicUrl(c, bucket, await upload(c, bucket, photo, "photo")); }
    for (const col of spec.files || []) {
      const file = form.querySelector(`[name="file:${col}"]`).files[0]; if (!file) continue;
      const path = await upload(c, DOCB[col], file, col.replace(/\W/g, "")); if (col.startsWith("ps.")) { ps[col.slice(3)] = path; usePs = true; } else patch[col] = path;
    }
    if (usePs) patch.profile_sections = ps;
    if (!Object.keys(patch).length) throw new Error("Fill in this step first.");
    await save(c, patch);
    await refreshMe();
    const me = window.APP.state.me, next = ROLES[c.role].checklist.findIndex(([, , t], i) => i > idx && !t(me.profile || {}));
    c.toast("Saved");
    c.go(next >= 0 ? `step/${next}` : "checklist");
  }

  /* ======================================================================
     Portfolio (photos for workers and businesses, past projects for project managers)
     ====================================================================== */
  async function portfolioView(c) {
    const { head, empty } = U(), p = c.profile;
    if (c.role === "project-manager") {
      const list = Array.isArray(p.past_projects_json) ? p.past_projects_json : [];
      return head("Past projects", `<button class="btn-light sm" data-fx="add-past">Add</button>`) + (list.length ? list.map((x, i) => `<div class="dcard"><h4><span>${esc(x.name)}</span><span class="amb">${esc(x.year || "")}</span></h4><p class="cap2">${esc([x.client, x.description].filter(Boolean).join(" · "))}</p><button class="btn-dark sm" data-fx="del-past" data-i="${i}">Remove</button></div>`).join("") : empty("proj", "No past projects yet", "Show projects you have delivered so clients can see your track record.", `<button class="btn-light sm" data-fx="add-past">Add a project</button>`));
    }
    const col = "portfolio_photo_urls", photos = p[col] || [];
    return head("Portfolio", `<label class="btn-light sm filebtn">Add photos<input type="file" id="pfFiles" accept="image/*" multiple hidden /></label>`) + `<p class="sub2">${c.role === "worker" ? "Show your best finished work." : "Show your products and past supply."} Photos are public on your profile.</p>`
      + (photos.length ? `<div class="pgrid">${photos.map((u, i) => `<div class="pph"><img src="${esc(u)}" alt="Portfolio photo ${i + 1}" loading="lazy" /><button class="pdel" data-fx="del-photo" data-i="${i}" aria-label="Remove photo">${icon("plus", 14)}</button></div>`).join("")}</div>` : empty("rep", "No photos yet", "Add photos of completed work to build trust."));
  }

  async function certsView(c) {
    const { head, empty } = U(), p = c.profile;
    if (c.role === "project-manager") {
      return head("Certifications") + `<form class="pform" data-fx-form="pm-cert" autocomplete="off"><div class="fs"><h3>Project management certificate</h3>${fld("Certification body", inp("certification_body", { val: p.certification_body, ph: "e.g. PMI, PRINCE2" }))}${fld("Certificate number", inp("certification_number", { val: p.certification_number }))}
        <div class="doc"><span class="tx"><b>Certificate document</b><small>${p.certification_doc_url ? "Uploaded. Choose a file to replace it." : "Optional"}</small></span>${p.certification_doc_url ? `<span class="pill ok">Uploaded</span>` : ""}<label class="btn-dark sm filebtn">${p.certification_doc_url ? "Replace" : "Upload"}<input type="file" name="doc" accept="image/*,application/pdf" hidden /></label></div></div>
        <button class="btn-light" type="submit" style="width:100%">Save</button></form>`;
    }
    const { data } = await c.sb.from("worker_certifications").select("id,cert_name,issuing_body,verified,created_at").eq("worker_id", c.uid).order("created_at", { ascending: false });
    return head("Certifications", `<button class="btn-light sm" data-fx="add-cert">Add</button>`) + ((data || []).length ? data.map((x) => `<div class="row"><span class="ic">${icon("rep", 17)}</span><span class="tx"><b>${esc(x.cert_name)}</b><small>${esc(x.issuing_body || "Issuer not set")} · ${esc(ago(x.created_at))}</small></span>${x.verified ? `<span class="pill ok">Checked</span>` : `<span class="pill warn">Not checked</span>`}<button class="btn-dark sm" data-fx="del-cert" data-id="${esc(x.id)}">Remove</button></div>`).join("")
      : empty("rep", "No certifications yet", "Upload trade certificates and licences to build trust.", `<button class="btn-light sm" data-fx="add-cert">Add certification</button>`));
  }

  /* ======================================================================
     Company link (join code)
     ====================================================================== */
  async function teamLinkView(c) {
    const { head, empty } = U(), links = (await rpc(c, "my_pm_links").catch(() => [])) || [];
    const status = (s) => `<span class="pill ${s === "approved" ? "ok" : s === "pending" ? "warn" : "bad"}">${esc(pretty(s))}</span>`;
    if (c.role === "company") {
      return head("Team & join code") + `<div class="dcard"><h4><span>Join code</span></h4><p class="cap2">Give this one-time code to a project manager. They enter it, you approve the link. A new code replaces the old one and lasts 30 days.</p><div id="codeBox"></div><button class="btn-light sm" data-fx="make-code">Create a code</button></div>`
        + `<div class="sec">Linked project managers</div>` + (links.length ? links.map((l) => `<div class="row"><span class="av">${esc(initials(l.pm))}</span><span class="tx"><b>${esc(l.pm || "Project manager")}</b><small>${esc(ago(l.requested_at))}</small></span>${status(l.status)}${l.status === "pending" ? `<button class="btn-light sm" data-fx="link-yes" data-id="${esc(l.id)}">Approve</button><button class="btn-dark sm" data-fx="link-no" data-id="${esc(l.id)}">Decline</button>` : l.status === "approved" ? `<button class="btn-dark sm" data-fx="link-no" data-id="${esc(l.id)}">Remove</button>` : ""}</div>`).join("") : empty("team", "No linked project managers", "Create a code and share it with the project manager you work with."));
    }
    return head("Link a company") + `<form class="inline-f" data-fx-form="link-code" autocomplete="off">${inp("code", { ph: "Enter the company's code", req: true, max: 16 })}<button class="btn-light sm" type="submit">Request link</button></form>`
      + `<div class="sec">Your links</div>` + (links.length ? links.map((l) => `<div class="row"><span class="av">${esc(initials(l.company))}</span><span class="tx"><b>${esc(l.company || "Company")}</b><small>${esc(ago(l.requested_at))}</small></span>${status(l.status)}</div>`).join("") : `<div class="cap2">No links yet.</div>`);
  }

  /* ======================================================================
     Help and policies
     ====================================================================== */
  const INFO = {
    help: ["Help center", [["How do I get verified?", "Open Profile → Verification documents. Add your Ghana Card (or business papers), then submit. A BAID X reviewer decides and you get a notification."], ["Does a paid plan make me verified?", "No. Plans and verification are separate. Verification is a review of your documents. Paying for a plan never changes it."], ["How do I add money to my wallet?", "Open Wallet → Add money, send the amount by Mobile Money using the details shown, and add your reference. Your balance updates after BAID X confirms the payment."], ["How do projects work?", "A company creates a project and invites a project manager. The project manager builds the team, assigns tasks and files reports. The company approves requests, payments and completion."], ["How do I contact support?", "Message us through Chats, or email the address shown under About BAID X."]]],
    terms: ["Terms of service", [["Draft", "These terms are a working draft for the BAID X test period and will be replaced by the final terms before launch."], ["Using BAID X", "You must give accurate information, keep your sign-in private, and use the platform lawfully. Accounts that mislead others can be suspended."], ["Payments", "Payments and subscriptions are processed by Paystack. Plan prices, trial rules, the 7-day refund window and cancellation rules are shown before you pay."], ["Verification", "Verification is a review by BAID X. Paying for any service does not guarantee approval."]]],
    privacy: ["Privacy policy", [["Draft", "This policy is a working draft for the BAID X test period and will be replaced by the final policy before launch."], ["What we collect", "Profile details you enter, documents you upload for verification, messages, project activity and payment records."], ["Who can see it", "Verification documents are private to you and BAID X reviewers. Public profile fields are visible to other members. Card details never reach BAID X; Paystack handles them."], ["Your choices", "You can edit your profile any time and ask us to close your account."]]],
    about: ["About BAID X", [["Ghana's work network", "BAID X connects professionals, companies, project managers, suppliers and clients, and helps them run real projects with trust."], ["Built by", "Baiden Creatives."], ["Version", "Test release"]]],
  };
  async function infoView(c, arg) {
    const { head } = U(), [title, items] = INFO[arg] || INFO.help;
    return head(title) + items.map(([q, a]) => `<details class="dcard rl"><summary><span><b>${esc(q)}</b></span></summary><p class="cap2" style="margin-top:6px">${esc(a)}</p></details>`).join("");
  }

  /* ======================================================================
     Account sheets, public profile
     ====================================================================== */
  async function publicProfile(c) {
    const p = c.profile, r = ROLES[c.role], name = p[r.nameKey] || "Your account", photo = p.profile_photo_url || p.company_logo_url || p.logo_url;
    const vs = p.verification_status === "verified";
    openSheet("How others see you", `${p.cover_url ? `<div class="cover-prev" style="background-image:url('${esc(p.cover_url)}');margin-bottom:12px"></div>` : ""}<div class="pv"><span class="av lg" ${photo ? `style="background-image:url('${esc(photo)}')"` : ""}>${photo ? "" : esc(initials(name))}</span><h3>${esc(name)} ${vs ? `<span class="pill ok">Verified</span>` : ""}</h3><p class="cap2">${esc(r.account)} · ${esc([p.city_town, p.region].filter(Boolean).join(", ") || "Ghana")}</p>${p.short_bio || p.company_overview || p.personal_statement ? `<p>${esc(p.short_bio || p.company_overview || p.personal_statement)}</p>` : `<p class="cap2">Add a short bio in Edit profile.</p>`}</div>${vs ? "" : `<button class="btn-light" style="width:100%" data-go="verification">Get verified</button>`}`);
  }

  const FX = {
    "switch-account": (c) => accountSheet(c),
    "open-docs": () => { window.open("docs.html", "_blank", "noopener"); },
    "open-terms": () => { window.open("terms.html", "_blank", "noopener"); },
    "open-privacy": () => { window.open("privacy.html", "_blank", "noopener"); },
    "open-about": () => { window.open("about.html", "_blank", "noopener"); },
    "open-contact": () => { window.open("contact.html", "_blank", "noopener"); },
    "public-profile": (c) => publicProfile(c),
    "add-email": (c) => openSheet("Sign-in email", `${emailStatus(c)}<form data-fx-form="add-email">${fld("Email address", inp("email", { type: "email", req: true, ph: "you@example.com" }), "We send a link to confirm it.")}<button class="btn-light" type="submit" style="width:100%">Send confirmation link</button></form>`),
    "change-phone": (c) => openSheet("Change phone", `<form data-fx-form="change-phone">${fld("New mobile number", inp("phone", { type: "tel", ph: "+233201234567", req: true }), "Include the country code. We text a code to confirm.")}<button class="btn-light" type="submit" style="width:100%">Send code</button></form>`),
    "change-password": (c) => openSheet("Change password", `<form data-fx-form="change-password">${fld("Current password", inp("cur", { type: "password", req: true, ac: "current-password" }))}${fld("New password", inp("pw", { type: "password", req: true, min: 8, ac: "new-password" }), "8+ characters with a small letter, a capital letter, a number and a symbol.")}${fld("Confirm new password", inp("pw2", { type: "password", req: true, ac: "new-password" }))}<button class="btn-light" type="submit" style="width:100%">Update password</button><button class="btn-dark" type="button" data-fx="forgot-password" style="width:100%;margin-top:10px">Forgot your current password?</button></form>`),
    "delete-account": (c) => openSheet("Delete account", `<form data-fx-form="delete-account"><p>This permanently deletes your account: your profile, photos, documents, chats, job posts and projects you own. It can't be undone.</p><p class="cap2">Withdraw any money in your wallet and finish open orders or held payments first. Payment records are kept, as the law requires.</p>${fld("Your password", inp("cur", { type: "password", ac: "current-password" }), "Leave empty if you never set a password.")}${fld('Type DELETE to confirm', inp("confirm", { req: true, ph: "DELETE", ac: "off" }))}<button class="btn-danger" type="submit" style="width:100%">Delete my account</button></form>`),
    "member-more": (c, el) => openSheet(el.dataset.name || "Member", `<div class="safety-list"><button class="acc-row" data-fx="report-member" data-id="${esc(el.dataset.id)}" data-name="${esc(el.dataset.name)}"><span class="tx"><b>Report</b><small>Tell BAID X about a scam, harassment or a fake profile.</small></span></button><button class="acc-row" data-fx="block-member" data-id="${esc(el.dataset.id)}" data-name="${esc(el.dataset.name)}"><span class="tx"><b>Block</b><small>They can't message you and you won't see them.</small></span></button></div>`),
    "report-member": (c, el) => openSheet(`Report ${el.dataset.name || "member"}`, `<form data-fx-form="report-member"><input type="hidden" name="id" value="${esc(el.dataset.id)}" />${fld("What happened?", sel("category", REPORT_CATS, "scam"))}${fld("Details (optional)", area("notes", { max: 1000, ph: "What they said or did. BAID X keeps this private." }))}${chk("block", "Also block this person", true)}<button class="btn-light" type="submit" style="width:100%">Send report</button><p class="cap2" style="margin-top:10px">BAID X reviews every report within 24 hours. In danger? Call 112.</p></form>`),
    "block-member": (c, el) => openSheet(`Block ${el.dataset.name || "member"}?`, `<p>They won't be able to message you, and you won't see them in Discover or your chats. They aren't told. You can unblock them in Profile → Blocked people.</p><button class="btn-danger" style="width:100%;margin-top:12px" data-fx="block-confirm" data-id="${esc(el.dataset.id)}">Block</button>`),
    "block-confirm": async (c, el) => { await rpc(c, "block_user", { p_user: el.dataset.id }); await loadBlocks(); closeSheet(); c.toast("Blocked. They can't message you."); if (/^#\/chat\//.test(location.hash)) c.go("chats"); else window.APP.route(); },
    "blocked-list": async (c) => { const l = await loadBlocks(); openSheet("Blocked people", l.length ? `<div class="safety-list">${l.map((b) => `<div class="acc-row"><span class="tx"><b>${esc(b.name || "Member")}</b><small>Blocked ${esc(new Date(b.at).toLocaleDateString())}</small></span><button class="btn-dark sm" data-fx="unblock-member" data-id="${esc(b.id)}">Unblock</button></div>`).join("")}</div>` : `<p class="cap2">You haven't blocked anyone.</p>`); },
    "unblock-member": async (c, el) => { await rpc(c, "unblock_user", { p_user: el.dataset.id }); c.toast("Unblocked"); await FX["blocked-list"](c); window.APP.route(); },
    "forgot-password": async (c) => { await c.sb.auth.signOut(); location.href = "auth.html?mode=reset"; },
    "add-past": () => openSheet("Add a past project", `<form data-fx-form="add-past">${fld("Project name", inp("name", { req: true, max: 100 }))}${fld("Client", inp("client", { max: 100 }))}${fld("Year", inp("year", { type: "number", min: 1990, step: 1 }))}${fld("What you delivered", area("description", { max: 400 }))}<button class="btn-light" type="submit" style="width:100%">Add project</button></form>`),
    "del-past": async (c, el) => { const list = [...(c.profile.past_projects_json || [])]; list.splice(+el.dataset.i, 1); await save(c, { past_projects_json: list }); await refreshMe(); },
    "del-photo": async (c, el) => { const list = [...(c.profile.portfolio_photo_urls || [])]; list.splice(+el.dataset.i, 1); await save(c, { portfolio_photo_urls: list }); await refreshMe(); },
    "add-cert": () => openSheet("Add certification", `<form data-fx-form="add-cert">${fld("Certificate name", inp("name", { req: true, max: 120, ph: "e.g. NVTI Electrical Installation" }))}${fld("Issued by", inp("issuer", { max: 120 }))}<div class="doc"><span class="tx"><b>Certificate file</b><small>Photo or PDF, up to 8 MB</small></span><label class="btn-dark sm filebtn">Choose<input type="file" name="doc" accept="image/*,application/pdf" hidden required /></label></div><button class="btn-light" type="submit" style="width:100%">Save certification</button></form>`),
    "del-cert": async (c, el) => { const { error } = await c.sb.from("worker_certifications").delete().eq("id", el.dataset.id); if (error) throw error; window.APP.route(); },
    "make-code": async (c) => { const code = await rpc(c, "create_join_code"); document.getElementById("codeBox").innerHTML = `<div class="codebig">${esc(code)}</div><p class="cap2">Shown once. Share it with your project manager.</p>`; },
    "link-yes": async (c, el) => { await rpc(c, "decide_pm_link", { p_link: el.dataset.id, p_approve: true }); c.toast("Linked"); window.APP.route(); },
    "link-no": async (c, el) => { await rpc(c, "decide_pm_link", { p_link: el.dataset.id, p_approve: false }); window.APP.route(); },
  };
  window.FX = Object.assign(window.FX || {}, FX);

  /* profile card sheet for Discover (works for guests too) */
  /* ---------- Switch account (accounts remembered on this device) ---------- */
  const maskPh = (p) => { const d = String(p || "").replace(/\D/g, ""); return d ? `+${d.slice(0, 3)} ••• ${d.slice(-3)}` : ""; };
  function accountSheet(c) {
    const me = c.uid, list = window.BX.accounts.list().slice().sort((a, b) => (b.id === me) - (a.id === me));
    const row = (a) => {
      const live = !!a.r, here = a.id === me, where = a.phone ? maskPh(a.phone) : window.BX.isPlaceholderEmail(a.email) ? "" : a.email || "";
      const sub = [ROLES[a.role]?.account || "Account", where, !live && !here ? "session expired" : ""].filter(Boolean).join(" · ");
      const act = here ? `<span class="pill ok">Signed in</span>` : live ? `<button class="btn-light sm" data-acc-go="${esc(a.id)}">Switch</button>` : `<button class="btn-dark sm" data-acc-go="${esc(a.id)}">Sign in</button>`;
      return `<div class="acct-c ${here ? "on" : ""}" data-acc="${esc(a.id)}"><span class="av" ${a.photo ? `style="background-image:url('${esc(a.photo)}')"` : ""}>${a.photo ? "" : esc(initials(a.name))}</span><span class="tx"><b>${esc(a.name)}</b><small>${esc(sub)}</small></span>${act}${here ? "" : `<button class="acct-x" data-acc-forget="${esc(a.id)}" aria-label="Remove ${esc(a.name)} from this device">${icon("plus", 14)}</button>`}</div>`;
    };
    openSheet("Switch account", `<p class="cap2">Stay signed in to several accounts and move between them in one tap.</p><div id="accRows">${list.map(row).join("")}</div>
      <button class="acct-add" data-acc-add>${icon("plus", 18)} Add another account</button>
      <div class="acct-note">${icon("shield", 15)}<span>Accounts stay signed in on this device only. Remove one to forget it here.</span></div>`);
  }
  function switching(a) {
    const root = document.getElementById("sheetRoot"); closeSheet();
    const d = document.createElement("div"); d.className = "acct-load"; d.innerHTML = `<span class="av big" ${a.photo ? `style="background-image:url('${esc(a.photo)}')"` : ""}>${a.photo ? "" : esc(initials(a.name))}</span><b>Switching to ${esc(a.name)}</b><small>Loading wallet, projects and messages…</small><div class="acct-bar"><i></i></div>`;
    document.body.appendChild(d); return d;
  }
  document.addEventListener("click", async (e) => {
    const add = e.target.closest("[data-acc-add]"); if (add) { location.href = "auth.html?mode=signin&add=1"; return; }
    const fg = e.target.closest("[data-acc-forget]"); if (fg) { e.stopPropagation(); window.BX.accounts.forget(fg.dataset.accForget); fg.closest(".acct-c").remove(); return; }
    const go = e.target.closest("[data-acc-go]"); if (!go) return;
    const id = go.dataset.accGo, a = window.BX.accounts.list().find((x) => x.id === id); if (!a) return;
    if (!a.r) { location.href = `auth.html?mode=signin&acc=${encodeURIComponent(id)}`; return; }
    const ov = switching(a), res = await window.BX.accounts.switchTo(id);
    if (res.ok) { location.hash = "#/home"; location.reload(); }
    else { ov.remove(); window.BX.toast("That account's sign-in expired. Please sign in to it again.", "err"); setTimeout(() => { location.href = `auth.html?mode=signin&acc=${encodeURIComponent(id)}`; }, 1400); }
  });
  async function openCard(kind, id) {
    const c = window.APP.state.me?.role ? window.APP.dashCtx() : null, src = { company: "companies", worker: "professionals", pm: "managers", business: "businesses" }[kind], S = window.APP.sources[src];
    const { data } = await window.BX.sb.from(S.table).select(S.cols).eq("id", id).maybeSingle();
    if (!data) return window.BX.toast("This profile isn't available.");
    const it = S.map(data), vs = data.verification_status === "verified", me = window.APP.state.me;
    openSheet(it.name, `${it.cover ? `<div class="cover-prev" style="background-image:url('${esc(it.cover)}');margin-bottom:12px"></div>` : ""}<div class="pv"><span class="av lg" ${it.image ? `style="background-image:url('${esc(it.image)}')"` : ""}>${it.image ? "" : esc(initials(it.name))}</span><h3>${esc(it.name)} ${vs ? `<span class="pill ok">Verified</span>` : ""}</h3><p class="cap2">${esc(it.tag)} · ${esc(it.place)}</p><p>${esc(it.desc)}</p></div>
      <div class="stats">${it.stats.map(([n, l]) => `<div class="stat"><b>${esc(n)}</b><small>${esc(l)}</small></div>`).join("")}</div>
      ${me?.role ? (id === c.uid ? `<p class="cap2" style="margin-top:12px">This is you.</p>` : `<button class="btn-light" style="width:100%;margin-top:14px" data-fx="message" data-id="${esc(id)}" data-name="${esc(it.name)}">Message</button><div class="safety-row"><button class="btn-dark sm" data-fx="report-member" data-id="${esc(id)}" data-name="${esc(it.name)}">Report</button><button class="btn-dark sm" data-fx="block-member" data-id="${esc(id)}" data-name="${esc(it.name)}">Block</button></div>`) : `<button class="btn-light" style="width:100%;margin-top:14px" data-action="signin">Sign in to message</button>`}`);
  }
  // Blocked people: hidden from Discover and chats, and the database stops messages both ways.
  async function loadBlocks() {
    try { const l = (await window.BX.sb.rpc("my_blocks")).data || []; window.BX.blocked = new Set(l.map((b) => b.id)); return l; } catch { window.BX.blocked = window.BX.blocked || new Set(); return []; }
  }
  const REPORT_CATS = [["scam", "Scam or asking for money outside BAID X"], ["harassment", "Harassment or threats"], ["fake_profile", "Fake profile or pretending to be someone"], ["inappropriate", "Offensive photos or words"], ["spam", "Spam"], ["other", "Something else"]];
  window.FEAT = { loadBlocks, openCard, openSheet, closeSheet, upload, publicUrl, signedUrl, fld, inp, area, sel, chk, rpc, fail, busyBtn };

  /* ---------- events ---------- */
  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-close]")) return closeSheet();
    const el = e.target.closest("[data-fx]"); if (!el || !window.APP?.state.me?.role) return;
    const fn = window.FX[el.dataset.fx]; if (!fn) return;
    e.preventDefault(); e.stopPropagation();
    try { await fn(window.APP.dashCtx(), el, e); } catch (err) { fail(window.APP.dashCtx(), err); }
  }, true);
  document.addEventListener("change", async (e) => {
    if (e.target.id !== "pfFiles" || !window.APP?.state.me?.role) return;
    const c = window.APP.dashCtx(), files = [...e.target.files].slice(0, 6);
    try { const urls = []; for (const f of files) urls.push(publicUrl(c, "portfolios", await upload(c, "portfolios", f, "work"))); await save(c, { portfolio_photo_urls: [...(c.profile.portfolio_photo_urls || []), ...urls] }); c.toast("Photos added"); await refreshMe(); } catch (err) { fail(c, err); }
  });
  document.addEventListener("change", (e) => {
    const i = e.target; if (i.type !== "file" || !i.closest("[data-fx-form]")) return;
    const lab = i.closest(".filebtn"); if (lab && i.files[0]) { const t = lab.childNodes[0]; if (t) t.textContent = i.files[0].name.slice(0, 18) + " ✓"; }
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target.closest("form[data-fx-form]"); if (!form || !window.APP?.state.me?.role) return;
    e.preventDefault();
    const c = window.APP.dashCtx(), k = form.dataset.fxForm, d = Object.fromEntries(new FormData(form)), btn = form.querySelector('[type="submit"]');
    busyBtn(btn, true);
    try {
      if (k === "edit-profile") { await submitEditProfile(c, form); c.toast("Profile saved"); await refreshMe(); c.go("profile"); }
      else if (k === "step") { await submitStep(c, form); }
      else if (k === "verification") { await submitVerification(c, form); c.toast("Submitted for review"); await refreshMe(); }
      else if (k === "add-past") { await save(c, { past_projects_json: [...(c.profile.past_projects_json || []), { name: d.name, client: d.client, year: d.year, description: d.description }] }); closeSheet(); await refreshMe(); }
      else if (k === "add-cert") { const file = form.querySelector('[name="doc"]').files[0]; const path = await upload(c, "trade-licenses", file, "cert"); const { error } = await c.sb.from("worker_certifications").insert({ worker_id: c.uid, cert_name: d.name, issuing_body: d.issuer || null, document_url: path }); if (error) throw error; closeSheet(); c.toast("Certification added"); window.APP.route(); }
      else if (k === "pm-cert") { const patch = { certification_body: d.certification_body || null, certification_number: d.certification_number || null }; const f = form.querySelector('[name="doc"]').files[0]; if (f) patch.certification_doc_url = await upload(c, "trade-licenses", f, "cert"); await save(c, patch); c.toast("Saved"); await refreshMe(); window.APP.route(); }
      else if (k === "link-code") { await rpc(c, "request_pm_link", { p_code: d.code }); c.toast("Request sent. The company will review it."); window.APP.route(); }
      else if (k === "add-email") { await addEmail(c, d.email); closeSheet(); c.toast("Check your inbox and open the link to confirm."); }
      else if (k === "step-email") { await addEmail(c, d.email); c.toast("Check your inbox and open the link to confirm."); window.APP.route(); }
      else if (k === "change-phone") { const { error } = await c.sb.auth.updateUser({ phone: d.phone.replace(/\s/g, "") }); if (error) throw new Error("Phone changes need SMS, which isn't switched on yet."); closeSheet(); c.toast("We texted you a code."); }
      else if (k === "change-password") {
        const weak = d.pw.length < 8 ? "Use at least 8 characters." : !/[a-z]/.test(d.pw) ? "Add a small letter." : !/[A-Z]/.test(d.pw) ? "Add a capital letter." : !/\d/.test(d.pw) ? "Add a number." : !/[!@#$%^&*()_+\-=\[\]{};'\\:"|<>?,./`~]/.test(d.pw) ? "Add a symbol, like ! @ # ?" : null;
        if (weak) throw new Error(weak);
        if (d.pw !== d.pw2) throw new Error("The two passwords don't match.");
        if (d.pw === d.cur) throw new Error("Choose a password different from your current one.");
        const email = (await c.sb.auth.getUser()).data.user?.email;
        if (!email) throw new Error('This account has no password yet. Sign out and use "Forgot password" to set one.');
        // signing in again proves the current password and gives a fresh session, so the change is never refused
        // as needing reauthentication (phone accounts can't receive that confirmation email)
        const re = await c.sb.auth.signInWithPassword({ email, password: d.cur });
        if (re.error) throw new Error("Your current password isn't right.");
        const { error } = await c.sb.auth.updateUser({ password: d.pw }); if (error) throw error;
        closeSheet(); c.toast("Password updated");
      }
      else if (k === "report-member") {
        await rpc(c, "report_member", { p_target: d.id, p_category: d.category, p_notes: d.notes || "", p_message: null });
        if (d.block) { await rpc(c, "block_user", { p_user: d.id }); await loadBlocks(); }
        closeSheet(); c.toast(d.block ? "Report sent and person blocked. Thank you." : "Report sent. Thank you.");
        if (d.block) { if (/^#\/chat\//.test(location.hash)) c.go("chats"); else window.APP.route(); }
      }
      else if (k === "delete-account") {
        if (d.confirm.trim().toUpperCase() !== "DELETE") throw new Error("Type DELETE to confirm.");
        const user = (await c.sb.auth.getUser()).data.user;
        // a password, when the account has one, proves it's the owner and not someone holding an unlocked phone
        if (d.cur) { const re = await c.sb.auth.signInWithPassword({ email: user.email, password: d.cur }); if (re.error) throw new Error("Your password isn't right."); }
        await rpc(c, "delete_my_account", {});
        window.BX.accounts.forget(user.id);
        await c.sb.auth.signOut({ scope: "local" }).catch(() => {});
        try { sessionStorage.setItem("bx-deleted", "1"); } catch { /* private mode */ }
        location.href = "index.html";
        return;
      }
    } catch (err) { fail(c, err); }
    busyBtn(btn, false);
  });
  window.addEventListener("hashchange", closeSheet);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

  window.DASH.register("step", stepView);
  window.DASH.register("edit-profile", editProfileView);
  window.DASH.register("verification", verificationView);
  window.DASH.register("portfolio", portfolioView);
  window.DASH.register("certs", certsView);
  window.DASH.register("team-link", teamLinkView);
  window.DASH.register("info", infoView);
})();
