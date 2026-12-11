(() => {
  "use strict";
  const { sb, $, $$, esc, pretty, real, toast, ROLES, JOB_CAT_BY_ID, REGIONS, categoriesFor, loadMe, checklistState, statusLabel, icon, NAV, COMMON_ROUTES, ROLE_ROUTES, ago } = window.BX;

  /* ---------- Directory sources (public-safe columns only) ---------- */
  const place = (r) => [r.city_town, r.region].filter(real).join(", ") || "Ghana";
  const num = (n, d = 0) => (Number.isFinite(Number(n)) ? Number(n).toFixed(d) : "—");
  const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  const SOURCES = {
    companies: {
      label: "Companies", role: "company", table: "company_profiles",
      cols: "id,company_name,industry_sector,company_size,city_town,region,company_logo_url,cover_url,company_overview,trust_score,verification_status,badge_tier",
      map: (r) => ({
        kind: "company", badge: r.verification_status === "verified" ? (r.badge_tier || "verified") : null, id: r.id, name: r.company_name, image: r.company_logo_url, cover: r.cover_url || null,
        desc: r.company_overview || "Company on BAID X.", tag: pretty(r.industry_sector), place: place(r),
        catId: r.industry_sector, region: r.region,
        stats: [[num(r.trust_score, 1), "Trust"], [pretty(r.company_size) || "—", "Size"]],
      }),
    },
    professionals: {
      label: "Professionals", role: "worker", table: "worker_profiles",
      cols: "id,full_name,specialty,short_bio,primary_job_category_id,years_of_experience,daily_rate_ghs,city_town,region,profile_photo_url,cover_url,portfolio_photo_urls,rank_tier,verification_status,badge_tier",
      map: (r) => {
        const trade = JOB_CAT_BY_ID[r.primary_job_category_id]?.name || r.specialty;
        return {
          kind: "worker", badge: r.verification_status === "verified" ? (r.badge_tier || "verified") : null, id: r.id, name: r.full_name, image: r.profile_photo_url, cover: r.cover_url || (r.portfolio_photo_urls || [])[0] || null,
          desc: r.short_bio || (trade ? `${trade} based in ${r.city_town || "Ghana"}.` : "Skilled professional on BAID X."),
          tag: trade || pretty(r.rank_tier) || "Professional", place: place(r), catId: r.primary_job_category_id, region: r.region, rate: Number(r.daily_rate_ghs) || null,
          stats: [[r.daily_rate_ghs ? `GH₵${num(r.daily_rate_ghs)}` : "On request", "Daily rate"], [r.years_of_experience ? `${pretty(r.years_of_experience)}${/^\d/.test(String(r.years_of_experience)) ? " yrs" : ""}` : "New", "Experience"]],
        };
      },
    },
    managers: {
      label: "Project Managers", role: "project-manager", table: "project_manager_profiles",
      cols: "id,full_name,specialization,specialization_tags,years_managing_projects,projects_managed_count,city_town,region,profile_photo_url,cover_url,verification_status,badge_tier",
      map: (r) => ({
        kind: "pm", badge: r.verification_status === "verified" ? (r.badge_tier || "verified") : null, id: r.id, name: r.full_name, image: r.profile_photo_url, cover: r.cover_url || null,
        desc: (r.specialization_tags || []).slice(0, 3).join(" · ") || "Project manager on BAID X.",
        tag: pretty(r.specialization) || "Project Manager", place: place(r), catId: r.specialization, region: r.region,
        stats: [[r.projects_managed_count ?? 0, "Projects"], [r.years_managing_projects ?? 0, "Years"]],
      }),
    },
    businesses: {
      label: "Businesses", role: "business", table: "business_profiles",
      cols: "id,business_name,specialty,short_bio,years_in_operation,crew_size,city_town,region,logo_url,cover_url,portfolio_photo_urls,verification_status,badge_tier",
      map: (r) => ({
        kind: "business", badge: r.verification_status === "verified" ? (r.badge_tier || "verified") : null, id: r.id, name: r.business_name, image: r.logo_url, cover: r.cover_url || (r.portfolio_photo_urls || [])[0] || null,
        desc: r.short_bio || "Supplier of products, equipment and materials.", tag: r.specialty || "Supplier", place: place(r),
        catId: r.specialty, region: r.region,
        stats: [[r.crew_size ?? 0, "Crew"], [r.years_in_operation ?? 0, "Years"]],
      }),
    },
  };
  // What each role most likely wants to find first when they open Discover.
  const DEFAULT_CHIP = { company: "professionals", "individual-employer": "professionals", "project-manager": "companies", business: "companies" };

  const state = { me: null, route: { name: "home", arg: "" }, filter: "all", q: "", items: [], loading: false, failed: false, f: { type: "all", cat: null, region: null }, draft: null, dirInit: false, unread: 0, notif: 0, projectId: null };
  const R = () => state.me?.role || null;


  /* ---------- Routing ---------- */
  const SUBS = ["checklist", "filters", "picker"];
  const go = (r) => { location.hash = `#/${r}`; };
  function parseHash() {
    const [path] = (location.hash || "#/home").replace(/^#\/?/, "").split("?");
    const [name, arg] = path.split("/");
    return { name: name || "home", arg: arg || "" };
  }
  function allowed(name) {
    const r = R();
    if (!r) return name === "home"; // signed-out visitors only see the landing page
    return COMMON_ROUTES.includes(name) || (ROLE_ROUTES[r] || []).includes(name);
  }
  function route() {
    let { name, arg } = parseHash();
    // keep an invitation link through sign-in: remember it as a guest, open it once signed in
    try {
      if (name === "join" && arg && !R()) sessionStorage.setItem("baidx_join", arg);
      else if (R() && sessionStorage.getItem("baidx_join")) { const t = sessionStorage.getItem("baidx_join"); sessionStorage.removeItem("baidx_join"); name = "join"; arg = t; location.replace(`#/join/${t}`); }
    } catch { /* private mode */ }
    if (!allowed(name)) name = "home";
    state.route = { name, arg };
    document.body.classList.toggle("g-on", !!R()); // every signed-in screen sits on the glass backdrop, like Chats
    const T = { home: "Ghana's work network", discover: "Discover verified professionals", jobs: "Job marketplace", work: "Work", projects: "Projects", ws: "Project workspace", chats: "Chats", chat: "Chat", profile: "Profile", notifications: "Notifications", wallet: "Wallet", invites: "Invitations", approvals: "Approvals", orgs: "Organizations", billing: "Plans & billing", catalog: "Catalog", inquiries: "Inquiries", hires: "Hires", applicants: "Applicants", step: "Complete your profile", orders: "Orders", order: "Order", engagement: "Job card", build: "My build", house: "House logbook" };
    document.title = name === "home" ? (R() ? "BAID X · Ghana's work network" : "BAID X · Hire verified professionals in Ghana, pay through escrow") : `${T[name] || "BAID X"} · BAID X`;
    const member = !!R();
    let screen;
    if (!member) screen = "landing";
    else if (name === "discover") screen = "directory";
    else if (["chats", "profile", ...SUBS].includes(name)) screen = name;
    else screen = "dash";

    $$(".screen").forEach((s) => s.classList.toggle("active", s.id === `screen-${screen}`));
    const cfg = NAV[R() || "guest"];
    const tab = cfg.parent[name] || name;
    $$("#navIn [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    $$("#sidebar [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === name || b.dataset.tab === `${name}/${arg}` || (name === "org" && b.dataset.tab === "orgs")));
    document.body.classList.toggle("is-guest", !member);
    const hideNav = !member || SUBS.includes(name) || name === "chat";
    $("#nav").hidden = hideNav;
    document.body.classList.toggle("hide-nav", hideNav);

    if (name === "checklist") renderChecklist();
    if (name === "filters") renderFilters();
    if (name === "chats" && member) renderChats();
    if (screen === "directory" && member && !state.dirInit) {
      state.dirInit = true; state.filter = DEFAULT_CHIP[R()] || "all"; renderChips(); renderFeed();
    }
    if (screen === "dash") window.DASH?.render(name, arg, dashCtx());
    window.scrollTo(0, 0);
  }

  /* ---------- Navigation (bottom bar on phones, sidebar on desktop) ---------- */
  const myInitials = () => { const me = state.me, p = me?.profile || {}; return initials(p[ROLES[me?.role]?.nameKey] || "BX"); };
  const myPhoto = () => { const p = state.me?.profile || {}; return p.profile_photo_url || p.company_logo_url || p.logo_url || ""; };
  const bellInner = () => `${icon("bell", 21)}<i class="bn" data-bn ${state.notif > 0 ? "" : "hidden"}>${state.notif > 9 ? "9+" : state.notif || ""}</i>`;
  // BAID Bot opens from beside the bell on every signed-in screen (js/baidbot.js listens for [data-bot])
  const AI_ICON = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l1.7 4.3 4.3 1.7-4.3 1.7L12 15.5l-1.7-4.3L6 9.5l4.3-1.7z"/><path d="M18.5 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>';
  const appbar = () => `<div class="appbar"><img class="ab-logo" src="assets/logo.png" alt="BAID X" /><span class="sp"></span><button class="ab-ai" data-bot aria-label="Ask BAID Bot">${AI_ICON}</button><button class="bell" data-go="notifications" aria-label="Notifications">${bellInner()}</button><button class="ab-me" data-go="profile" aria-label="My profile" ${myPhoto() ? `style="background-image:url('${esc(myPhoto())}')"` : ""}>${myPhoto() ? "" : esc(myInitials())}</button></div>`;
  function updateBell(ring) {
    $$(".bell").forEach((b) => { if (!b.querySelector("[data-bn]")) b.innerHTML = bellInner(); const n = b.querySelector("[data-bn]"); n.hidden = !(state.notif > 0); n.textContent = state.notif > 9 ? "9+" : state.notif || ""; if (ring) { b.classList.remove("ring"); void b.offsetWidth; b.classList.add("ring"); } });
  }
  function renderNav() {
    const role = R(), cfg = NAV[role || "guest"];
    const badge = (k) => (k === "chats" && state.unread > 0 ? `<i class="nbadge">${state.unread > 9 ? "9+" : state.unread}</i>` : "");
    $("#navIn").style.gridTemplateColumns = `repeat(${cfg.tabs.length}, 1fr)`;
    $("#navIn").innerHTML = cfg.tabs.map(([k, l, ic]) => `<button data-tab="${k}" aria-label="${esc(l)}"><span class="ni">${icon(ic, 24)}${badge(k)}</span><span>${esc(l)}</span></button>`).join("");
    const side = $("#sidebar");
    if (!role) { side.hidden = true; document.body.classList.remove("has-side"); return; }
    const p = state.me.profile || {}, name = p[ROLES[role].nameKey] || "Account";
    side.innerHTML = `<img class="s-logo" src="assets/logo.png" alt="BAID X" />` +
      cfg.side.map((it) => (it === "--" ? "<hr />" : `<button data-tab="${it[0]}">${icon(it[2], 20)}<span>${esc(it[1])}</span>${badge(it[0])}</button>`)).join("") +
      `<div class="s-acct"><span class="s-av">${esc(initials(name))}</span><span class="s-tx"><b>${esc(name)}</b><small>${esc(ROLES[role].short)}</small></span></div>`;
    side.hidden = false; document.body.classList.add("has-side");
  }
  async function loadUnread() {
    if (!R()) return;
    const { data } = await sb.from("conversation_participants").select("unread_count").eq("user_id", state.me.session.user.id);
    state.unread = (data || []).reduce((a, r) => a + (r.unread_count || 0), 0);
    renderNav(); route_highlight();
  }
  const route_highlight = () => { const { name, arg } = state.route; const cfg = NAV[R() || "guest"]; const tab = cfg.parent[name] || name;
    $$("#navIn [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    $$("#sidebar [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === name || b.dataset.tab === `${name}/${arg}` || (name === "org" && b.dataset.tab === "orgs"))); };

  /* ---------- Directory ---------- */
  // The members' console (same as the app's Home): five parts under a white highlight
  // that slides to the chosen one, and the share verified by BAID X once the directory
  // has loaded. It never shows how many people are on BAID X.
  const SEG = [["all", "All", '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>'],
    ["professionals", "Pros", '<path d="M5 20v-1.5A4.5 4.5 0 0 1 9.5 14h5a4.5 4.5 0 0 1 4.5 4.5V20"/><circle cx="12" cy="8" r="3.5"/><path d="M8 6h8"/>'],
    ["companies", "Companies", '<path d="M4 20V6l7-3v17M11 20h9V10l-9-3M7 9h1M7 13h1M7 17h1M15 13h1M15 17h1"/>'],
    ["managers", "PMs", '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/>'],
    ["businesses", "Suppliers", '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.7"/><circle cx="17" cy="18" r="1.7"/>']];
  function renderChips() {
    const items = state.items || [], loaded = !state.loading && !state.failed && items.length > 0;
    const at = Math.max(0, SEG.findIndex(([k]) => k === state.filter));
    $("#chips").style.setProperty("--at", at);
    $("#chips").innerHTML = '<i class="seg-hl"></i>' + SEG.map(([k, l, svg]) => `<button class="${state.filter === k ? "on" : ""}" role="tab" aria-selected="${state.filter === k}" data-chip="${k}"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${svg}</svg><span>${esc(l)}</span></button>`).join("");
    const pct = $("#dhPct"), bar = $("#dhBar");
    const share = loaded ? Math.round((items.filter((it) => it.badge).length / items.length) * 100) : null;
    if (pct) pct.textContent = share == null ? "\u2013" : `${share}%`;
    if (bar) bar.style.width = `${share || 0}%`;
  }
  const PIN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"><path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/></svg>';
  const BAG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.500"/><path d="M9 7V5.500A1.500 1.500 0 0 1 10.500 4h3A1.500 1.500 0 0 1 15 5.500V7"/></svg>';
  const KIND_LABEL = { worker: "Professional", company: "Company", pm: "Project manager", business: "Supplier" };
  const SEAL = (tier) => (tier ? window.BX.badge(tier, 17) : "");
  // Paid members carry their plan's mark (Pro, Premium, Enterprise). It says they pay for BAID X, not that BAID X
  // checked them: that is the verification seal beside it.
  const PLAN_MARK = (tier) => (tier ? `<span class="m-plan" title="${esc(pretty(tier))} member">${esc(pretty(tier))}</span>` : "");
  // Member card: identity row (avatar beside the name), a facts line and a trust line.
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const joinedLabel = (t) => { if (!Number.isFinite(t)) return ""; const d = new Date(t); return `Joined ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  // A member card: liquid glass with the member's cover photo across the top (their
  // initials, large and faint, when there is none), their photo on its edge, name and
  // badge, three fact tiles, the trust line and the actions. Same layout as the app.
  function cardHTML(it) {
    const role = R(), canInvite = (role === "company" && ["worker", "pm"].includes(it.kind)) || (role === "project-manager" && it.kind === "worker");
    const av = `<div class="t-av" ${it.image ? `style="background-image:url('${esc(it.image)}')"` : ""}>${it.image ? "" : esc(initials(it.name))}</div>`;
    const cover = it.cover ? `<div class="m-cover" style="background-image:url('${esc(it.cover)}')"></div>` : `<div class="m-cover none"><span>${esc(initials(it.name))}</span></div>`;
    const msg = role ? `<button class="b2" data-fx="message" data-id="${esc(it.id)}" data-name="${esc(it.name)}">Message</button>` : "";
    const tiles = [[String(it.place || "").split(",")[0] || "Ghana", "Based in"], ...it.stats.map(([v, l]) => [String(v).replace(/^(\d+) (\d+)$/, "$1–$2"), l])]
      .map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("");
    const b = it.badge && window.BX.BADGES[it.badge];
    const trust = b ? `<div class="t-trust ok">${SEAL(it.badge)}<span>${esc(b[1])} by BAID X</span></div>` : `<div class="t-trust"><span>Verification in progress</span></div>`;
    return `<article class="card c3 m4" data-id="${esc(it.id)}" data-kind="${esc(it.kind)}">
      <div class="m-head">${cover}${it.boosted ? '<span class="m-feat">Featured</span>' : ""}<span class="t-kind">${esc(KIND_LABEL[it.kind] || "Member")}</span>${av}<span class="m-joined">${esc(joinedLabel(it.joined))}</span></div>
      <div class="m-body"><h3><span>${esc(it.name)}</span>${SEAL(it.badge)}${PLAN_MARK(it.plan)}</h3><div class="t-tag">${esc(it.tag)}</div>
      <p class="desc">${esc(it.desc)}</p>
      <div class="m-facts">${tiles}</div>${trust}
      <div class="c-foot"><button class="b1">${canInvite ? "Invite to project" : "View profile"}</button>${msg}</div></div></article>`;
  }
  const norm = (s) => String(s || "").toLowerCase().replace(/\s*region$/, "").trim();
  function visible() {
    const q = state.q.trim().toLowerCase(), f = state.f;
    const group = f.type !== "all" ? f.type : state.filter;
    const bl = window.BX.blocked || new Set();
    return state.items.filter((it) => !bl.has(it.id) && (group === "all" || it.group === group))
      .filter((it) => !f.cat || it.catId === f.cat.id)
      .filter((it) => !f.region || (norm(it.region) && (norm(it.region).includes(norm(f.region)) || norm(f.region).includes(norm(it.region)))))
      .filter((it) => !q || `${it.name} ${it.tag} ${it.place} ${it.desc}`.toLowerCase().includes(q));
  }
  function renderFeed() {
    const feed = $("#feed");
    if (state.loading) { feed.innerHTML = '<div class="skel"></div>'.repeat(3); return; }
    if (state.failed) { feed.innerHTML = '<div class="state" style="grid-column:1/-1"><b>Couldn\'t load the directory</b>Check your connection and try again.</div>'; return; }
    const list = visible();
    feed.innerHTML = list.length ? list.map(cardHTML).join("") : '<div class="state" style="grid-column:1/-1"><b>No results</b>Try another search, category or location.</div>';
  }
  // Discover order (same as the app): boosted profiles, then paid plans (Enterprise, Premium, Pro), then verified
  // members, then the earliest members first.
  const PLAN_RANK = { enterprise: 3, premium: 2, pro: 1 };
  function rankMembers(items, promo) {
    const plan = new Map((promo.members || []).map((m) => [m.id, m.tier]));
    const boosted = new Set((promo.boosts || []).filter((b) => !["job", "project", "business_listing"].includes(b.type)).map((b) => b.id));
    return items.map((it) => ({ ...it, plan: plan.get(it.id) || null, boosted: boosted.has(it.id) }))
      .sort((a, b) => (b.boosted - a.boosted) || ((PLAN_RANK[b.plan] || 0) - (PLAN_RANK[a.plan] || 0)) || (!!b.badge - !!a.badge) || (a.joined - b.joined));
  }
  window.BX.rankMembers = rankMembers;
  async function loadDirectory() {
    state.loading = true; state.failed = false; renderFeed();
    try {
      const promo = sb.rpc("promoted").then(({ data }) => data || {}, () => ({}));
      const results = await Promise.all(Object.entries(SOURCES).map(async ([group, s]) => {
        const { data, error } = await sb.from(s.table).select(`${s.cols},created_at`).or("account_status.is.null,account_status.eq.active").order("created_at", { ascending: true }).limit(100);
        if (error) throw error;
        return (data || []).map((r) => ({ ...s.map(r), group, joined: Date.parse(r.created_at) || Infinity }));
      }));
      state.items = rankMembers(results.flat(), await promo);
    } catch (e) { console.error("directory load failed", e); state.failed = true; }
    state.loading = false; renderChips(); renderFeed();
    window.dispatchEvent(new CustomEvent("baidx:directory", { detail: state.failed ? null : state.items })); // the landing's badge check and price guide
  }

  /* ---------- Member shell: account screen, chats ---------- */
  function paintMember() {
    const me = state.me, member = !!me?.role;
    document.body.classList.toggle("is-member", member);
    $("#joinBtn").hidden = member; $("#filterBtn").hidden = !member; $("#dirBell").hidden = !member; $("#dirBot").hidden = !member;
    if (member) { $("#dirBell").innerHTML = bellInner(); $$("[data-appbar]").forEach((el) => { el.innerHTML = appbar(); }); }
    $("#chatsGuest").hidden = member; $("#chatsMember").hidden = !member;
    $("#profileGuest").hidden = member; $("#profileMember").hidden = !member;
    if (!member) return;
    const role = ROLES[me.role], p = me.profile || {}, cl = checklistState(me.role, p);
    state.cl = cl;
    const name = p[role.nameKey] || "Your account", phone = p[role.phoneKey] || me.session.user.phone || (window.BX.isPlaceholderEmail(me.session.user.email) ? "" : me.session.user.email) || "";
    const photo = p.profile_photo_url || p.company_logo_url || p.logo_url;
    $("#accAvatar").style.backgroundImage = photo ? `url('${photo.replace(/'/g, "%27")}')` : "";
    $("#accAvatar").textContent = photo ? "" : initials(name);
    const verified = p.verification_status === "verified";
    $("#accCover").style.backgroundImage = p.cover_url ? `url('${p.cover_url.replace(/'/g, "%27")}')` : "";
    $("#accName").textContent = name; $("#accPhone").textContent = phone ? (/^\d/.test(phone) ? `+${phone}` : phone) : "";
    $("#accSeal").hidden = !verified; $("#accSeal").innerHTML = verified ? window.BX.badge(p.badge_tier, 17) : "";
    // your paid plan's mark, as others see it on your card
    sb.rpc("effective_plan", { p_user: me.session.user.id, p_org: null }).then(({ data }) => { const el = $("#accPlan"); if (!el) return; const t = data?.paid ? data.tier : null; el.hidden = !t; el.innerHTML = PLAN_MARK(t); }, () => {});
    $("#accRole").textContent = role.account;
    $("#accStatus").className = verified ? "vt" : ""; $("#accStatus").innerHTML = verified ? `<span style="color:${(window.BX.BADGES[p.badge_tier] || window.BX.BADGES.verified)[0]}">${icon("seal", 14)}</span> ${esc((window.BX.BADGES[p.badge_tier] || window.BX.BADGES.verified)[1])}` : esc(statusLabel(p.verification_status));
    // verified members don't need the checklist any more: show the badge instead
    document.querySelector(".acc-card.check").hidden = verified;
    $("#accVerified").hidden = !verified;
    $("#accVerified").innerHTML = verified ? (() => { const [col, label, sub] = window.BX.BADGES[p.badge_tier] || window.BX.BADGES.verified; return `<div class="verified-card" style="border-color:${col}55"><span class="vc-ic" style="color:${col};background:${col}1f">${icon("seal", 26)}</span><span><b>${esc(label)} ${esc(role.account.toLowerCase())}</b><small>${esc(sub)}. The badge shows on your profile and cards.</small></span></div>`; })() : "";
    $("#accCount").textContent = `${cl.done}/${cl.total}`;
    $("#filterDot").hidden = !(state.f.type !== "all" || state.f.cat || state.f.region);

    const row = (t, d, to, fx) => `<button class="acc-row" ${fx ? `data-fx="${fx}"` : to ? `data-go="${to}"` : "data-soon"}><span class="tx"><b>${esc(t)}</b><small>${esc(d)}</small></span><svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></button>`;
    // The menu comes in short groups so each account type finds things quickly (same groups as the app).
    const I = {
      edit: ["Edit profile", "Your name, photo and details.", "edit-profile"],
      verify: ["Verification documents", "Verify your identity.", "verification"],
      portfolio: ["Portfolio", "Photos of work you have finished.", "portfolio"],
      certs: ["Certifications", "Trade certificates and licences.", "certs"],
      growth: ["Career growth", "Experience, level and certifications.", "growth"],
      wallet: ["Wallet", "Balance, earnings and withdrawals.", "wallet"],
      billing: ["Plans & billing", "Your plan, payments and receipts.", "billing"],
      orgs: ["Organizations", "Teams, people, roles and access.", "orgs"],
      materials: ["Materials", "Building materials from suppliers.", "materials"],
      equipment: ["Equipment", "Rent or buy machines and tools.", "equipment"],
      orders: ["My orders", "Track what you have ordered.", "orders"],
      jobs: ["Job posts", "Your jobs and who applied.", "hires"],
    };
    const over = (k, t, d) => [t || I[k][0], d || I[k][1], I[k][2]];
    const groups = {
      worker: [["Your profile", [I.edit, I.portfolio, I.certs, I.growth, I.verify]], ["Money", [I.wallet, I.billing]], ["Marketplace", [I.materials, I.equipment]], ["Teams", [I.orgs]]],
      company: [["Your profile", [over("edit", "Edit company profile", "Company name, logo and details."), over("verify", null, "Verify your company.")]], ["Work", [over("jobs", null, "Post jobs and manage applicants."), ["Team & join code", "Link a project manager to your company.", "team-link"], I.orgs]], ["Money", [over("wallet", null, "Add money, earnings and withdrawals."), ["Payments", "Worker payments and records.", "payments"], I.billing]], ["Marketplace", [I.materials, I.equipment, I.orders]]],
      "project-manager": [["Your profile", [I.edit, over("portfolio", "Past projects", "Projects you have delivered."), over("certs", null, "Project management certificates."), I.verify]], ["Work", [["Link a company", "Join a company with its code.", "team-link"], I.orgs]], ["Money", [I.wallet, I.billing]], ["Marketplace", [I.materials, I.equipment]]],
      business: [["Your profile", [over("edit", "Edit business profile", "Business name, logo and details."), over("portfolio", null, "Your products and past supply."), over("verify", null, "Verify your business.")]], ["Sales", [["Catalog", "Your products and equipment for sale or rent.", "catalog"], ["Orders", "Orders from buyers, paid through escrow.", "orders"]]], ["Money", [I.wallet, I.billing]], ["Teams", [I.orgs]]],
      "individual-employer": [["Your profile", [I.edit, I.verify]], ["Hiring", [["Post a job", "Hire a professional for your home.", "post-job"], I.jobs]], ["Money", [over("wallet", null, "Add money and pay for work."), I.billing]], ["Marketplace", [I.materials, I.equipment, I.orders]], ["Teams", [I.orgs]]],
    };
    $("#accMenu").innerHTML = groups[me.role].map(([h, items]) => `<p class="acc-label">${esc(h)}</p><div class="acc-group">${items.map(([t, d, to]) => row(t, d, to)).join("")}</div>`).join("");
    $("#accAccount").innerHTML = [row("Add email", "Verify the email address for this account.", null, "add-email"), row("Change phone", "Update the mobile number linked to this account.", null, "change-phone"), row("Switch account", "Use another account on this device.", null, "switch-account"), row("Change password", "Set a new password for sign-in.", null, "change-password"), row("Blocked people", "People you blocked can't message you.", null, "blocked-list"), row("Delete account", "Permanently remove your account and everything in it.", null, "delete-account")].join("");
    $("#accInfo").innerHTML = [row("User guide", "How to use BAID X, step by step, for every role.", null, "open-docs"), row("Help center", "Guides and support articles.", "info/help"), row("Terms of service", "Read our service terms.", null, "open-terms"), row("Privacy policy", "Read how we handle your information.", null, "open-privacy"), row("Contact us", "info@baidencreatives.org · +233 20 607 1106", null, "open-contact"), row("About BAID X", "An organization under Baiden Creatives.", null, "open-about")].join("");
  }

  const HOURGLASS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 21h12M7 3c0 5 5 5 5 9s-5 4-5 9M17 3c0 5-5 5-5 9s5 4 5 9"/></svg>';
  const CHECK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>';
  function renderChecklist() {
    const me = state.me; if (!me?.role) return;
    const cl = checklistState(me.role, me.profile), pct = Math.round((cl.done / cl.total) * 100);
    $("#ckStatus").textContent = statusLabel(me.profile?.verification_status);
    $("#ckDone").textContent = `${cl.done} of ${cl.total} completed`; $("#ckPct").textContent = `${pct}%`; $("#ckBar").style.width = `${pct}%`;
    $("#ckList").innerHTML = cl.items.map((i, n) => `<button class="ck-item" data-go="step/${n}"><span class="ic ${i.done ? "ok" : "warn"}">${i.done ? CHECK : HOURGLASS}</span>
      <span class="tx"><b>${esc(i.title)}</b><small>${esc(i.desc)}</small></span><span class="st ${i.done ? "ok" : "warn"}">${i.done ? "Done" : "Pending"}</span>
      <svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></button>`).join("");
  }

  async function renderChats() {
    return window.MARKET.chatsList($("#chatsMember"), dashCtx());
  }

  /* ---------- Filters ---------- */
  const TYPE_ROLE = { companies: "company", professionals: "worker", managers: "project-manager", businesses: "business" };
  const TYPE_LABEL = { all: "Any type", ...Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, v.label])) };
  function renderFilters() {
    const d = state.draft ||= { ...state.f };
    const frow = (key, ico, title, value, disabled) => `<button class="f-row ${disabled ? "off" : ""}" data-pick="${key}"><span class="ic">${ico}</span><span class="tx"><b>${title}</b><small>${esc(value)}</small></span>
      <svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></button>`;
    $("#fList").innerHTML =
      frow("type", icon("team", 20), "Type", TYPE_LABEL[d.type]) +
      frow("cat", BAG, "Category", d.cat ? d.cat.name : d.type === "all" ? "Choose a type first" : "Any category", d.type === "all") +
      frow("region", PIN, "Location", d.region || "Any location");
  }
  function openPicker(key) {
    const d = state.draft;
    let title, items, current;
    if (key === "type") { title = "Type"; items = Object.entries(TYPE_LABEL).map(([id, name]) => ({ id, name })); current = d.type; }
    else if (key === "cat") {
      if (d.type === "all") return toast("Choose a type first.");
      title = "Category"; items = [{ id: "", name: "Any category" }, ...categoriesFor(TYPE_ROLE[d.type]).items]; current = d.cat?.id || "";
    } else { title = "Location"; items = [{ id: "", name: "Any location" }, ...REGIONS.map((r) => ({ id: r, name: r }))]; current = d.region || ""; }
    $("#pkTitle").textContent = title; $("#pkList").dataset.key = key;
    $("#pkList").innerHTML = items.map((i) => `<button class="pk ${i.id === current ? "on" : ""}" data-id="${esc(i.id)}"><span>${esc(i.name)}</span>${i.desc ? `<small>${esc(i.desc)}</small>` : ""}</button>`).join("");
    go("picker");
  }
  $("#pkList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]"); if (!b) return;
    const key = $("#pkList").dataset.key, d = state.draft, id = b.dataset.id;
    if (key === "type") { if (id !== d.type) d.cat = null; d.type = id; }
    else if (key === "cat") d.cat = id ? categoriesFor(TYPE_ROLE[d.type]).items.find((i) => i.id === id) : null;
    else d.region = id || null;
    history.back();
  });
  $("#fClear").addEventListener("click", () => { state.draft = { type: "all", cat: null, region: null }; renderFilters(); });
  $("#fApply").addEventListener("click", () => {
    state.f = { ...state.draft }; state.draft = null;
    if (state.f.type !== "all") state.filter = state.f.type; renderChips(); renderFeed(); paintMember(); go("discover");
  });

  /* ---------- Context shared with the dashboards (js/dash.js) ---------- */
  const dashCtx = () => ({
    sb, me: state.me, uid: state.me.session.user.id, role: state.me.role, profile: state.me.profile || {}, cl: state.cl,
    go, toast, state,
    // open Discover pre-filtered to a trade (used by the client's quick tiles)
    openDiscover: (type, cat) => { state.filter = type; state.f = { type, cat: cat || null, region: null }; state.dirInit = true; renderChips(); renderFeed(); paintMember(); go("discover"); },
  });

  /* ---------- Events ---------- */
  document.addEventListener("click", async (e) => {
    const t = e.target;
    const tab = t.closest("[data-tab]"); if (tab) return go(tab.dataset.tab);
    const g = t.closest("[data-go]"); if (g) { if (g.dataset.go === "filters") state.draft = { ...state.f }; return go(g.dataset.go); }
    if (t.closest("[data-back]")) { if (history.length > 1) history.back(); else go("home"); return; }
    const chip = t.closest("[data-chip]"); if (chip) { state.filter = chip.dataset.chip; state.f.type = "all"; state.f.cat = null; renderChips(); renderFeed(); return; }
    const pick = t.closest("[data-pick]"); if (pick) return openPicker(pick.dataset.pick);
    if (t.closest("#logout")) { const me = state.me?.session?.user?.id; if (me) window.BX.accounts.signedOut(me); await sb.auth.signOut(); location.hash = "#/home"; location.reload(); return; }
    if (t.closest("[data-soon]")) return toast("This screen is built in the next stage.");
    const sign = t.closest("[data-action='join'],[data-action='signin']");
    if (sign) { const gr = sign.dataset.group; const mode = sign.dataset.action === "signin" ? "signin" : "signup"; return void (location.href = gr ? `auth.html?mode=${mode}&group=${gr}` : "auth.html"); }
    const card = t.closest(".card");
    if (card && !t.closest("[data-fx]")) {
      const role = R(), kind = card.dataset.kind;
      if (role === "company" && ["worker", "pm"].includes(kind)) return window.PROJ?.openInvite(kind, card.dataset.id);
      if (role === "project-manager" && kind === "worker") return window.PROJ?.openInvite("worker", card.dataset.id);
      return window.FEAT.openCard(kind, card.dataset.id);
    }
  });
  $("#q").addEventListener("input", (e) => { state.q = e.target.value; renderFeed(); });
  window.addEventListener("hashchange", route);
  window.APP = { state, go, route, dashCtx, appbar, updateBell, sources: SOURCES, cardHTML, renderNav: () => renderNav(), loadUnread: () => loadUnread(), refresh: async () => { state.me = await loadMe(); paintMember(); renderNav(); route(); } };

  /* ---------- Boot ---------- */
  renderChips(); renderNav(); // a website opens straight on the page: no splash
  // visitors (no saved session) see the landing at once instead of waiting on the account check
  try { if (!Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k))) route(); } catch { /* storage blocked: the boot below routes */ }
  try { if (sessionStorage.getItem("bx-deleted")) { sessionStorage.removeItem("bx-deleted"); setTimeout(() => toast("Your account has been deleted."), 600); } } catch { /* storage blocked */ }
  (async () => {
    state.me = await loadMe();
    if (state.me && !(await window.BX.sessionAlive())) { toast("Your sign-in expired. Please sign in again."); setTimeout(() => location.replace("auth.html"), 1200); return; }
    if (state.me && !state.me.role) { location.replace("auth.html"); return; }
    if (state.me) await window.FEAT?.loadBlocks?.();
    paintMember(); renderNav(); route(); loadDirectory(); loadUnread();
    window.dispatchEvent(new Event("baidx:member"));
  })();
  // The members' page sits on the same architect's drawing as the landing, drifting up
  // slowly as the page scrolls (parallax) so the glass cards always have depth behind them.
  (() => {
    const src = document.querySelector("#screen-landing .lp-bg"), dir = document.getElementById("screen-directory");
    if (!src || !dir) return;
    const bg = src.cloneNode(true); bg.classList.add("dir-bg"); dir.prepend(bg);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let queued = false;
    addEventListener("scroll", () => {
      if (queued || !dir.classList.contains("active")) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; bg.style.setProperty("--y", `${Math.min(scrollY * 0.12, 160).toFixed(1)}px`); });
    }, { passive: true });
  })();
})();
