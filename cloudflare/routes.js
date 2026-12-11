// Every serverless route in api/. tests/cloudflare.test.js fails if a file in api/ is missing here,
// so a new route cannot be forgotten. rawBody routes verify a signature over the exact request bytes.
const r = (path, mod, opts = {}) => ({ path, handler: mod, rawBody: !!(mod.config && mod.config.api && mod.config.api.bodyParser === false), ...opts });

const routes = [
  r("/api/admin-users", require("../api/admin-users.js")),
  r("/api/paystack-admin", require("../api/paystack-admin.js")),
  r("/api/paystack-initialize", require("../api/paystack-initialize.js")),
  r("/api/paystack-sweep", require("../api/paystack-sweep.js")),
  r("/api/paystack-webhook", require("../api/paystack-webhook.js")),
  r("/api/push", require("../api/push.js")),
  r("/api/messaging-admin", require("../api/messaging-admin.js")),
  r("/api/sms-notify", require("../api/sms-notify.js")),
  r("/api/sms-scheduler", require("../api/sms-scheduler.js")),
  r("/api/wallet-withdraw", require("../api/wallet-withdraw.js")),
  r("/api/webhooks/zend", require("../api/webhooks/zend.js")),
  r("/api/auth/phone/[op]", require("../api/auth/phone/[op].js"), { pattern: /^\/api\/auth\/phone\/([^/]+)$/, params: ["op"] }),
  r("/api/auth/email/[op]", require("../api/auth/email/[op].js"), { pattern: /^\/api\/auth\/email\/([^/]+)$/, params: ["op"] }),
];

// Returns { route, query } for a path (a trailing slash is ignored), or null.
function match(pathname) {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const route of routes) {
    if (route.pattern) {
      const m = route.pattern.exec(p);
      if (m) return { route, query: Object.fromEntries(route.params.map((name, i) => [name, decodeURIComponent(m[i + 1])])) };
    } else if (route.path === p) return { route, query: {} };
  }
  return null;
}

module.exports = { routes, match };
