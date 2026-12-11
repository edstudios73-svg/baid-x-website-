// Runs the Vercel-style Node handlers in api/ (module.exports = (req, res) => ...) inside a Cloudflare Worker.
// Builds a Node-like req (a readable stream with method, url, headers, query, body) and a res with the
// helpers the handlers use (status, setHeader, json, send, end), then turns the result into a web Response.
const { Readable } = require("node:stream");
const { Buffer } = require("node:buffer");

const MAX_BODY = 4.5 * 1024 * 1024; // same request-body cap the handlers had on Vercel

// Headers every /api reply carries (static files get theirs from dist/_headers).
const API_HEADERS = {
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
};

function parseBody(buf, type) {
  if (!buf.length) return undefined;
  const t = String(type || "").split(";")[0].trim().toLowerCase();
  if (t === "application/json" || t.endsWith("+json")) return JSON.parse(buf.toString("utf8"));
  if (t === "application/x-www-form-urlencoded") return Object.fromEntries(new URLSearchParams(buf.toString("utf8")));
  if (t.startsWith("text/")) return buf.toString("utf8");
  return buf;
}

class NodeResponse {
  constructor() {
    this.statusCode = 200;
    this.statusMessage = "";
    this.finished = false;
    this.headersSent = false;
    this._headers = new Map();
    this._chunks = [];
    this.done = new Promise((resolve) => { this._resolve = resolve; });
  }
  setHeader(k, v) { this._headers.set(String(k).toLowerCase(), v); return this; }
  getHeader(k) { return this._headers.get(String(k).toLowerCase()); }
  hasHeader(k) { return this._headers.has(String(k).toLowerCase()); }
  removeHeader(k) { this._headers.delete(String(k).toLowerCase()); }
  getHeaders() { return Object.fromEntries(this._headers); }
  writeHead(code, msg, hdrs) {
    this.statusCode = code;
    const h = typeof msg === "object" && msg ? msg : hdrs;
    if (h) for (const [k, v] of Object.entries(h)) this.setHeader(k, v);
    return this;
  }
  status(code) { this.statusCode = code; return this; }
  write(chunk, enc) {
    if (this.finished) return false;
    if (chunk != null) this._chunks.push(Buffer.isBuffer(chunk) ? chunk : chunk instanceof Uint8Array ? Buffer.from(chunk) : Buffer.from(String(chunk), typeof enc === "string" ? enc : "utf8"));
    this.headersSent = true;
    return true;
  }
  end(chunk, enc) {
    if (this.finished) return this;
    if (typeof chunk === "function") chunk = null;
    if (chunk != null) this.write(chunk, enc);
    this.finished = true;
    this.headersSent = true;
    this._resolve();
    return this;
  }
  json(obj) {
    if (!this.hasHeader("content-type")) this.setHeader("content-type", "application/json; charset=utf-8");
    return this.end(JSON.stringify(obj));
  }
  send(body) {
    if (body != null && typeof body === "object" && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) return this.json(body);
    if (typeof body === "string" && !this.hasHeader("content-type")) this.setHeader("content-type", "text/html; charset=utf-8");
    return this.end(body);
  }
  redirect(a, b) {
    const [code, loc] = typeof a === "number" ? [a, b] : [307, a];
    this.statusCode = code;
    this.setHeader("location", loc);
    return this.end();
  }
  toResponse() {
    const headers = new Headers();
    for (const [k, v] of Object.entries(API_HEADERS)) headers.set(k, v);
    for (const [k, v] of this._headers) {
      if (Array.isArray(v)) { headers.delete(k); for (const x of v) headers.append(k, String(x)); } else headers.set(k, String(v));
    }
    const noBody = this.statusCode === 204 || this.statusCode === 304 || this.statusCode < 200;
    const body = noBody ? null : Buffer.concat(this._chunks);
    return new Response(noBody ? null : body, { status: this.statusCode, headers });
  }
}

// rawBody: the route reads the body stream itself (webhooks that check a signature over the exact bytes).
async function runNode(handler, request, { query = {}, rawBody = false, waitMs = 60000 } = {}) {
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  // The handlers rate-limit on the first x-forwarded-for entry. On Vercel the platform set it; here the
  // client can send its own, so it is replaced with the address Cloudflare saw.
  const ip = headers["cf-connecting-ip"] || "";
  if (ip) headers["x-forwarded-for"] = ip; else delete headers["x-forwarded-for"];

  const method = request.method.toUpperCase();
  let buf = Buffer.alloc(0);
  if (method !== "GET" && method !== "HEAD") {
    const declared = Number(headers["content-length"] || 0);
    if (declared > MAX_BODY) return errorResponse(413, "Request body too large");
    buf = Buffer.from(await request.arrayBuffer());
    if (buf.length > MAX_BODY) return errorResponse(413, "Request body too large");
  }

  const req = new Readable({ read() {} });
  if (buf.length) req.push(buf);
  req.push(null);
  req.method = method;
  req.url = url.pathname + url.search;
  req.headers = headers;
  req.query = { ...Object.fromEntries(url.searchParams), ...query };
  req.socket = req.connection = { remoteAddress: ip || undefined, encrypted: url.protocol === "https:" };
  if (!rawBody) {
    try { req.body = parseBody(buf, headers["content-type"]); } catch { return errorResponse(400, "Invalid JSON"); }
  }

  const res = new NodeResponse();
  let failed = null;
  try { await handler(req, res); } catch (e) { failed = e; }
  if (failed && !res.finished) {
    console.error("api handler error", url.pathname, failed && failed.message);
    return errorResponse(500, "Server error");
  }
  if (!res.finished) {
    let timer;
    const timedOut = await Promise.race([res.done.then(() => false), new Promise((r) => { timer = setTimeout(() => r(true), waitMs); })]);
    clearTimeout(timer);
    if (timedOut) return errorResponse(504, "Timed out");
  }
  return res.toResponse();
}

function errorResponse(status, message) {
  return new Response(JSON.stringify({ error: message }), { status, headers: { ...API_HEADERS, "content-type": "application/json; charset=utf-8" } });
}

module.exports = { runNode, parseBody, NodeResponse, API_HEADERS, MAX_BODY, errorResponse };
