// PROMPT DIRECTOR — Gemini 연결 서버 함수 (Netlify Functions v2)
// API 키는 서버 환경변수 GEMINI_API_KEY 에만 둡니다. 브라우저로 전달되지 않습니다.
import PD from "../../public/prompts.js";

const DEFAULT_MODEL = "gemini-flash-latest";
const DEFAULT_FALLBACKS = "gemini-flash-lite-latest";
const BUSY = new Set([429, 500, 503, 504]); // 혼잡·일시 오류 → 다시 시도할 만한 상태
const DEADLINE_MS = 45000; // Netlify 동기 함수 실행 한도(60초)보다 여유 있게

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

function env(name) {
  // Netlify 런타임과 로컬 node 둘 다 지원
  try { if (globalThis.Netlify?.env?.get) return globalThis.Netlify.env.get(name); } catch {}
  return process.env[name];
}

export async function callGemini(prompt, { key, model, fetchImpl = fetch }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: PD.INSTRUCTION }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.4 }
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    const err = new Error(`Gemini 오류: ${msg}`);
    err.status = res.status;
    throw err;
  }
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
  if (!text) throw new Error("Gemini가 빈 응답을 보냈습니다. (안전 필터 또는 모델 이름을 확인하세요)");
  return PD.parseJSON(text);
}

// 혼잡하면 잠시 기다렸다 다시 시도하고, 그래도 안 되면 다음 모델로 넘어갑니다.
export async function generateWithFallback(prompt, { key, models, fetchImpl, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  const start = now();
  const tried = [];
  let last;
  for (const model of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (now() - start > DEADLINE_MS) break;
      try {
        const result = await callGemini(prompt, { key, model, fetchImpl });
        return { result, model, tried };
      } catch (e) {
        last = e;
        tried.push(`${model}${e.status ? ` (${e.status})` : ""}`);
        if (!BUSY.has(e.status)) {
          if (e.status === 404) break; // 모델 이름이 없으면 다음 모델로
          throw e; // 키 오류 등은 바로 알림
        }
        if (attempt === 1) await sleep(1500);
      }
    }
  }
  const err = new Error(`Gemini 모델이 지금 혼잡해요. 잠시 후 다시 시도하거나 복사 모드로 진행하세요. (시도: ${tried.join(", ")})`);
  err.status = last?.status || 503;
  err.busy = true;
  throw err;
}

export async function handle(req, deps = {}) {
  const url = new URL(req.url);
  const key = deps.key ?? env("GEMINI_API_KEY");
  const model = deps.model ?? env("GEMINI_MODEL") ?? DEFAULT_MODEL;

  if (url.pathname.endsWith("/api/status")) {
    return json(200, { gemini: Boolean(key), model: key ? model : null, sheets: Boolean(deps.sheetsUrl ?? env("SHEETS_URL")) });
  }

  if (url.pathname.endsWith("/api/archive") && req.method === "POST") {
    const sheetsUrl = deps.sheetsUrl ?? env("SHEETS_URL");
    const token = deps.sheetsToken ?? env("SHEETS_TOKEN");
    if (!sheetsUrl) return json(503, { error: "SHEETS_URL이 설정되지 않았습니다. README의 Google Sheets 아카이브 설정을 따르세요." });
    let body;
    try { body = await req.json(); } catch { return json(400, { error: "요청 형식이 올바르지 않습니다." }); }
    if (!["save", "list", "get"].includes(body?.action)) return json(400, { error: "알 수 없는 action입니다." });
    if (body.action === "save" && !body.record?.id) return json(400, { error: "저장할 기록이 없습니다." });
    try {
      const r = await (deps.fetchImpl || fetch)(sheetsUrl, {
        method: "POST",
        headers: { "content-type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ ...body, token: token || "" }),
        redirect: "follow"
      });
      const text = await r.text();
      let data;
      try { data = JSON.parse(text); } catch { return json(502, { error: "Apps Script가 JSON이 아닌 응답을 보냈습니다. 웹 앱 배포의 액세스 권한이 '모든 사용자'인지 확인하세요." }); }
      if (data.error) return json(data.error === "unauthorized" ? 401 : 502, { error: data.error === "unauthorized" ? "Sheets 토큰이 맞지 않습니다. SHEETS_TOKEN과 Apps Script의 TOKEN을 확인하세요." : data.error });
      return json(200, data);
    } catch (e) {
      return json(502, { error: "Google Sheets에 연결하지 못했습니다: " + e.message });
    }
  }

  if (url.pathname.endsWith("/api/run") && req.method === "POST") {
    if (!key) return json(503, { error: "GEMINI_API_KEY가 설정되지 않았습니다. 복사 모드를 사용하거나 README의 설정 안내를 따르세요." });
    let body;
    try { body = await req.json(); } catch { return json(400, { error: "요청 형식이 올바르지 않습니다." }); }
    const { mode, payload } = body || {};
    if (!["clarify", "generate", "revise"].includes(mode) || !payload?.input?.idea) {
      return json(400, { error: "mode 또는 영상 아이디어가 없습니다." });
    }
    try {
      const prompt = PD.buildPrompt(mode, payload);
      const fallbacks = (deps.fallbacks ?? env("GEMINI_FALLBACK_MODELS") ?? DEFAULT_FALLBACKS).split(",").map((m) => m.trim()).filter(Boolean);
      const models = [...new Set([model, ...fallbacks])];
      const out = await generateWithFallback(prompt, { key, models, fetchImpl: deps.fetchImpl, sleep: deps.sleep });
      return json(200, { result: out.result, model: out.model, fallback: out.model !== model });
    } catch (e) {
      return json(e.busy ? 503 : e.status && e.status < 500 ? 502 : 500, { error: e.message, busy: !!e.busy });
    }
  }

  return json(404, { error: "Not found" });
}

export default (req) => handle(req);
export const config = { path: ["/api/status", "/api/run", "/api/archive"] };
