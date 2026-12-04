/**
 * Hearth — Google Sheets backend with family accounts.
 *
 * Setup (once, by the family admin):
 *  1. Create a Google Sheet (e.g. "Hearth finance") in your Drive.
 *  2. Extensions → Apps Script. Replace the code with this file. Save.
 *  3. Run the `setup` function once (Run ▶) and approve the permissions prompt.
 *     It creates the tabs and prints your FAMILY KEY in the execution log.
 *  4. Deploy → New deployment → type "Web app".
 *       Execute as: Me          Who has access: Anyone
 *     Copy the Web app URL (ends in /exec).
 *  5. In Hearth (signed in as the admin) → Settings → Google Sheet, paste the URL
 *     and the family key, then Connect. Your family and data are copied into the sheet.
 *  6. Copy the invite link and send it to your family. Each person signs in with their own PIN.
 *
 * Security model
 *  - The family key lets a device reach this script. It is not enough on its own:
 *    every read and write also needs a session, which only a correct PIN gives.
 *  - PINs are stored as salted SHA-256 hashes and are never sent back to any device.
 *  - 5 wrong PINs lock that account for 15 minutes.
 *  - Roles are enforced here, not only in the app:
 *      admin  – everything, including people, roles and PIN resets
 *      member – money data; family settings when canManage is on (the default)
 *      viewer – read-only
 *
 * Updating this script later: Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy.
 * The URL stays the same.
 */

var TABLES = {
  Accounts: ['id', 'name', 'role', 'canManage', 'share', 'slot', 'pinHash', 'salt', 'createdAt'],
  Transactions: ['id', 'date', 'description', 'amount', 'kind', 'categoryId', 'paidBy', 'owner', 'goalId', 'notes', 'source', 'batch', 'createdAt', 'account', 'link'],
  Budgets: ['id', 'categoryId', 'owner', 'amount', 'month'],
  Goals: ['id', 'name', 'owner', 'target', 'startAmount', 'deadline', 'emoji'],
  Rules: ['id', 'match', 'categoryId', 'owner', 'kind'],
};
var MONEY_TABLES = { Transactions: true, Budgets: true, Goals: true, Rules: true };
var NUMERIC = { amount: true, target: true, startAmount: true, share: true, slot: true };
var SECRET = { pinHash: true, salt: true };
var SESSION_DAYS = 30;
var MAX_FAILS = 5;
var LOCK_MINUTES = 15;
/** Deleting more than this many rows at once needs a fresh PIN confirmation. */
var BULK_DELETE = 20;
/** Claude categorising: the model and settings are fixed here, so the stored key can't be used for anything else. */
var AI_MODEL = 'claude-haiku-5-5';
var AI_DAILY_LIMIT = 200; // requests per day for the whole family

/* ------------------------------------------------------------------ setup */

function setup() {
  var ss = SpreadsheetApp.getActive();
  Object.keys(TABLES).forEach(function (name) { sheet_(ss, name); });
  var s = ss.getSheetByName('Settings') || ss.insertSheet('Settings');
  if (s.getLastRow() === 0) s.appendRow(['key', 'value']);
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('FAMILY_KEY') || props.getProperty('ACCESS_KEY');
  if (!key) key = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
  props.setProperty('FAMILY_KEY', key);
  Logger.log('Your family key: ' + key);
  return key;
}

/** Emergency only: clears every session and lockout (everyone signs in again). */
function signEveryoneOut() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  Object.keys(all).forEach(function (k) { if (k.indexOf('sess:') === 0 || k.indexOf('fail:') === 0) props.deleteProperty(k); });
}

/** Emergency only: set a new PIN for an account by name, from the script editor. */
function resetPinByName(name, pin) {
  var ss = SpreadsheetApp.getActive();
  var rows = readTable_(ss, 'Accounts', true);
  var acc = rows.filter(function (r) { return r.name === name; })[0];
  if (!acc) throw new Error('No account called ' + name);
  var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
  acc.salt = salt;
  acc.pinHash = hash_(String(pin), salt);
  upsert_(ss, 'Accounts', [acc]);
  PropertiesService.getScriptProperties().deleteProperty('fail:' + acc.id);
}

/* ------------------------------------------------------------------ helpers */

function sheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(TABLES[name]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, TABLES[name].length).setFontWeight('bold');
  } else if (TABLES[name] && sh.getLastColumn() < TABLES[name].length) {
    // Sheet made by an older version: add the new columns to the header (data stays in place).
    sh.getRange(1, 1, 1, TABLES[name].length).setValues([TABLES[name]]).setFontWeight('bold');
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(msg) { throw { userMessage: msg }; }

function hash_(pin, salt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

function readTable_(ss, name, withSecrets) {
  var sh = sheet_(ss, name);
  var values = sh.getDataRange().getValues();
  var head = values.shift();
  return values.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var o = {};
    head.forEach(function (h, i) {
      var v = r[i];
      if (!withSecrets && SECRET[h]) return;
      if (Object.prototype.toString.call(v) === '[object Date]') v = Utilities.formatDate(v, Session.getScriptTimeZone(), h === 'month' ? 'yyyy-MM' : 'yyyy-MM-dd');
      if (v === '') return;
      if (h === 'month') v = String(v).slice(0, 7); // always YYYY-MM
      if (h === 'canManage') o[h] = v === true || v === 'true' || v === 'TRUE';
      else o[h] = NUMERIC[h] ? Number(v) : String(v);
    });
    return o;
  });
}

function readSettings_(ss) {
  var sh = ss.getSheetByName('Settings');
  if (!sh || sh.getLastRow() < 2) return null;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
  var out = {};
  rows.forEach(function (r) { try { out[r[0]] = JSON.parse(r[1]); } catch (e) { out[r[0]] = r[1]; } });
  return out;
}

function writeSettings_(ss, value) {
  var sh = ss.getSheetByName('Settings') || ss.insertSheet('Settings');
  var current = readSettings_(ss) || {};
  Object.keys(value).forEach(function (k) { if (k !== 'members' && k !== 'onboarded') current[k] = value[k]; });
  sh.clear();
  sh.appendRow(['key', 'value']);
  Object.keys(current).forEach(function (k) { sh.appendRow([k, JSON.stringify(current[k])]); });
}

function upsert_(ss, name, rows) {
  if (!TABLES[name] || !rows || !rows.length) return;
  var sh = sheet_(ss, name);
  var head = TABLES[name];
  var ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var index = {};
  ids.forEach(function (id, i) { index[id] = i + 2; });
  var append = [];
  rows.forEach(function (o) {
    var line = head.map(function (h) { return o[h] === undefined || o[h] === null ? '' : o[h]; });
    if (index[o.id]) sh.getRange(index[o.id], 1, 1, head.length).setValues([line]);
    else append.push(line);
  });
  if (append.length) {
    var start = sh.getLastRow() + 1;
    // keep dates and months as plain text so Sheets doesn't turn them into date values
    ['date', 'month'].forEach(function (col) {
      var d = head.indexOf(col);
      if (d >= 0) sh.getRange(start, d + 1, append.length, 1).setNumberFormat('@');
    });
    sh.getRange(start, 1, append.length, head.length).setValues(append);
  }
}

function remove_(ss, name, ids) {
  if (!TABLES[name] || !ids || !ids.length) return;
  var sh = sheet_(ss, name);
  if (sh.getLastRow() < 2) return;
  var want = {};
  ids.forEach(function (id) { want[id] = true; });
  var width = TABLES[name].length;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
  var keep = rows.filter(function (r) { return !want[String(r[0])]; });
  if (keep.length === rows.length) return;
  // Rewrite the table in one go: far faster than deleting rows one by one.
  sh.getRange(2, 1, rows.length, width).clearContent();
  if (keep.length) sh.getRange(2, 1, keep.length, width).setValues(keep);
}

/* ------------------------------------------------------------------ sessions */

function newSession_(accountId) {
  var props = PropertiesService.getScriptProperties();
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  props.setProperty('sess:' + token, JSON.stringify({ a: accountId, exp: Date.now() + SESSION_DAYS * 864e5 }));
  // tidy expired sessions
  var all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess:') !== 0) return;
    try { if (JSON.parse(all[k]).exp < Date.now()) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); }
  });
  return token;
}

function me_(ss, token) {
  if (!token) fail_('Please sign in again.');
  var raw = PropertiesService.getScriptProperties().getProperty('sess:' + token);
  if (!raw) fail_('Your session has ended. Please sign in again.');
  var s = JSON.parse(raw);
  if (s.exp < Date.now()) fail_('Your session has ended. Please sign in again.');
  var acc = readTable_(ss, 'Accounts', false).filter(function (a) { return a.id === s.a; })[0];
  if (!acc) fail_('This account no longer exists.');
  return acc;
}

