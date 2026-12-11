#!/usr/bin/env node
// Builds dist/ for Cloudflare: only the public files of the site, plus a _headers file made from vercel.json.
// Server code (api/), database files (supabase/), tests, scripts, docs and notes are never copied.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "dist");

const DENY_DIRS = ["api/", "supabase/", "tests/", "scripts/", "sites/", "docs/", "cloudflare/", "dist/", "node_modules/", ".github/", ".vercel/", ".wrangler/"];
const DENY_FILES = /(^|\/)(\.[^/]*|package(-lock)?\.json|vercel\.json|wrangler\.(toml|json|jsonc)|[^/]*\.md|[^/]*\.py|[^/]*\.sql|[^/]*\.log)$/i;
const MAX_FILE = 25 * 1024 * 1024; // Cloudflare's per-file limit for static assets

function isPublic(file) {
  if (DENY_DIRS.some((d) => file.startsWith(d))) return false;
  if (file.split("/").some((part) => part === "__pycache__")) return false;
  return !DENY_FILES.test(file);
}

function listFiles() {
  // Tracked files only, so local leftovers (renders, .env files, node_modules) never ship.
  return execFileSync("git", ["ls-files", "-z"], { cwd: ROOT }).toString("utf8").split("\0").filter(Boolean);
}

// vercel.json header sources are small regexes: "/(.*)", "/assets/(.*)", "/(a|b).txt". Cloudflare's _headers
// takes paths with "*" splats, one rule per path, so alternations are expanded and "(.*)" becomes "*".
function expandSource(src) {
  const alt = /\(([^()*]+\|[^()*]+)\)/.exec(src);
  if (alt) return alt[1].split("|").flatMap((opt) => expandSource(src.slice(0, alt.index) + opt + src.slice(alt.index + alt[0].length)));
  return [src.replace(/\(\.\*\)/g, "*")];
}

// Cloudflare applies every matching rule and joins repeated headers, where Vercel let the narrower rule win
// (/assets/fonts/* is cached for a year, the rest of /assets/* for a day). So rules are written broad to narrow,
// and a narrower rule first detaches ("! Name") a header a broader rule already set.
function headersFile(vercel) {
  const entries = [];
  for (const rule of vercel.headers || []) {
    if (rule.source.startsWith("/api/")) continue; // the Worker sets /api headers itself
    for (const p of expandSource(rule.source)) entries.push({ path: p, headers: rule.headers });
  }
  const weight = (p) => p.replace(/\*/g, "").length;
  entries.sort((a, b) => weight(a.path) - weight(b.path));
  const covers = (broad, narrow) => broad !== narrow && broad.endsWith("*") && narrow.startsWith(broad.slice(0, -1));
  const lines = [];
  entries.forEach((e, i) => {
    lines.push(e.path);
    for (const h of e.headers) {
      const key = h.key.toLowerCase();
      if (entries.slice(0, i).some((b) => covers(b.path, e.path) && b.headers.some((x) => x.key.toLowerCase() === key))) lines.push(`  ! ${h.key}`);
      lines.push(`  ${h.key}: ${h.value}`);
    }
  });
  return lines.join("\n") + "\n";
}

function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = listFiles().filter(isPublic);
  for (const f of files) {
    const src = path.join(ROOT, f);
    if (!fs.existsSync(src)) continue; // deleted in the working tree but not yet committed
    const size = fs.statSync(src).size;
    if (size > MAX_FILE) throw new Error(`${f} is ${(size / 1048576).toFixed(1)} MiB; Cloudflare serves files up to 25 MiB`);
    fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true });
    fs.copyFileSync(src, path.join(OUT, f));
  }
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  fs.writeFileSync(path.join(OUT, "_headers"), headersFile(vercel));
  return files.length;
}

if (require.main === module) {
  const n = build();
  console.log(`dist/ ready: ${n} files`);
}

module.exports = { isPublic, expandSource, headersFile, build };
