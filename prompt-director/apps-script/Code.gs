/**
 * PROMPT DIRECTOR — Google Sheets 아카이브 (Apps Script 웹 앱)
 *
 * 설치
 * 1. 새 Google 스프레드시트를 만들고 [확장 프로그램 → Apps Script]를 엽니다.
 * 2. 이 파일 내용을 Code.gs에 붙여넣고 저장합니다.
 * 3. 위쪽 함수 목록에서 setup을 골라 [실행]합니다. 권한을 허용하면
 *    시트 두 개(Sessions, Versions)가 만들어지고, 실행 로그에 SHEETS_TOKEN 값이 나옵니다.
 * 4. [배포 → 새 배포 → 유형: 웹 앱] / 실행 사용자: 나 / 액세스 권한: 모든 사용자 → 배포.
 *    나오는 웹 앱 URL이 SHEETS_URL입니다.
 * 5. SHEETS_URL과 SHEETS_TOKEN을 Netlify 환경변수(또는 로컬 실행 명령)에 넣습니다.
 *
 * 앱은 Netlify 서버 함수를 거쳐서만 이 웹 앱을 부릅니다. 토큰은 브라우저에 보이지 않습니다.
 */

var SESSIONS = "Sessions";
var VERSIONS = "Versions";
var S_HEAD = ["id", "savedAt", "idea", "tool", "duration", "ratio", "versions", "lastPass", "lastPartial", "lastFail", "finalPrompt", "record"];
var V_HEAD = ["sessionId", "version", "source", "createdAt", "pass", "partial", "fail", "finalPrompt", "changes", "checks"];
var CELL_LIMIT = 49000; // Google Sheets 셀 하나의 글자 수 한도(5만 자)보다 조금 작게

function setup() {
  sheet_(SESSIONS, S_HEAD);
  sheet_(VERSIONS, V_HEAD);
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("TOKEN");
  if (!token) {
    token = Utilities.getUuid();
    props.setProperty("TOKEN", token);
  }
  Logger.log("SHEETS_TOKEN = " + token);
  return token;
}

function doGet() {
  return out_({ ok: true, app: "PROMPT DIRECTOR archive" });
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var token = PropertiesService.getScriptProperties().getProperty("TOKEN");
    if (!token || body.token !== token) return out_({ error: "unauthorized" });
    if (body.action === "save") return out_(save_(body.record));
    if (body.action === "list") return out_({ items: list_() });
    if (body.action === "get") return out_({ record: get_(body.id) });
    return out_({ error: "unknown action" });
  } catch (err) {
    return out_({ error: String(err && err.message || err) });
  }
}

/* ---------- 저장 ---------- */
function save_(rec) {
  if (!rec || !rec.id) throw new Error("record.id가 없습니다.");
  var json = JSON.stringify(rec);
  if (json.length > CELL_LIMIT) throw new Error("기록이 너무 깁니다. 버전 수를 줄여 주세요.");
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var input = rec.input || {};
    var vs = rec.versions || [];
    var last = vs[vs.length - 1] || {};
    var lt = last.tally || {};
    upsert_(sheet_(SESSIONS, S_HEAD), 0, rec.id, [
      rec.id, rec.savedAt || new Date().toISOString(), input.idea || "", input.tool || "", input.duration || "", input.ratio || "",
      vs.length, lt.pass || 0, lt.partial || 0, lt.fail || 0, (last.result && last.result.final_prompt) || "", json
    ]);
    var vsheet = sheet_(VERSIONS, V_HEAD);
    vs.forEach(function (v, i) {
      var t = v.tally || {};
      var r = v.result || {};
      upsert_(vsheet, -1, rec.id + "#" + (i + 1), [
        rec.id, i + 1, v.source || "", v.at || "", t.pass || 0, t.partial || 0, t.fail || 0,
        r.final_prompt || "",
        (r.changes || []).map(function (c) { return "· " + c.change; }).join("\n"),
        JSON.stringify(v.checks || {})
      ]);
    });
    return { ok: true, id: rec.id, versions: vs.length };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- 목록 / 불러오기 ---------- */
function list_() {
  var rows = rows_(sheet_(SESSIONS, S_HEAD));
  return rows.map(function (r) {
    var o = {};
    S_HEAD.forEach(function (h, i) { if (h !== "record") o[h] = r[i]; });
    o.savedAt = String(o.savedAt);
    return o;
  }).sort(function (a, b) { return a.savedAt < b.savedAt ? 1 : -1; }).slice(0, 100);
}

function get_(id) {
  var rows = rows_(sheet_(SESSIONS, S_HEAD));
  for (var i = 0; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return JSON.parse(rows[i][S_HEAD.length - 1]);
  return null;
}

/* ---------- 도우미 ---------- */
function sheet_(name, head) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    // 날짜·숫자 자동 변환을 막고 모든 칸을 글자 그대로 저장
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat("@");
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function rows_(sh) {
  var values = sh.getDataRange().getValues();
  return values.slice(1).filter(function (r) { return r[0] !== ""; });
}

// keyCol 0: 첫 열(id)로 찾기 / -1: "sessionId#version" 조합으로 찾기
function upsert_(sh, keyCol, key, row) {
  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var k = keyCol === -1 ? values[i][0] + "#" + values[i][1] : values[i][keyCol];
    if (String(k) === String(key)) {
      sh.getRange(i + 1, 1, 1, row.length).setValues([row]);
      return;
    }
  }
  sh.appendRow(row);
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