function checkPin_(ss, accountId, pin) {
  var full = readTable_(ss, 'Accounts', true).filter(function (a) { return a.id === accountId; })[0];
  if (!full) fail_('That person is not in this family.');
  var props = PropertiesService.getScriptProperties();
  var f = JSON.parse(props.getProperty('fail:' + full.id) || '{"n":0,"until":0}');
  if (f.until > Date.now()) fail_('Too many wrong PINs. Try again in ' + Math.ceil((f.until - Date.now()) / 60000) + ' min.');
  if (!full.pinHash || hash_(String(pin), full.salt) !== full.pinHash) {
    f.n += 1;
    if (f.n >= MAX_FAILS) { f = { n: 0, until: Date.now() + LOCK_MINUTES * 60000 }; }
    props.setProperty('fail:' + full.id, JSON.stringify(f));
    fail_(f.until > Date.now() ? 'Too many wrong PINs. Locked for ' + LOCK_MINUTES + ' minutes.' : 'Wrong PIN. ' + (MAX_FAILS - f.n) + ' tries left.');
  }
  props.deleteProperty('fail:' + full.id);
}

function useConfirm_(me, token) {
  var props = PropertiesService.getScriptProperties();
  var raw = token && props.getProperty('conf:' + token);
  if (!raw) fail_('Deleting this many needs your PIN. Try again and enter your PIN.');
  props.deleteProperty('conf:' + token);
  var c = JSON.parse(raw);
  if (c.a !== me.id || c.exp < Date.now()) fail_('Your PIN confirmation has expired. Try again.');
}

var canManage_ = function (me) { return me.role === 'admin' || (me.role === 'member' && me.canManage !== false); };

/* ------------------------------------------------------------------ entry points */

function doGet() {
  return json_({ ok: true, app: 'hearth', note: 'POST only' });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty('FAMILY_KEY') || PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');
    if (!key || body.key !== key) fail_('Family key not recognised. Check the link or key.');
    var ss = SpreadsheetApp.getActive();
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      return json_(route_(ss, body));
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json_({ ok: false, error: err && err.userMessage ? err.userMessage : 'The sheet could not do that: ' + err });
  }
}

function route_(ss, b) {
  var accounts = readTable_(ss, 'Accounts', false);
  var settings = readSettings_(ss) || {};

  if (b.action === 'accounts') {
    return {
      ok: true,
      familyName: settings.householdName || '',
      accounts: accounts.map(function (a) { return { id: a.id, name: a.name, role: a.role, slot: a.slot }; }),
    };
  }

  if (b.action === 'bootstrap') {
    if (accounts.length) fail_('This sheet already has a family. Sign in to it instead.');
    var d = b.data || {};
    var admins = (d.accounts || []).filter(function (a) { return a.role === 'admin' && a.pinHash; });
    if (!admins.length) fail_('A family needs at least one admin with a PIN.');
    upsert_(ss, 'Accounts', d.accounts);
    if (d.settings) writeSettings_(ss, d.settings);
    ['Transactions', 'Budgets', 'Goals', 'Rules'].forEach(function (t) { upsert_(ss, t, d[t] || []); });
    var who = d.accounts.filter(function (a) { return a.id === b.accountId; })[0] || admins[0];
    return { ok: true, token: newSession_(who.id) };
  }

  if (b.action === 'login') {
    checkPin_(ss, b.accountId, b.pin);
    return { ok: true, token: newSession_(b.accountId) };
  }

  var me = me_(ss, b.session);

  if (b.action === 'confirm') {
    // Re-enter your PIN before something drastic (bulk delete). Gives a 10-minute, single-use confirmation.
    checkPin_(ss, me.id, b.pin);
    var c = Utilities.getUuid().replace(/-/g, '');
    PropertiesService.getScriptProperties().setProperty('conf:' + c, JSON.stringify({ a: me.id, exp: Date.now() + 10 * 60000 }));
    return { ok: true, confirm: c };
  }

  if (b.action === 'aiStatus') {
    var p0 = PropertiesService.getScriptProperties();
    return { ok: true, hasKey: !!p0.getProperty('ANTHROPIC_API_KEY'), usedToday: Number(p0.getProperty(aiDay_()) || 0), limit: AI_DAILY_LIMIT };
  }

  if (b.action === 'setAiKey') {
    if (me.role !== 'admin') fail_('Only an admin can set the Claude API key.');
    var p1 = PropertiesService.getScriptProperties();
    if (b.apiKey) p1.setProperty('ANTHROPIC_API_KEY', String(b.apiKey).trim());
    else p1.deleteProperty('ANTHROPIC_API_KEY');
    return { ok: true };
  }

  if (b.action === 'ai') {
    if (me.role === 'viewer') fail_('Viewers can’t import statements.');
    return { ok: true, text: claude_(b.system, b.user, b.schema) };
  }

  if (b.action === 'logout') {
    PropertiesService.getScriptProperties().deleteProperty('sess:' + b.session);
    return { ok: true };
  }

  if (b.action === 'pull') {
    return {
      ok: true,
      me: me.id,
      data: {
        accounts: accounts,
        transactions: readTable_(ss, 'Transactions'),
        budgets: readTable_(ss, 'Budgets'),
        goals: readTable_(ss, 'Goals'),
        rules: readTable_(ss, 'Rules'),
        settings: settings,
      },
    };
  }

  if (b.action === 'push') {
    (b.ops || []).forEach(function (op) { apply_(ss, me, op); });
    return { ok: true };
  }

  fail_('Unknown request.');
}

