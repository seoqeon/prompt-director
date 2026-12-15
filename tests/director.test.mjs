import test from "node:test";
import assert from "node:assert/strict";
import PD from "../public/prompts.js";
import { handle } from "../netlify/functions/director.mjs";

const input = { idea: "카페 커피잔에서 시작해 뒤로 빠지는 영상", tool: "runway", duration: "8", ratio: "16:9", include: "", exclude: "자막", answers: [] };
const req = (path, body) => new Request("http://localhost" + path, body ? { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } } : undefined);

test("모드별 프롬프트에 도구 지원 정보와 입력이 들어간다", () => {
  const c = PD.buildPrompt("clarify", { input });
  assert.match(c, /\[스킬: 되묻기\]/);
  assert.match(c, /제외 명령\(Negative Prompt\) 지원: no/);
  const g = PD.buildPrompt("generate", { input });
  assert.match(g, /전체 길이는 8초/);
  assert.match(g, /"final_prompt"/);
  const r = PD.buildPrompt("revise", { input, previous: { final_prompt: "x" }, checks: [{ label: "행동 1", status: "fail", note: "누락" }] });
  assert.match(r, /\[실패\] 행동 1 — 관찰: 누락/);
  assert.match(r, /"changes"/);
  assert.throws(() => PD.buildPrompt("draw", { input }));
});

test("길이를 지정하지 않으면 5초 가정을 보완 요소로 적도록 지시한다", () => {
  assert.match(PD.buildPrompt("generate", { input: { ...input, duration: "" } }), /5초 기준/);
});

test("코드 블록이나 앞뒤 설명이 섞인 응답에서도 JSON을 꺼낸다", () => {
  assert.deepEqual(PD.parseJSON('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(PD.parseJSON('결과입니다: {"a":{"b":2}} 끝'), { a: { b: 2 } });
  assert.throws(() => PD.parseJSON("JSON 없음"));
});

test("키가 없으면 상태는 꺼짐, 실행은 503으로 명확히 거절한다", async () => {
  const s = await handle(req("/api/status"), { key: "", sheetsUrl: "" });
  assert.deepEqual(await s.json(), { gemini: false, model: null, sheets: false });
  const r = await handle(req("/api/run", { mode: "generate", payload: { input } }), { key: "" });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /GEMINI_API_KEY/);
});

test("잘못된 요청은 400", async () => {
  const r = await handle(req("/api/run", { mode: "generate", payload: { input: { idea: "" } } }), { key: "k" });
  assert.equal(r.status, 400);
});

test("키가 있으면 지침을 systemInstruction으로, 키를 헤더로 보내고 JSON을 돌려준다", async () => {
  let sent;
  const fetchImpl = async (url, opts) => {
    sent = { url, opts, body: JSON.parse(opts.body) };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '```json\n{"concept":"ok"}\n```' }] } }] }), { status: 200 });
  };
  const r = await handle(req("/api/run", { mode: "generate", payload: { input } }), { key: "secret", model: "test-model", fetchImpl });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { result: { concept: "ok" }, model: "test-model", fallback: false });
  assert.match(sent.url, /models\/test-model:generateContent$/);
  assert.equal(sent.opts.headers["x-goog-api-key"], "secret");
  assert.ok(!sent.url.includes("secret"), "키가 URL에 들어가지 않아야 함");
  assert.equal(sent.body.systemInstruction.parts[0].text, PD.INSTRUCTION);
  assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
});

test("Gemini 오류 메시지를 그대로 전달한다", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 400 });
  const r = await handle(req("/api/run", { mode: "clarify", payload: { input } }), { key: "bad", model: "m", fetchImpl });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /API key not valid/);
});

test("Sheets 미설정: 상태 false, 아카이브 503", async () => {
  const s = await handle(req("/api/status"), { key: "", sheetsUrl: "" });
  assert.equal((await s.json()).sheets, false);
  const r = await handle(req("/api/archive", { action: "list" }), { sheetsUrl: "" });
  assert.equal(r.status, 503);
});

test("아카이브 프록시는 토큰을 서버에서 붙이고, 응답을 그대로 전달한다", async () => {
  let sent;
  const fetchImpl = async (url, opts) => { sent = { url, body: JSON.parse(opts.body) }; return new Response(JSON.stringify({ items: [{ id: "a" }] })); };
  const r = await handle(req("/api/archive", { action: "list", token: "브라우저가 보낸 값" }), { sheetsUrl: "https://script.example/exec", sheetsToken: "server-secret", fetchImpl });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { items: [{ id: "a" }] });
  assert.equal(sent.body.token, "server-secret", "브라우저 값이 아니라 서버 토큰을 사용");
});

test("아카이브: 토큰 불일치 401, HTML 응답 502, 잘못된 action 400", async () => {
  const deps = (res) => ({ sheetsUrl: "https://s/exec", sheetsToken: "t", fetchImpl: async () => res });
  assert.equal((await handle(req("/api/archive", { action: "list" }), deps(new Response('{"error":"unauthorized"}')))).status, 401);
  assert.equal((await handle(req("/api/archive", { action: "list" }), deps(new Response("<html>login</html>")))).status, 502);
  assert.equal((await handle(req("/api/archive", { action: "drop" }), deps(new Response("{}")))).status, 400);
  assert.equal((await handle(req("/api/archive", { action: "save", record: {} }), deps(new Response("{}")))).status, 400);
});

test("혼잡(503)이면 한 번 더 시도하고, 그래도 안 되면 대체 모델로 처리한다", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const model = url.match(/models\/([^:]+)/)[1];
    calls.push(model);
    if (model === "busy-model") return new Response(JSON.stringify({ error: { message: "high demand" } }), { status: 503 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"concept":"lite"}' }] } }] }));
  };
  const r = await handle(req("/api/run", { mode: "generate", payload: { input } }), { key: "k", model: "busy-model", fallbacks: "lite-model", fetchImpl, sleep: async () => {} });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { result: { concept: "lite" }, model: "lite-model", fallback: true });
  assert.deepEqual(calls, ["busy-model", "busy-model", "lite-model"]);
});

test("모든 모델이 혼잡하면 503과 busy 표시, 키 오류는 대체 없이 바로 알린다", async () => {
  const busy = async () => new Response(JSON.stringify({ error: { message: "high demand" } }), { status: 503 });
  const r = await handle(req("/api/run", { mode: "clarify", payload: { input } }), { key: "k", model: "a", fallbacks: "b", fetchImpl: busy, sleep: async () => {} });
  assert.equal(r.status, 503);
  const d = await r.json();
  assert.equal(d.busy, true);
  assert.match(d.error, /a \(503\), a \(503\), b \(503\), b \(503\)/);
  let n = 0;
  const bad = async () => { n++; return new Response(JSON.stringify({ error: { message: "API key not valid" } }), { status: 400 }); };
  const r2 = await handle(req("/api/run", { mode: "clarify", payload: { input } }), { key: "k", model: "a", fallbacks: "b", fetchImpl: bad, sleep: async () => {} });
  assert.equal(r2.status, 502);
  assert.equal(n, 1);
});
