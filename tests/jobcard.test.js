const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = (f) => fs.readFileSync(f, "utf8");
const sql = read("supabase/phase14_job_cards.sql");

test("job card SQL: RLS on, tables read-only, every write is a guarded function", () => {
  for (const t of ["job_card_items", "job_card_materials", "job_card_photos", "job_card_signoffs"]) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(sql, new RegExp(`create policy ${t}_select on public\\.${t} for select to authenticated using \\(public\\.job_card_party\\(engagement_id\\) is not null`));
  }
  assert.match(sql, /revoke insert, update, delete on public\.job_card_items, public\.job_card_materials, public\.job_card_photos, public\.job_card_signoffs from anon, authenticated/);
  for (const fn of ["job_card_item_add", "job_card_item_progress", "job_card_item_remove", "job_card_material_add", "job_card_material_used", "job_card_material_remove", "job_card_photo_add", "job_card_photo_remove", "job_card_sign"]) {
    assert.match(sql, new RegExp(`function public\\.${fn}\\(`));
    assert.match(sql, new RegExp(`grant execute on function [^;]*public\\.${fn}\\(`));
  }
  assert.doesNotMatch(sql, /grant [^;]* to anon/);
});

test("job card SQL: nothing is deleted, photos are kept as evidence", () => {
  assert.doesNotMatch(sql, /\bdelete from\b/i);
  assert.match(sql, /set removed_at = now\(\)/);
  assert.match(sql, /create policy job_cards_keep on storage\.objects as restrictive for delete/);
  assert.match(sql, /'job-cards', 'job-cards', false/, "the photo bucket is private");
  assert.match(sql, /not exists \(select 1 from storage\.objects where bucket_id = 'job-cards' and name = p_path\)/, "a photo must really be uploaded");
});

test("job card SQL: only the worker or PM records progress; sign-off by all releases escrow", () => {
  assert.match(sql, /if me not in \('worker','pm'\) then raise exception 'only the worker or the PM can record progress'/);
  assert.match(sql, /if me not in \('worker','pm'\) then raise exception 'only the worker or the PM can log materials used'/);
  assert.match(sql, /the worker has signed off, so the card is locked/);
  assert.match(sql, /if me = 'worker' and g\.status = 'active' then[\s\S]*auto_release_at = now\(\) \+ interval '3 days'/);
  assert.match(sql, /\(not need_pm or exists \(select 1 from job_card_signoffs where engagement_id = p_eng and party = 'pm'\)\) then\s+r := public\._escrow_release/);
});

