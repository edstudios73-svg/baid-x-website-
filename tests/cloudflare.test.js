// Cloudflare hosting: the Worker adapter that runs api/ handlers, the route table, and the dist/ build.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { runNode, parseBody } = require("../cloudflare/node-adapter");
const { isPublic, expandSource, headersFile } = require("../scripts/cf-build");

const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const post = (body, headers = {}) => new Request("https://www.baid-x.com/api/x", { method: "POST", body, headers: { "content-type": "application/json", ...headers } });

function apiFiles(dir = "api") {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith("_")) return [];
    const rel = `${dir}/${e.name}`;
    return e.isDirectory() ? apiFiles(rel) : e.name.endsWith(".js") ? [rel] : [];
  });
}

test("routes: every serverless file in api/ has exactly one Worker route", () => {
  const table = read("cloudflare/routes.js");
  const files = apiFiles();
  for (const f of files) assert.ok(table.includes(`require("../${f}")`), `${f} is missing from cloudflare/routes.js`);
  assert.equal((table.match(/require\("\.\.\/api\//g) || []).length, files.length, "a route points at a file that no longer exists");
});

test("routes: paths match with or without a trailing slash; the phone route passes its op", () => {
  const { match, routes } = require("../cloudflare/routes");
  assert.equal(match("/api/push").route.path, "/api/push");
  assert.equal(match("/api/push/").route.path, "/api/push");
  assert.deepEqual(match("/api/auth/phone/start").query, { op: "start" });
  assert.equal(match("/api/auth/phone/start/x"), null);
  assert.equal(match("/api/nope"), null);
  const raw = routes.filter((r) => r.rawBody).map((r) => r.path).sort();
  assert.deepEqual(raw, ["/api/paystack-webhook", "/api/webhooks/zend"], "signed webhooks read the exact bytes");
});

test("adapter: JSON body is parsed, status/json/setHeader come back as a Response with the API headers", async () => {
  let seen;
  const r = await runNode((req, res) => { seen = req; res.setHeader("Cache-Control", "no-store"); return res.status(201).json({ got: req.body.a }); }, post('{"a":1}'), { query: { op: "start" } });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { got: 1 });
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.equal(seen.method, "POST");
  assert.equal(seen.query.op, "start");
  assert.equal(seen.headers["content-type"], "application/json");
});

test("adapter: bad JSON is refused before the handler runs; oversized bodies get 413", async () => {
  let ran = false;
  const r = await runNode(() => { ran = true; }, post("{bad"));
  assert.equal(r.status, 400);
  assert.equal(ran, false);
  const big = await runNode(() => { ran = true; }, post("x".repeat(5 * 1024 * 1024), { "content-type": "text/plain" }));
  assert.equal(big.status, 413);
  assert.equal(ran, false);
});

test("adapter: raw-body routes read the exact bytes from the stream, body untouched", async () => {
  const raw = '{"event":"charge.success", "spacing":  "kept"}';
  const r = await runNode(async (req, res) => {
    assert.equal(req.body, undefined);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    res.status(200).end(Buffer.concat(chunks).toString("utf8"));
  }, post(raw), { rawBody: true });
  assert.equal(await r.text(), raw);
});

test("adapter: the client cannot choose its rate-limit address; Cloudflare's address replaces x-forwarded-for", async () => {
  let h;
  await runNode((req, res) => { h = req; res.status(204).end(); }, post("{}", { "x-forwarded-for": "1.2.3.4", "cf-connecting-ip": "41.66.0.9" }));
  assert.equal(h.headers["x-forwarded-for"], "41.66.0.9");
  assert.equal(h.socket.remoteAddress, "41.66.0.9");
  await runNode((req, res) => { h = req; res.status(204).end(); }, post("{}", { "x-forwarded-for": "1.2.3.4" }));
  assert.equal(h.headers["x-forwarded-for"], undefined);
});

test("adapter: 204 has no body, a throwing handler gives a plain 500, a handler that ends later is awaited", async () => {
  const empty = await runNode((req, res) => res.status(204).end(), post("{}"));
  assert.equal(empty.status, 204);
  assert.equal(await empty.text(), "");
  const err = console.error; console.error = () => {};
  try {
    const boom = await runNode(() => { throw new Error("secret detail"); }, post("{}"));
    assert.equal(boom.status, 500);
    assert.doesNotMatch(await boom.text(), /secret detail/);
  } finally { console.error = err; }
  const late = await runNode((req, res) => { setTimeout(() => res.status(200).send("done"), 5); }, post("{}"));
  assert.equal(await late.text(), "done");
  const never = await runNode(() => {}, post("{}"), { waitMs: 10 });
  assert.equal(never.status, 504);
});

test("adapter: form and text bodies parse the way Vercel's did", () => {
  assert.deepEqual(parseBody(Buffer.from("a=1&b=x"), "application/x-www-form-urlencoded"), { a: "1", b: "x" });
  assert.equal(parseBody(Buffer.from("hi"), "text/plain; charset=utf-8"), "hi");
  assert.equal(parseBody(Buffer.alloc(0), "application/json"), undefined);
  assert.ok(Buffer.isBuffer(parseBody(Buffer.from([1, 2]), "application/octet-stream")));
});

test("build: server code, database files, notes and config never reach dist/", () => {
  for (const f of ["api/push.js", "api/_lib/paystack.js", "supabase/phase6_sasusync.sql", "tests/_mock.js", "scripts/build-seo.py", "CLAUDE.md", "LAUNCH-CHECKLIST.md", "README.md", "package.json", "vercel.json", "wrangler.toml", ".env.example", ".gitignore", "sites/sitemart/index.html", "docs/x.md", "cloudflare/worker.js", "brag-verify/gen.py"]) assert.equal(isPublic(f), false, f);
  for (const f of ["index.html", "auth.html", "admin.html", "js/app.js", "css/glass-dash.css", "app/main.dart.js", "app/assets/AssetManifest.bin", "pricing/index.html", "robots.txt", "sw.js", "manifest.webmanifest"]) assert.equal(isPublic(f), true, f);
});

test("build: vercel.json headers become Cloudflare _headers, the narrower cache rule wins", () => {
  assert.deepEqual(expandSource("/(llms|llms-full|humans).txt"), ["/llms.txt", "/llms-full.txt", "/humans.txt"]);
  assert.deepEqual(expandSource("/app/(assets|canvaskit)/(.*)"), ["/app/assets/*", "/app/canvaskit/*"]);
  const out = headersFile(JSON.parse(read("vercel.json")));
  assert.match(out, /^\/\*\n {2}X-Content-Type-Options: nosniff/m);
  assert.match(out, /\/assets\/fonts\/\*\n {2}! Cache-Control\n {2}Cache-Control: public, max-age=31536000, immutable/);
  assert.ok(out.indexOf("/assets/*\n") < out.indexOf("/assets/fonts/*\n"), "broad rule first so the narrow one can replace it");
  assert.match(out, /\/admin\.html\n {2}X-Robots-Tag: noindex, nofollow/);
  const paths = out.split("\n").filter((l) => l && !l.startsWith(" "));
  for (const p of paths) assert.doesNotMatch(p, /[()|]|^\/api\//, `${p}: no regex left, /api headers are the Worker's`);
});

test("wrangler.toml: Node compatibility, exact .html paths, the same daily sweep as vercel.json, no secrets", () => {
  const w = read("wrangler.toml");
  assert.match(w, /compatibility_flags = \["nodejs_compat"\]/);
  assert.match(w, /html_handling = "none"/);
  assert.match(w, /directory = "\.\/dist"/);
  const cron = JSON.parse(read("vercel.json")).crons.find((c) => c.path === "/api/paystack-sweep").schedule;
  assert.ok(w.includes(`crons = ["${cron}", "0 15 * * *"]`));
  assert.doesNotMatch(w, /sk_(live|test)_|eyJhbGci|SERVICE_ROLE_KEY\s*=/);
  const worker = read("cloudflare/worker.js");
  assert.match(worker, /Bearer \$\{env\.CRON_SECRET/);
  assert.match(read(".gitignore"), /^\.dev\.vars$/m, "local secrets file is never committed");
});

test("database calls to the API move to www.baid-x.com without hand-editing functions", () => {
  const sql = read("supabase/phase28_api_host.sql");
  assert.match(sql, /pg_get_functiondef/);
  assert.match(sql, /https:\/\/baid-x-website\.vercel\.app\/api\//);
  assert.match(sql, /https:\/\/www\.baid-x\.com\/api\//);
  assert.doesNotMatch(sql, /\bdrop\s+(table|function)/i);
});

test("keep-awake: twice a day the Worker reads Supabase's REST API and auth health with the service key", async () => {
  const { keepAwake } = await import("../cloudflare/worker.js");
  const seen = [];
  const ok = await keepAwake({ SUPABASE_SERVICE_ROLE_KEY: "k" }, async (u, o) => { seen.push([u, o.headers.apikey]); return { ok: true, status: 200 }; });
  assert.equal(ok, true);
  assert.deepEqual(seen.map((x) => x[0]), ["https://igfmmprlrybxsdzehwid.supabase.co/rest/v1/platform_settings?select=key&limit=1", "https://igfmmprlrybxsdzehwid.supabase.co/auth/v1/health"]);
  assert.ok(seen.every((x) => x[1] === "k"));
  assert.equal(await keepAwake({}, async () => { throw new Error("no call expected"); }), false);
  assert.equal(await keepAwake({ SUPABASE_SERVICE_ROLE_KEY: "k" }, async () => { throw new Error("down"); }), false);
});
