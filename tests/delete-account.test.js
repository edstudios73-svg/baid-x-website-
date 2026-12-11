const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const read = (p) => fs.readFileSync(require.resolve("../" + p), "utf8");

test("delete account: every member can delete their own account from Profile", () => {
  const app = read("js/app.js"), fx = read("js/features.js");
  assert.ok(app.includes('row("Delete account", "Permanently remove your account and everything in it.", null, "delete-account")'));
  assert.match(fx, /"delete-account": \(c\) => openSheet\("Delete account"/);
  assert.match(fx, /Type DELETE to confirm/);
  assert.match(fx, /await rpc\(c, "delete_my_account", \{\}\)/);
  assert.match(fx, /window\.BX\.accounts\.forget\(user\.id\)/);
});

test("delete account: the database function guards money, staff and only touches the caller", () => {
  const sql = read("supabase/phase30_delete_account.sql");
  assert.match(sql, /uid uuid := auth\.uid\(\)/);
  assert.match(sql, /security definer/);
  assert.match(sql, /Staff accounts are removed by a Super Admin/);
  for (const t of ["wallet_accounts", "escrow_holds", "orders", "withdrawal_requests"]) assert.ok(sql.includes(`from ${t} where`), t);
  assert.match(sql, /delete from auth\.users where id = uid;/);
  assert.match(sql, /revoke all on function public\.delete_my_account\(\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.delete_my_account\(\) to authenticated;/);
});

test("delete account: the privacy policy explains how", () => {
  const p = read("privacy.html");
  assert.match(p, /id="delete">Deleting your account/);
  assert.match(p, /Profile → Delete account/);
  assert.doesNotMatch(p, /Vercel and Supabase/);
});
