// Cloudflare Worker for www.baid-x.com: static files come from dist/ (built by scripts/cf-build.js and served
// by Cloudflare before this code runs); this handles /api/*, the old /contact redirect and the daily
// Paystack sweep (cron in wrangler.toml).
import adapter from "./node-adapter.js";
import table from "./routes.js";

const { runNode, errorResponse } = adapter;
const { match } = table;

// Handlers read their settings from process.env, as on Vercel. Secrets and variables set on the Worker
// arrive in env; copy the string ones across on every request so a changed secret is picked up.
function loadEnv(env) {
  for (const [k, v] of Object.entries(env || {})) if (typeof v === "string") process.env[k] = v;
}

// Cloudflare serves every file in dist/ at its exact path (html_handling "none", so /about.html stays
// /about.html as on Vercel and the canonical links stay right) without running this Worker. Only paths with
// no matching file reach here: folders get their index.html, and anything else gets 404.html.
async function staticFallback(request, env, url) {
  const get = (path) => env.ASSETS.fetch(new Request(new URL(path, url), { method: request.method === "HEAD" ? "HEAD" : "GET", headers: request.headers }));
  const p = url.pathname;
  if (request.method === "GET" || request.method === "HEAD") {
    if (p.endsWith("/")) {
      const r = await get(p + "index.html");
      if (r.ok) return r;
    } else if (!/\.[a-z0-9]+$/i.test(p)) {
      const dir = await get(p + "/index.html");
      if (dir.ok) return Response.redirect(new URL(p + "/" + url.search, url).toString(), 308);
      const page = await get(p + ".html");
      if (page.ok) return page;
    }
  }
  const nf = await get("/404.html");
  return new Response(request.method === "HEAD" ? null : nf.body, { status: 404, headers: nf.headers });
}

const REDIRECTS = { "/contact": "/contact.html", "/contact/": "/contact.html" };

export default {
  async fetch(request, env) {
    loadEnv(env);
    const url = new URL(request.url);
    if (url.hostname === "baid-x.com") {
      url.hostname = "www.baid-x.com";
      return Response.redirect(url.toString(), 308);
    }
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const found = match(url.pathname);
      if (!found) return errorResponse(404, "Not found");
      return runNode(found.route.handler, request, { query: found.query, rawBody: found.route.rawBody });
    }
    if (REDIRECTS[url.pathname]) return Response.redirect(new URL(REDIRECTS[url.pathname] + url.search, url).toString(), 308);
    return staticFallback(request, env, url);
  },

  // Same call Vercel's cron made: GET /api/paystack-sweep with the CRON_SECRET bearer token.
  async scheduled(event, env, ctx) {
    loadEnv(env);
    const found = match("/api/paystack-sweep");
    const req = new Request("https://www.baid-x.com/api/paystack-sweep", { headers: { authorization: `Bearer ${env.CRON_SECRET || ""}` } });
    ctx.waitUntil(runNode(found.route.handler, req, {}).then((r) => { if (!r.ok) console.error("paystack sweep failed", r.status); }));
  },
};