test("job card UI: replaces the engagement page, wired for worker, client and PM", () => {
  const html = read("index.html"), common = read("js/common.js"), esc = read("js/escrow.js"), jc = read("js/jobcard.js"), proj = read("js/projects.js"), css = read("css/escrow.css");
  assert.ok(html.indexOf("js/jobcard.js") > html.indexOf("js/escrow.js"), "loads after escrow.js");
  assert.match(jc, /window\.DASH\.register\("engagement", view\)/);
  assert.doesNotMatch(esc, /register\("engagement"/, "only one engagement view");
  assert.match(common, /"project-manager": \[[^\]]*"engagement"/);
  assert.match(proj, /window\.JOBCARD\.projectRows/);
  for (const k of ["Scope", "Materials", "Evidence", "Payments", "Completion"]) assert.match(jc, new RegExp(`<h4>${k}</h4>`));
  assert.match(jc, /JOB #BX-/);
  assert.match(jc, /from\("job-cards"\)\.upload/);
  assert.doesNotMatch(jc + css, /[\u{1F300}-\u{1FAFF}]/u, "no emoji");
  assert.doesNotMatch(css, /backdrop-filter/);
  new Function(jc); new Function(esc);
});

test("my build: client-only, read-only table, built from job cards; wired on web", () => {
  const sql = read("supabase/phase15_my_build.sql"), b = read("js/build.js"), html = read("index.html"), common = read("js/common.js"), dash = read("js/dash.js");
  assert.match(sql, /alter table public\.client_builds enable row level security/);
  assert.match(sql, /revoke insert, update, delete on public\.client_builds from anon, authenticated/);
  assert.match(sql, /my build is for client accounts/);
  assert.match(sql, /where g\.payer_id = auth\.uid\(\) and g\.payer_role = 'individual_employer'/, "only the caller's own hires");
  assert.match(sql, /worker_signed and not client_signed/, "waiting = cards the worker signed and the client has not");
  assert.ok(html.indexOf("js/build.js") > html.indexOf("js/jobcard.js"));
  assert.match(b, /window\.DASH\.register\("build", view\)/);
  assert.match(common, /"individual-employer": \[[^\]]*"build"/); assert.match(common, /\["build", "My build", "site"\]/);
  assert.match(dash, /window\.BUILD\.homeCard\(c\)/);
  for (const t of ["Held in escrow", "Waiting for you", "Finish date", "Jobs in this build"]) assert.match(b, new RegExp(t));
  new Function(b);
});

test("house logbook: client-only reminders, trusted team from paid jobs, daily notice; wired on web", () => {
  const sql = read("supabase/phase16_house_logbook.sql"), h = read("js/house.js"), html = read("index.html"), common = read("js/common.js"), dash = read("js/dash.js");
  assert.match(sql, /alter table public\.house_reminders enable row level security/);
  assert.match(sql, /revoke insert, update, delete on public\.house_reminders from anon, authenticated/);
  assert.match(sql, /the house logbook is for client accounts/);
  assert.match(sql, /choose someone from your trusted team/, "a reminder can only name someone the client has paid");
  assert.match(sql, /status = 'released'\)/);
  assert.doesNotMatch(sql, /\bdelete from\b/i);
  assert.match(sql, /cron\.schedule\('house-reminders'/);
  assert.match(sql, /h\.notified_on is null or h\.notified_on < h\.due_on/, "one notice per due date");
  assert.ok(html.indexOf("js/house.js") > html.indexOf("js/build.js"));
  assert.match(h, /window\.DASH\.register\("house", view\)/);
  assert.match(common, /"individual-employer": \[[^\]]*"house"/); assert.match(common, /\["house", "House logbook", "home"\]/);
  assert.match(dash, /window\.HOUSE\.homeCard\(c\)/);
  for (const t of ["Who did what", "Coming up", "My trusted team", "Add reminder"]) assert.match(h, new RegExp(t));
  new Function(h);
});

test("marketplace: every role browses photo listings; suppliers add up to 6 photos; ordering stays with buyers", () => {
  const cat = read("js/catalog.js"), mk = read("js/market.js"), common = read("js/common.js"), html = read("index.html"), sql = read("supabase/phase17_catalog_gallery.sql"), css = read("css/escrow.css");
  assert.ok(html.indexOf("js/catalog.js") > html.indexOf("js/market.js"));
  assert.match(cat, /window\.DASH\.register\("equipment", view\("equipment"\)\)/); assert.match(cat, /window\.DASH\.register\("materials", view\("products"\)\)/);
  assert.doesNotMatch(mk, /register\("equipment"/, "only one buyer view");
  for (const r of ["worker", "company", "\"project-manager\"", "\"individual-employer\""]) assert.match(common, new RegExp(`${r}: \\[[^\\]]*"equipment"[^\\]]*\\]`));
  assert.match(cat, /const CAN_ORDER = \["company", "individual-employer"\]/, "matches place_order's buyer roles");
  assert.match(cat, /const MAX = 6/); assert.match(mk, /multiple hidden data-mk-pick/); assert.match(mk, /window\.CATALOG\.uploadPhotos/);
  assert.match(cat, /mk-slides/); assert.match(cat, /function lightbox/); assert.match(cat, /\.eq\("business_id", c\.uid\)/, "suppliers only edit their own listings");
  assert.match(sql, /'images', coalesce\(e\.image_urls, '\{\}'\)/); assert.match(sql, /'images', coalesce\(p\.image_urls, '\{\}'\)/);
  assert.doesNotMatch(css, /backdrop-filter/);
  new Function(cat); new Function(mk);
});

test("colours: the logo's black and white only; no gold, cream, amber or yellow in the UI", () => {
  const glob = (d, ext) => fs.readdirSync(d).filter((f) => f.endsWith(ext)).map((f) => `${d}/${f}`);
  const files = [...glob("css", ".css"), ...glob("js", ".js"), "index.html", "auth.html"].filter((f) => !/admin/.test(f));
  const warm = (r, g, b) => r > 150 && g > 90 && r - b > 60 && g - b > 40;
  const flag = /#fcd116/i; // the yellow in Ghana's flag beside the phone field
  for (const f of files) {
    const s = read(f).replace(new RegExp(flag.source, "gi"), "");
    for (const m of s.matchAll(/#([0-9a-f]{6})\b/gi)) { const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)); assert.ok(!warm(r, g, b), `${f}: ${m[0]}`); }
    for (const m of s.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g)) assert.ok(!warm(+m[1], +m[2], +m[3]), `${f}: ${m[0]}`);
  }
});

test("member cards: glass with the cover photo, three fact tiles and the join date; the landing's drawing behind them", () => {
  const app = read("js/app.js"), css = read("css/glass-dash.css"), html = read("index.html");
  assert.match(app, /class="card c3 m4"/);
  assert.match(app, /m-cover" style="background-image:url\('\$\{esc\(it\.cover\)\}'\)"/, "the cover photo is shown");
  assert.match(app, /"Based in"/); assert.match(app, /Joined \$\{MONTHS/);
  assert.match(app, /bg\.classList\.add\("dir-bg"\)/);
  assert.match(css, /\.m4 \.m-cover \{[^}]*mask-image/);
  assert.ok(html.indexOf('class="dir-head"') > html.indexOf('</header>', html.indexOf('id="screen-directory"')), "the heading scrolls away, outside the sticky bar");
  new Function(app);
});

test("members' console: no member numbers, five parts with a sliding highlight, verified share", () => {
  const app = read("js/app.js"), html = read("index.html"), css = read("css/glass-dash.css");
  for (const id of ["chips", "dhPct", "dhBar", "q"]) assert.match(html, new RegExp(`id="${id}"`));
  for (const id of ["dhTotal", "dhFound"]) assert.doesNotMatch(html, new RegExp(`id="${id}"`), "no member counts");
  assert.doesNotMatch(app, /members?\$\{|\$\{list\.length\} found/, "no member counts");
  assert.match(app, /setProperty\("--at", at\)/);
  assert.match(app, /state\.loading = false; renderChips\(\); renderFeed\(\);/, "counts fill in once the directory loads");
  assert.match(css, /\.seg \.seg-hl \{[^}]*translateX\(calc\(var\(--at\) \* 100%\)\)/);
  new Function(app);
});

test("visitor tools: the badge check and price guide code stays safe without its sections, which the owner took off the landing", () => {
  const html = read("index.html"), land = read("js/landing.js"), app = read("js/app.js");
  for (const id of ["lp-check", "lp-rates", "lpCheckOut", "lpRates"]) assert.doesNotMatch(html, new RegExp(`id="${id}"`));
  assert.doesNotMatch(html, /href="#lp-check"|href="#lp-rates"/, "no menu links to removed sections");
  assert.match(land, /if \(!checkOut\) return;/); assert.match(land, /if \(!ratesEl\) return;/);
  assert.match(app, /new CustomEvent\("baidx:directory"/); assert.match(app, /rate: Number\(r\.daily_rate_ghs\) \|\| null/);
  assert.match(land, /function tradeRates\(list, reg\)/); assert.match(land, /q\.length < 3/);
  assert.match(land, /m\.badge && String\(m\.name/, "the badge check lists verified members only");
  assert.doesNotMatch(land, /Not verified yet/);
  assert.match(land, /const MIN_SAMPLES = 3/); assert.match(land, /r >= m0 \/ 3 && r <= m0 \* 3/);
  assert.match(land, /setTimeout\(\(\) => \{ if \(!loaded\) renderRates\(\); \}, 8000\)/);
  assert.match(html, /id="lpMenuBtn"[^>]*aria-expanded="false" aria-controls="lpMenu"/); assert.match(html, /id="lpMenu" hidden/);
  assert.match(html, /EXAMPLE  &#183;  JOB #BX-10482/);
  new Function(land);
});

test("website opens straight on the landing: no splash; the opening caption rises in", () => {
  const html = read("index.html"), app = read("js/app.js"), land = read("js/landing.js"), css = read("css/landing.css");
  assert.doesNotMatch(html, /id="splash"/); assert.doesNotMatch(app, /runSplash/);
  assert.match(app, /sb-\.\+-auth-token/, "visitors are routed before the account check");
  assert.doesNotMatch(html, /id="lpStack"/); assert.doesNotMatch(land, /lpStack/);
  assert.match(css, /@keyframes lpUp/); assert.match(css, /\.lp-film \.cap\.hero > \* \{ animation: lpUp/);
  new Function(land); new Function(app);
});

test("landing film: scan, exploded glass floors and the plan, captions, then How it works, same timing as the app", () => {
  const html = read("index.html"), film = read("js/film.js"), data = read("js/film-data.js"), css = read("css/landing.css");
  let dart = ""; try { dart = read("../baid-x-mobile-/lib/features/directory/presentation/landing_film.dart"); } catch { /* the app repo is not always next to this one */ }
  // markup: the film, four captions (the first is the opening screen with both buttons), the sentence, four panels
  assert.match(html, /<section class="lp-film" id="lpFilm"/); 
  assert.match(html, /class="cap hero" data-cap>[\s\S]*?data-action="join"[\s\S]*?data-action="signin"/);
  assert.doesNotMatch(html, /id="lpSay"/, "no white sentence section"); assert.doesNotMatch(html, /data-feat=|class="lp-feats"|id="lp-check"|id="lp-rates"/, "the owner removed the cards, the badge check and the price guide");
  assert.ok(html.indexOf('id="lpFilm"') < html.indexOf('id="lp-how"'), "How it works follows the film");
  assert.ok(html.indexOf('src="js/film-data.js"') < html.indexOf('src="js/film.js"') && html.indexOf('src="js/film.js"') < html.indexOf('src="js/landing.js"'));
  // generated data has the model and the plan
  const sandbox = { window: {} }; new Function("window", data)(sandbox.window);
  const D = sandbox.window.BX_FILM;
  assert.ok(D.edges.length > 500 && D.faces.length > 100 && D.plan.length > 50); assert.equal(D.drawings, undefined);
  D.edges.forEach((e) => assert.equal(e.length, 6)); D.faces.forEach((q) => assert.equal(q.length, 12));
  // timing: camera keys, mixes and caption windows
  assert.match(film, /const KEYS = \[\[0, 38, 10, 36, 5\.5, 7\.5\], \[0\.25, 24, 16, 28, 5, 7\], \[0\.5, -6, 22, 31, 7\.5, 6\], \[0\.75, -30, 34, 26, 3, 5\.5\], \[1, -40, 89, 24, 0, 5\]\]/);
  assert.match(film, /const CAPS = \[\[-1, 0\.1\], \[0\.19, 0\.42\], \[0\.47, 0\.7\], \[0\.74, 0\.88\], \[0\.9, 1\.08\]\]/);
  assert.equal((html.match(/data-cap[ >]/g) || []).length, 5, "the plan gets its own caption"); assert.match(html, /Start free, in a minute\./);
  // How it works and Who it's for play like the film: scroll-driven scenes, icons drawing in, words coming in
  const scenes = read("js/scenes.js");
  for (const id of ["lp-how", "lp-for"]) assert.match(html, new RegExp(`id="${id}" class="lp-scenes" data-scenes`));
  assert.equal((html.match(/data-scene="/g) || []).length, 8, "three steps and five roles");
  assert.ok(html.indexOf('src="js/film.js"') < html.indexOf('src="js/scenes.js"'));
  assert.match(scenes, /const PER = 0\.35;/); assert.match(scenes, /search: \[\["c", 10\.5, 10\.5, 6\.5\], \["p", 15\.2, 15\.2, 20\.5, 20\.5\]\]/);
  assert.match(scenes, /shown \+= \(goal - shown\) \* 0\.45/); assert.match(scenes, /prefers-reduced-motion: reduce/);
  assert.match(css, /section\.lp-scenes \{ padding: 0; height: calc\(100svh \+ var\(--scenes, 3\) \* 35svh\); \}/);
  assert.match(html, /id="lp-faq" data-reveal/); new Function(scenes);
  if (dart) { let sd = ""; try { sd = read("../baid-x-mobile-/lib/features/directory/presentation/landing_scenes.dart"); } catch { /* app repo not next to this one */ }
    if (sd) { assert.match(sd, /const double kScenePer = 0\.35;/); assert.match(sd, /\('c', \[10\.5, 10\.5, 6\.5\]\)/); } }
  assert.match(film, /shown \+= \(goal - shown\) \* 0\.45/);
  assert.doesNotMatch(film, /paper|#f4f4f2|strokeDashoffset|points|scatter/, "no white paper, no dots, no drawn-in panels");
  assert.match(film, /const LIFT = 2\.6;/); assert.match(film, /explode: smooth\(0\.38, 0\.54, t\)/); assert.match(film, /glass: smooth\(0\.36, 0\.48, t\)/);
  if (dart) {
    assert.match(dart, /\[0, 38, 10, 36, 5\.5, 7\.5\]/); assert.match(dart, /\[0\.5, -6, 22, 31, 7\.5, 6\]/); assert.match(dart, /const double _kLift = 2\.6;/); for (const c of ["-1, 0\\.1", "0\\.19, 0\\.42", "0\\.47, 0\\.7", "0\\.74, 0\\.88", "0\\.9, 1\\.08"]) assert.match(dart, new RegExp(`\\[${c}\\]`));
  }
  // heights and reduced motion
  assert.match(css, /section\.lp-film \{ padding: 0; height: 280vh; height: 280svh;/);
  assert.doesNotMatch(css, /lp-say|#f4f4f2/); assert.match(css, /\.lp-film \.cap\.hero > \* \{ animation: lpUp \.35s/);
  assert.match(film, /prefers-reduced-motion: reduce/); assert.match(css, /prefers-reduced-motion: reduce\) \{\n  \.lp-bg, \.lp-film \.cap\.hero > \*/);
  // colours: black, white and greys only
  const hexes = (film + css.slice(css.indexOf("the film:"))).match(/#[0-9a-f]{6}\b/gi) || [];
  hexes.forEach((h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 6, `${h} is a grey`); });
  new Function(film);
});

test("BAID Bot: floating on the landing for visitors, answers from the baid-bot function, text escaped, no secrets in the page", () => {
  const html = read("index.html"), bot = read("js/baidbot.js"), css = read("css/baidbot.css"), fn = read("supabase/functions/baid-bot/index.ts");
  assert.ok(html.indexOf("js/baidbot.js") > html.indexOf("js/landing.js")); assert.match(html, /css\/baidbot\.css/);
  assert.match(bot, /functions\/v1\/baid-bot/); assert.match(bot, /esc\(text\)/, "replies are escaped before they are shown");
  assert.match(css, /body:not\(\.is-guest\) \.bb-fab, body:not\(\.is-guest\) \.bb-hint \{ display: none; \}/, "members open it from beside the bell, not a floating button");
  assert.doesNotMatch(bot + html, /sk-ant-|ANTHROPIC_API_KEY/, "the AI key lives only in the function's secrets");
  assert.match(fn, /Deno\.env\.get\("ANTHROPIC_API_KEY"\)/); assert.match(fn, /function limited\(ip/); assert.match(fn, /MAX_CHARS = 600/);
  assert.match(fn, /if \(!key\) return guide\(\)/, "works without a key"); assert.match(fn, /reply: topicAnswer\(last\.content\)/, "from BAID X's facts");
  new Function(bot);
});

test("BAID Bot finds real people and jobs: service-role search, public fields only, cards escaped, key never in the repo", () => {
  const fn = read("supabase/functions/baid-bot/index.ts"), sql = read("supabase/phase24_bot_match.sql"), bot = read("js/baidbot.js");
  assert.match(fn, /name: "find_people"/); assert.match(fn, /name: "find_jobs"/); assert.match(fn, /rpc\("bot_find_people"/); assert.match(fn, /rpc\("bot_find_jobs"/);
  assert.match(fn, /Never give out phone numbers or emails of members/); assert.match(fn, /round < 4/, "a bounded number of tool rounds");
  assert.match(fn, /guideMatch/, "without the AI a trade and place still find matches");
  assert.match(sql, /grant execute on function public\.bot_find_people\([^)]*\) to service_role/); assert.match(sql, /revoke all on function public\.bot_find_people\([^)]*\) from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\._bot_ai_key\(\) from public, anon, authenticated/);
  const out = sql.slice(sql.indexOf("jsonb_build_object(\n      'kind'"), sql.indexOf("into out"));
  for (const f of ["phone", "email", "ghana_card", "payout", "date_of_birth"]) assert.doesNotMatch(out, new RegExp(f), `${f} never leaves the database`);
  assert.doesNotMatch(sql + fn + bot, /sk-ant-/, "the key lives in Vault and Vercel only");
  assert.match(bot, /\$\{esc\(j\.title\)\}/, "job text is escaped"); assert.match(bot, /\$\{esc\(i\.name\)\}/, "listing text is escaped");
  assert.match(bot, /map\(\(\{ role: who, content \}\) => \(\{ role: who, content \}\)\)/, "cards are never sent back");
  assert.match(sql, /grant execute on function public\.bot_find_listings\([^)]*\) to service_role/); assert.match(fn, /name: "find_listings"/);
});

test("BAID Bot shows the site's own cards and sits beside the bell for members", () => {
  const bot = read("js/baidbot.js"), app = read("js/app.js"), html = read("index.html"), fn = read("supabase/functions/baid-bot/index.ts");
  assert.match(app, /cardHTML,/, "Discover's card is shared with the bot"); assert.match(bot, /window\.APP\.cardHTML\(it\)/, "members are drawn as Discover cards from their live row");
  assert.match(bot, /class="job"/, "jobs as Find work cards"); assert.match(bot, /class="mk-card"/, "listings as marketplace cards");
  assert.match(app, /data-bot aria-label="Ask BAID Bot"/, "the button beside the bell"); assert.match(html, /id="dirBot" data-bot/);
  assert.match(fn, /never write a member's name, a job title or a listing name/, "the answer introduces the cards, never repeats them");
  assert.match(bot, /viewer: role\(\)/, "suggestions and answers fit the account type");
});

test("app on the web: a quiet loading board in the page, then the app's own splash sketches the logo", () => {
  const html = read("app/index.html");
  assert.doesNotMatch(html, /Loading BAID X/);
  assert.match(html, /id="boot"/); assert.match(html, /flutter-first-frame/, "leaves on the app's first frame");
  assert.doesNotMatch(html, /minMs/, "no fixed wait: the app's splash plays the opening");
  assert.match(html, /prefers-reduced-motion: reduce/);
  const v = JSON.parse(read("vercel.json"));
  assert.ok(v.headers.some((h) => h.source.startsWith("/app/(canvaskit|icons)") && /stale-while-revalidate/.test(h.headers[0].value)), "the engine and icons are kept by the browser so later visits open fast");
  for (const src of ["/app/(main.dart.js|flutter_bootstrap.js|flutter.js)", "/app/assets/(.*)"]) assert.ok(v.headers.some((h) => h.source === src && /max-age=0, must-revalidate/.test(h.headers[0].value)), `${src} is checked every visit, so a fresh load never mixes an old build with a new one`);
  assert.match(read("app/flutter_bootstrap.js"), /_flutter\.loader\.load\(\);\s*$/, "starts without a service worker: the site does not serve one");
  // a visitor sees the landing at once: it is marked active while the page parses, and its scripts load before the rest
  const idx = read("index.html");
  assert.match(idx, /<main class="screen" id="screen-landing">\s*<script>[^<]*sb-\.\+-auth-token[^<]*classList\.add\("active"\)/);
  assert.ok(idx.indexOf('src="js/film.js"') < idx.indexOf('src="js/vendor/supabase.js"'), "the film loads before the sign-in library");
  assert.match(read("css/landing.css"), /\.lp-film \.cap:not\(\.hero\) \{ pointer-events: none; opacity: 0; \}/, "later captions start hidden");
  assert.match(read("css/landing.css"), /\.lp-film canvas\.on \{ opacity: 1; \}/, "the scene fades in");
  assert.match(read("css/landing.css"), /\.lp-film \.cap h1 \.accent \{ color: #fff; \}/, "the hero headline is one colour");
  let film = ""; try { film = read("../baid-x-mobile-/lib/features/directory/presentation/landing_film.dart"); } catch { /* app repo not next to this one */ }
  if (film) assert.doesNotMatch(film, /Pay only when the work is done\.',\s*style/, "the app's headline is one colour too");
});

test("www.baid-x.com: old host redirects except /api/, contact page, Baiden Creatives named, fees stated", () => {
  const vj = JSON.parse(read("vercel.json"));
  const host = vj.redirects.find((r) => r.has?.[0]?.value === "baid-x-website.vercel.app");
  assert.equal(host.destination, "https://www.baid-x.com/:path"); assert.match(host.source, /\(\?!api\/\)/);
  for (const f of ["index.html", "about.html", "terms.html", "privacy.html", "contact.html", "pricing/index.html", "sitemap.xml", "robots.txt", "llms.txt"]) assert.doesNotMatch(read(f), /baid-x-website\.vercel\.app/, f);
  const c = read("contact.html");
  assert.match(c, /info@baidencreatives\.org/); assert.match(c, /\+233 20 607 1106/); assert.match(c, /wa\.me\/233558362423">\+233 55 836 2423/); assert.match(c, /East Legon/); assert.match(c, /organization under <a href="https:\/\/www\.baidencreatives\.org\/" rel="noopener"><b>Baiden Creatives/);
  assert.match(read("sitemap.xml"), /<loc>https:\/\/www\.baid-x\.com\/contact\.html<\/loc>/);
  assert.doesNotMatch(read("robots.txt"), /admin\.html/);
  assert.match(read("terms.html"), /10% of the amount released/); assert.doesNotMatch(read("terms.html"), /\[X\]|REGISTRATION NO|test release/);
  assert.match(read("pricing/index.html"), /Other fees/); assert.match(read("404.html"), /noindex/);
  assert.match(read("supabase/functions/baid-bot/index.ts"), /an organization under Baiden Creatives/);
});

test("sign-up and account fixes: blank phone is null, duplicates checked, password change re-checks current, iPhone fields 16px", () => {
  const auth = read("js/auth.js"), fx = read("js/features.js"), css = read("css/mobile.css"), sql = read("supabase/phase19_blank_fields_null.sql");
  assert.match(auth, /S\.phone \|\| null/);
  assert.match(auth, /select\("id"\)\.eq\("id", user\.id\)\.maybeSingle\(\)/, "a duplicate counts as success only for the user's own profile");
  assert.match(auth, /already on another BAID X account/);
  assert.match(auth, /params\.get\("mode"\) === "reset"\) \{ S\.mode = "reset"/); assert.match(auth, /!GROUP && S\.mode !== "reset"/);
  assert.match(fx, /inp\("cur", \{ type: "password"/); assert.match(fx, /signInWithPassword\(\{ email, password: d\.cur \}\)/);
  assert.match(fx, /Add a capital letter\./); assert.match(fx, /Add a symbol, like ! @ # \?/); assert.match(fx, /"forgot-password":/);
  assert.match(css, /font-size: 16px !important/);
  for (const t of ["worker_profiles", "company_profiles", "project_manager_profiles", "business_profiles", "individual_employer_profiles"]) {
    assert.match(sql, new RegExp(`alter table public\\.${t} alter column \\w+ drop not null`), t);
    assert.match(sql, new RegExp(`before insert or update on public\\.${t}`), t);
  }
  // phone parsing matches the server: 9 digits after 233, starting 2, 3 or 5
  const body = auth.slice(auth.indexOf("function toE164"), auth.indexOf("function friendly"));
  const toE164 = new Function("S", `${body}; return toE164;`)({ country: { d: "233" } });
  for (const x of ["0206071106", "20 607 1106", "+233 20 607 1106", "00233206071106", "+233 020 607 1106"]) assert.equal(toE164(x), "+233206071106", x);
  for (const x of ["0206071", "0806071106", "02060711066"]) assert.equal(toE164(x), null, x);
});

test("BAID X links to its company site, www.baidencreatives.org, in data and footers", () => {
  for (const f of ["index.html", "about.html", "contact.html", "pricing/index.html", "trades/plumber/index.html"]) {
    const h = read(f);
    assert.match(h, /"name":"Baiden Creatives","url":"https:\/\/www\.baidencreatives\.org\/"/, f);
    assert.match(h, /An organization under <a href="https:\/\/www\.baidencreatives\.org\/" rel="noopener">Baiden Creatives<\/a>/, f);
  }
});

test("pricing v2: free-plan limits, no trial, 2 months free, new prices everywhere", () => {
  const bill = read("js/billing.js"), pricing = read("pricing/index.html"), sql = read("supabase/phase20_pricing_v2.sql"), bot = read("supabase/functions/baid-bot/index.ts"), home = read("index.html");
  assert.match(bill, /\["annual", "Yearly", "2 months free"\]/); assert.doesNotMatch(bill, /save 20%/);
  assert.match(bill, /5 job applications a month/); assert.match(bill, /1 open job post at a time/);
  assert.match(pricing, /Pro from GH₵200 a month/); assert.match(pricing, /GH₵1,500/); assert.match(pricing, /GH₵6,000/); assert.match(pricing, /No free trial/);
  assert.match(sql, /'worker', 'pro', 200/); assert.match(sql, /'company', 'enterprise', 6000/); assert.match(sql, /- 'trial_days'/); assert.match(sql, /paystack_plan_code = null/);
  assert.match(sql, /if n >= 5 then/); assert.match(sql, /if n >= 1 then/);
  assert.match(bot, /Worker Pro GH₵200/); assert.doesNotMatch(bot, /start at GH₵2\b|from GH₵10\b/);
  assert.match(home, /There is no free trial/);
});

test("sign-up password: the page, the server and Supabase Auth ask for the same thing, and the password is saved before the profile", () => {
  const auth = read("js/auth.js"), html = read("auth.html"), srv = read("api/_lib/phoneauth/password.js");
  for (const r of ["len", "low", "up", "num", "sym"]) { assert.match(html, new RegExp(`data-r="${r}"`), r); assert.match(auth, new RegExp(`${r}: \\(p\\) =>`), r); }
  const strong = new Function(`return ${srv.match(/const strong = (\(p\) => [\s\S]+?);\nconst RULE/)[1]}`)();
  global.Buffer = Buffer;
  assert.equal(strong("Password1"), false, "Auth refuses a password with no symbol"); assert.equal(strong("Password1!"), true);
  assert.match(srv, /u\.status === 422 \? res\.status\(400\)\.json\(\{ error: RULE \}\)/, "a refused password says why");
  const fin = auth.slice(auth.indexOf("async function finishProfile"));
  assert.ok(fin.indexOf("await savePassword(password)") < fin.indexOf(".insert({ id: user.id"), "password first, then the profile");
});
