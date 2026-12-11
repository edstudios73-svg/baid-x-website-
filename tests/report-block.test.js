const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const read = (p) => fs.readFileSync(require.resolve("../" + p), "utf8");

test("report and block: profile sheet, chat header and Profile offer them", () => {
  const fx = read("js/features.js"), chat = read("js/chat.js"), app = read("js/app.js");
  assert.match(fx, /data-fx="report-member"/);
  assert.match(fx, /data-fx="block-member"/);
  for (const k of ["member-more", "report-member", "block-member", "block-confirm", "blocked-list", "unblock-member"]) assert.ok(fx.includes(`"${k}": `), k);
  assert.match(fx, /rpc\(c, "report_member", \{ p_target: d\.id, p_category: d\.category/);
  assert.match(chat, /data-fx="member-more"/);
  assert.match(app, /row\("Blocked people"/);
});

test("report and block: blocked people are hidden from Discover and chats", () => {
  assert.match(read("js/app.js"), /!bl\.has\(it\.id\)/);
  assert.match(read("js/chat.js"), /filter\(\(c\) => !bl\.has\(c\.peer_id\)\)/);
});

test("report and block: the database guards messages and keeps blocks private", () => {
  const sql = read("supabase/phase31_report_block.sql");
  assert.match(sql, /alter table public\.user_blocks enable row level security/);
  assert.match(sql, /revoke insert, update, delete on public\.user_blocks from anon, authenticated/);
  assert.match(sql, /create trigger messages_block_guard before insert on public\.messages/);
  assert.match(sql, /BAID X support can''t be blocked/);
  assert.match(sql, />= 20 then/);
});
