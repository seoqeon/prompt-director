// Apps Script(Code.gs)를 가짜 SpreadsheetApp 위에서 실행해 저장·목록·불러오기 로직을 확인합니다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function makeEnv() {
  const sheets = {};
  const mkSheet = (name) => {
    const rows = [];
    const sh = {
      name, rows,
      getMaxRows: () => 1000,
      getRange: (r, c, nr, nc) => ({
        setNumberFormat: () => {},
        setValues: (vals) => { vals.forEach((row, i) => { rows[r - 1 + i] = rows[r - 1 + i] || []; row.forEach((v, j) => (rows[r - 1 + i][c - 1 + j] = v)); }); }
      }),
      setFrozenRows: () => {},
      appendRow: (row) => rows.push([...row]),
      getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) })
    };
    return sh;
  };
  const props = {};
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = mkSheet(n)) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => (props[k] = v) }) },
    Utilities: { getUuid: () => "tok-123" },
    Logger: { log: () => {} },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
    JSON, String, Date, Error
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8"), ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).s);
  return { ctx, sheets, post };
}

const rec = (id, n, idea = "카페 장면") => ({
  id, savedAt: `2026-12-15T0${n}:00:00.000Z`, input: { idea, tool: "kling", duration: "8", ratio: "16:9" },
  versions: Array.from({ length: n }, (_, i) => ({ source: "gemini", at: "x", checks: { a0: { status: i ? "pass" : "fail" } }, tally: { pass: i ? 1 : 0, partial: 0, fail: i ? 0 : 1 }, result: { final_prompt: `prompt v${i + 1}`, changes: i ? [{ change: "순서 강화" }] : [] } }))
});

test("setup이 시트 두 개와 토큰을 만든다", () => {
  const { ctx, sheets } = makeEnv();
  assert.equal(ctx.setup(), "tok-123");
  assert.deepEqual(Object.keys(sheets).sort(), ["Sessions", "Versions"]);
  assert.equal(sheets.Sessions.rows[0][0], "id");
});

test("토큰이 없거나 틀리면 거절한다", () => {
  const { ctx, post } = makeEnv();
  assert.equal(post({ action: "list", token: "x" }).error, "unauthorized");
  ctx.setup();
  assert.equal(post({ action: "list" }).error, "unauthorized");
});

test("저장 → 같은 id 재저장은 덮어쓰기, 버전 행은 버전마다 1개", () => {
  const { ctx, sheets, post } = makeEnv();
  ctx.setup();
  assert.equal(post({ action: "save", token: "tok-123", record: rec("s1", 1) }).ok, true);
  assert.equal(post({ action: "save", token: "tok-123", record: rec("s1", 2) }).versions, 2);
  assert.equal(sheets.Sessions.rows.length, 2, "헤더 + 세션 1행");
  assert.equal(sheets.Versions.rows.length, 3, "헤더 + 버전 2행");
  assert.equal(sheets.Versions.rows[2][8], "· 순서 강화");
  const s = sheets.Sessions.rows[1];
  assert.equal(s[6], 2); assert.equal(s[7], 1); assert.equal(s[10], "prompt v2");
});

test("목록은 최신순 요약(record 제외), get은 전체 기록", () => {
  const { ctx, post } = makeEnv();
  ctx.setup();
  post({ action: "save", token: "tok-123", record: rec("old", 1, "옛 장면") });
  post({ action: "save", token: "tok-123", record: rec("new", 3, "새 장면") });
  const { items } = post({ action: "list", token: "tok-123" });
  assert.deepEqual(items.map((i) => i.id), ["new", "old"]);
  assert.equal(items[0].record, undefined);
  assert.equal(post({ action: "get", token: "tok-123", id: "new" }).record.versions.length, 3);
  assert.equal(post({ action: "get", token: "tok-123", id: "none" }).record, null);
});

test("너무 큰 기록은 오류로 알린다", () => {
  const { ctx, post } = makeEnv();
  ctx.setup();
  const big = rec("b", 1); big.input.idea = "가".repeat(60000);
  assert.match(post({ action: "save", token: "tok-123", record: big }).error, /너무 깁니다/);
});