function apply_(ss, me, op) {
  if (op.op === 'settings') {
    if (!canManage_(me)) fail_('Only people allowed to manage the family can change family settings.');
    writeSettings_(ss, op.value || {});
    return;
  }
  if (MONEY_TABLES[op.table]) {
    if (me.role === 'viewer') fail_('Viewers can look but not change anything.');
    if (op.op === 'upsert') upsert_(ss, op.table, op.rows);
    else if (op.op === 'delete') {
      if ((op.ids || []).length > BULK_DELETE) useConfirm_(me, op.confirm);
      remove_(ss, op.table, op.ids);
    }
    return;
  }
  if (op.table === 'Accounts') return accounts_(ss, me, op);
  fail_('Unknown change.');
}

/** People and roles: the hierarchy lives here. */
function accounts_(ss, me, op) {
  var all = readTable_(ss, 'Accounts', true);
  var byId = {};
  all.forEach(function (a) { byId[a.id] = a; });
  var adminsLeft = function (list) { return list.filter(function (a) { return a.role === 'admin'; }).length; };

  if (op.op === 'delete') {
    if (me.role !== 'admin') fail_('Only an admin can remove people.');
    var after = all.filter(function (a) { return op.ids.indexOf(a.id) < 0; });
    if (!adminsLeft(after)) fail_('The family must keep at least one admin.');
    remove_(ss, 'Accounts', op.ids);
    return;
  }

  var out = [];
  (op.rows || []).forEach(function (row) {
    var cur = byId[row.id];
    var next;
    if (me.role === 'admin') {
      if (!cur && !row.pinHash) fail_('A new person needs a PIN.');
      next = Object.assign({}, cur || {}, row);
      if (!row.pinHash && cur) { next.pinHash = cur.pinHash; next.salt = cur.salt; }
    } else {
      if (!cur) fail_('Only an admin can add people.');
      next = Object.assign({}, cur);
      if (row.id === me.id) {
        if (row.name) next.name = row.name;
        if (row.pinHash && row.salt) { next.pinHash = row.pinHash; next.salt = row.salt; }
      }
      if (canManage_(me) && row.share !== undefined) next.share = row.share;
      if (row.role && row.role !== cur.role) fail_('Only an admin can change roles.');
      if (row.canManage !== undefined && row.canManage !== cur.canManage) fail_('Only an admin can change who manages the family.');
    }
    byId[row.id] = next;
    out.push(next);
  });
  if (!adminsLeft(Object.keys(byId).map(function (k) { return byId[k]; }))) fail_('The family must keep at least one admin.');
  upsert_(ss, 'Accounts', out);
}

/* ------------------------------------------------------------------ Claude categorising */

function aiDay_() { return 'aiuse:' + Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'); }

/** One Messages API call with structured output. Returns the JSON text; the app checks every label. */
function claude_(system, user, schema) {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('ANTHROPIC_API_KEY');
  if (!key) fail_('No Claude API key is set for this family. An admin can add one in Settings.');
  if (typeof system !== 'string' || typeof user !== 'string' || !schema) fail_('Bad categorising request.');
  if (system.length + user.length > 200000) fail_('Too many lines in one go.');
  var day = aiDay_();
  var used = Number(props.getProperty(day) || 0);
  if (used >= AI_DAILY_LIMIT) fail_('The family has used today’s ' + AI_DAILY_LIMIT + ' Claude requests. Try again tomorrow.');
  props.setProperty(day, String(used + 1));

  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21' },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      model: AI_MODEL,
      max_tokens: 16000,
      system: system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: schema } },
    }),
  });
  var code = res.getResponseCode();
  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) {}
  if (code === 401) fail_('Claude didn’t accept the API key. An admin can update it in Settings.');
  if (code === 429 || code === 529) fail_('Claude is busy or the API limit is reached. Wait a minute and try again.');
  if (code !== 200) fail_('Claude returned an error (' + code + '): ' + (body.error && body.error.message ? body.error.message : 'unknown'));
  if (body.stop_reason === 'refusal') fail_('Claude declined to categorise these lines. Categorise them by hand.');
  if (body.stop_reason === 'max_tokens') fail_('The answer was cut off. Try again with fewer lines.');
  return (body.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('');
}
