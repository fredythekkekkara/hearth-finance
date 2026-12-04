/**
 * Hearth — Google Sheets backend.
 *
 * Setup (once):
 *  1. Create a Google Sheet (e.g. "Hearth finance") in your Drive.
 *  2. Extensions → Apps Script. Replace the code with this file. Save.
 *  3. Run the `setup` function once (Run ▶). Approve the permissions prompt.
 *     It creates the tabs and prints your access key in the execution log.
 *  4. Deploy → New deployment → type "Web app".
 *       Execute as: Me
 *       Who has access: Anyone
 *     Copy the Web app URL (ends in /exec).
 *  5. In the Hearth app → Settings → Google Sheet, paste the URL and the access key.
 *
 * The sheet stays private in your Drive. The web app only answers requests that
 * carry the access key, so keep the key to yourselves.
 */

var TABLES = {
  Transactions: ['id', 'date', 'description', 'amount', 'kind', 'categoryId', 'paidBy', 'owner', 'goalId', 'notes', 'source', 'batch', 'createdAt'],
  Budgets: ['id', 'categoryId', 'owner', 'amount'],
  Goals: ['id', 'name', 'owner', 'target', 'startAmount', 'deadline', 'emoji'],
  Rules: ['id', 'match', 'categoryId', 'owner', 'kind'],
};
var NUMERIC = { amount: true, target: true, startAmount: true };

function setup() {
  var ss = SpreadsheetApp.getActive();
  Object.keys(TABLES).forEach(function (name) { sheet_(ss, name); });
  var s = ss.getSheetByName('Settings') || ss.insertSheet('Settings');
  if (s.getLastRow() === 0) s.appendRow(['key', 'value']);
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('ACCESS_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    props.setProperty('ACCESS_KEY', key);
  }
  Logger.log('Your access key: ' + key);
  return key;
}

function sheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(TABLES[name]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, TABLES[name].length).setFontWeight('bold');
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function authorised_(token) {
  var key = PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');
  return key && token === key;
}

function readTable_(ss, name) {
  var sh = sheet_(ss, name);
  var values = sh.getDataRange().getValues();
  var head = values.shift();
  return values.filter(function (r) { return r[0] !== ''; }).map(function (r) {
    var o = {};
    head.forEach(function (h, i) {
      var v = r[i];
      if (v instanceof Date) v = Utilities.formatDate(v, 'UTC', 'yyyy-MM-dd');
      if (v === '') return;
      o[h] = NUMERIC[h] ? Number(v) : String(v);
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

function doGet(e) {
  if (!authorised_(e.parameter.token)) return json_({ ok: false, error: 'Access key not recognised' });
  var ss = SpreadsheetApp.getActive();
  return json_({
    ok: true,
    data: {
      transactions: readTable_(ss, 'Transactions'),
      budgets: readTable_(ss, 'Budgets'),
      goals: readTable_(ss, 'Goals'),
      rules: readTable_(ss, 'Rules'),
      settings: readSettings_(ss),
    },
  });
}

/** Body (sent as text/plain to avoid a CORS preflight):
 *  { token, ops: [ {op:'upsert', table, rows:[...]}, {op:'delete', table, ids:[...]}, {op:'settings', value:{...}} ] } */
function doPost(e) {
  var body = JSON.parse(e.postData.contents);
  if (!authorised_(body.token)) return json_({ ok: false, error: 'Access key not recognised' });
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActive();
    (body.ops || []).forEach(function (op) {
      if (op.op === 'upsert') upsert_(ss, op.table, op.rows);
      else if (op.op === 'delete') remove_(ss, op.table, op.ids);
      else if (op.op === 'settings') writeSettings_(ss, op.value);
    });
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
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
    sh.getRange(start, 1, append.length, head.length).setValues(append);
    // keep dates as plain text so they round-trip exactly
    var d = head.indexOf('date');
    if (d >= 0) sh.getRange(start, d + 1, append.length, 1).setNumberFormat('@');
  }
}

function remove_(ss, name, ids) {
  if (!TABLES[name] || !ids || !ids.length) return;
  var sh = sheet_(ss, name);
  if (sh.getLastRow() < 2) return;
  var want = {};
  ids.forEach(function (id) { want[id] = true; });
  var col = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = col.length - 1; i >= 0; i--) if (want[String(col[i][0])]) sh.deleteRow(i + 2);
}

function writeSettings_(ss, value) {
  var sh = ss.getSheetByName('Settings') || ss.insertSheet('Settings');
  sh.clear();
  sh.appendRow(['key', 'value']);
  Object.keys(value).forEach(function (k) { sh.appendRow([k, JSON.stringify(value[k])]); });
}
