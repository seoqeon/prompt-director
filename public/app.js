/* PROMPT DIRECTOR — 화면 동작 */
{
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const KEY = "pd.session.v1";

  const state = { mode: "copy", model: null, sheets: false, sid: null, input: null, clarify: null, versions: [], cur: -1, example: false, fresh: false };
  const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  /* ---------- 저장 / 복원 (이 브라우저에만) ---------- */
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ sid: state.sid, input: state.input, versions: state.versions, cur: state.cur, example: state.example })); } catch {} };
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };

  /* ---------- 도구 선택 ---------- */
  const tools = PD.TOOLS;
  $("#f-tool").innerHTML = Object.entries(tools).map(([id, t]) => `<option value="${id}">${esc(t.label)}</option>`).join("");
  const yn = { yes: "Yes", no: "No", unknown: "Unverified" };
  const showToolNote = () => {
    const t = tools[$("#f-tool").value];
    $("#toolnote").innerHTML = `Negative prompt <b>${yn[t.negative]}</b> · End frame <b>${yn[t.endFrame]}</b> · Second timing <b>${yn[t.secondTiming]}</b><br>${esc(t.note)}`;
  };
  $("#f-tool").addEventListener("change", showToolNote);
  showToolNote();

  /* ---------- 단계 이동 ---------- */
  function show(step) {
    document.body.classList.toggle("nosteps", ["home", "archive", "tokens"].includes(step));
    if (step === "home") $("#h-resume").hidden = !state.versions.length;
    if (step === "archive") renderArchive();
    if (step === "tokens") renderTokens();
    $$(".view").forEach((v) => v.classList.toggle("on", v.id === "v-" + step));
    $$("#steps button").forEach((b) => b.classList.toggle("on", b.dataset.step === step));
    $$(".side [data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === step));
    window.scrollTo({ top: 0 });
  }
  $$(".side [data-go]").forEach((b) => b.addEventListener("click", () => { banner(""); show(b.dataset.go); }));
  function enable(...steps) { steps.forEach((s) => { const b = $(`#steps [data-step="${s}"]`); if (b) b.disabled = false; }); }
  $("#steps").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && !b.disabled) { if (b.dataset.step === "verify") renderVerify(); show(b.dataset.step); } });

  function banner(html) { const b = $("#banner"); b.hidden = !html; b.innerHTML = html || ""; }

  /* ---------- 연결 상태 ---------- */
  async function detect() {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch("api/status", { signal: ctl.signal });
      clearTimeout(t);
      const d = await r.json();
      if (d.gemini) { state.mode = "api"; state.model = d.model; }
      state.sheets = !!d.sheets;
    } catch {}
    const s = $("#status");
    s.classList.toggle("sheets", state.sheets);
    if (state.mode === "api") { s.classList.add("live"); s.textContent = `Gemini · ${state.model}`; s.title = "Gemini에 연결되어 있어요." + (state.sheets ? " 결과는 Google Sheets에 저장돼요." : ""); }
    else { s.textContent = "Copy mode · API 키 없음"; s.title = "AI를 직접 호출하지 않아요. 프롬프트를 복사해 다른 AI에 붙여넣고 답변을 가져오는 방식입니다."; }
  }

  /* ---------- AI 실행: Gemini 또는 복사 모드 ---------- */
  async function run(mode, payload, label) {
    while (state.mode === "api") {
      const agent = startAgent(mode, label);
      let d = {}, ok = false;
      try {
        const r = await fetch("api/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode, payload }) });
        d = await r.json().catch(() => ({}));
        ok = r.ok;
        if (!ok && !d.error) d.error = `서버 오류 (${r.status})`;
      } catch (e) { d = { error: "서버에 연결하지 못했어요: " + e.message, busy: true }; }
      if (ok) {
        await agent.finish();
        banner(d.fallback ? `기본 모델(${esc(state.model)})이 혼잡해서 <b>${esc(d.model)}</b>로 처리했어요.` : "");
        return { result: d.result, source: "gemini" };
      }
      agent.stop();
      // 실패: 다시 시도하거나, 이번 요청만 복사 모드로 이어가거나, 멈추기
      const pick = await choose(`오류: ${esc(d.error)}`, d.busy ? [["retry", "다시 시도"], ["copy", "복사 모드로 진행"], ["cancel", "닫기"]] : [["copy", "복사 모드로 진행"], ["cancel", "닫기"]]);
      if (pick === "copy") break;
      if (pick === "cancel") throw new Error("cancel");
    }
    return { result: await copyMode(mode, payload, label), source: "copy" };
  }

  function choose(html, options) {
    return new Promise((resolve) => {
      banner(`<span>${html}</span><span class="bbtns">${options.map(([k, l], i) => `<button type="button" class="${i ? "ghost" : "primary"} sm" data-k="${k}">${l}</button>`).join("")}</span>`);
      $("#banner").querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => { banner(""); resolve(b.dataset.k); }));
    });
  }

  /* ---------- AI 작업 진행 패널 ----------
     단계는 각 스킬 프롬프트에 적힌 작업 순서입니다. 모델은 한 번의 호출로 전체를 처리하므로,
     표시는 실제 내부 진행을 실시간으로 측정한 것이 아니라 예상 순서를 시간에 따라 보여주는 것입니다. */
  const STEPS = {
    clarify: [["아이디어 읽기", "인물·행동·장소·카메라·길이 확인"], ["빠진 핵심 정보 찾기", "AI가 채울 수 있는 정보는 제외"], ["질문 정리", "최대 3개, 선택지와 함께"]],
    generate: [["요구 분석", "사용자가 직접 말한 것만 분리"], ["핵심 동작 추출", "시간 순서로 배치"], ["시각 요소 구체화", "추상어를 조명·색감·카메라로"], ["충돌·구현 가능성 확인", "카메라 충돌, 길이 대비 과밀, 도구 지원"], ["도구에 맞는 프롬프트 작성", "Final Prompt와 프레임 프롬프트"]],
    revise: [["검증 결과 읽기", "실패·일부 항목과 관찰 메모"], ["원인 추정", "행동 누락, 순서, 카메라, 원치 않는 요소"], ["프롬프트 수정", "통과한 표현은 유지"], ["변경 내역 정리", "무엇을 왜 바꿨는지"]]
  };
  function startAgent(mode, label) {
    const steps = STEPS[mode] || [];
    const box = $("#busy"), list = $("#busy-steps");
    $("#busy-t").textContent = label.replace("…", "");
    $("#busy-note").textContent = `Gemini가 이 순서대로 작업해요. 단계 표시는 예상 진행이에요.`;
    list.innerHTML = steps.map(([t, s]) => `<li>${esc(t)}<small>${esc(s)}</small></li>`).join("");
    const items = [...list.children];
    let i = 0;
    const mark = () => items.forEach((li, k) => { li.classList.toggle("done", k < i); li.classList.toggle("on", k === i); });
    mark();
    box.hidden = false;
    const t0 = performance.now();
    const clock = setInterval(() => ($("#busy-time").textContent = ((performance.now() - t0) / 1000).toFixed(1) + "s"), 100);
    const stepMs = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--motion-step")) || 1400;
    const tick = setInterval(() => { if (i < items.length - 1) { i++; mark(); } }, stepMs);
    const stop = () => { clearInterval(clock); clearInterval(tick); box.hidden = true; };
    return {
      stop,
      async finish() {
        clearInterval(tick);
        if (!reduced()) while (i < items.length) { i++; mark(); await wait(140); }
        await wait(reduced() ? 0 : 220);
        stop();
      }
    };
  }

  function copyMode(mode, payload, label) {
    const dlg = $("#dlg");
    const full = `[지침]\n${PD.INSTRUCTION}\n\n${PD.buildPrompt(mode, payload)}`;
    $("#d-title").textContent = `Copy mode · ${label.replace("…", "")}`;
    $("#d-text").textContent = "API 키가 없어서 이 앱이 AI를 직접 부르지 않아요. 아래 프롬프트를 다른 AI 채팅에 붙여넣고, 받은 JSON 답변을 가져오면 같은 화면으로 이어져요.";
    $("#d-prompt").textContent = full;
    $("#d-answer").value = "";
    $("#d-err").textContent = "";
    dlg.showModal();
    return new Promise((resolve, reject) => {
      const done = () => { $("#d-ok").onclick = $("#d-cancel").onclick = $("#d-copy").onclick = null; dlg.close(); };
      $("#d-copy").onclick = () => copy(full, $("#d-copy"));
      $("#d-ok").onclick = () => {
        try { const r = PD.parseJSON($("#d-answer").value); done(); resolve(r); }
        catch (e) { $("#d-err").textContent = "JSON을 읽지 못했어요. 답변 전체를 그대로 붙여넣었는지 확인해 주세요. (" + e.message + ")"; }
      };
      $("#d-cancel").onclick = () => { done(); reject(new Error("cancel")); };
      dlg.oncancel = () => { done(); reject(new Error("cancel")); };
    });
  }

  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      document.body.append(ta); ta.select(); try { document.execCommand("copy"); } catch {} ta.remove();
    }
    if (btn) { const o = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = o), 1400); }
  }

  const fail = (e) => { if (e.message !== "cancel") banner(`오류: ${esc(e.message)}`); };

  /* ---------- 결과 정리 ---------- */
  const arr = (v) => (Array.isArray(v) ? v : []);
  function normalize(r = {}) {
    return {
      concept: String(r.concept || ""),
      user_specified: arr(r.user_specified),
      ai_supplemented: arr(r.ai_supplemented),
      timeline: arr(r.timeline).map((s) => ({ start: Number(s.start) || 0, end: Number(s.end) || 0, action: s.action || "", camera: s.camera || "" })).sort((a, b) => a.start - b.start),
      conflicts: arr(r.conflicts),
      tool_notes: arr(r.tool_notes),
      final_prompt: String(r.final_prompt || ""),
      negative_prompt: String(r.negative_prompt || ""),
      start_frame_prompt: String(r.start_frame_prompt || ""),
      end_frame_prompt: String(r.end_frame_prompt || ""),
      self_check: r.self_check || {},
      changes: arr(r.changes)
    };
  }

  /* ---------- 1. 아이디어 제출 ---------- */
  const readForm = () => ({
    idea: $("#f-idea").value.trim(),
    tool: $("#f-tool").value,
    duration: $("#f-duration").value,
    ratio: $("#f-ratio").value,
    include: $("#f-include").value.trim(),
    exclude: $("#f-exclude").value.trim(),
    answers: []
  });
  const fillForm = (i) => {
    $("#f-idea").value = i.idea || ""; $("#f-tool").value = i.tool || "generic"; $("#f-duration").value = i.duration || "";
    $("#f-ratio").value = i.ratio || ""; $("#f-include").value = i.include || ""; $("#f-exclude").value = i.exclude || ""; showToolNote();
  };

  $("#brief").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = readForm();
    if (!input.idea) return;
    banner("");
    state.input = input; state.versions = []; state.cur = -1; state.example = false; state.sid = newId(); $("#r-saved").textContent = "";
    $$('#steps [data-step="result"], #steps [data-step="verify"]').forEach((b) => (b.disabled = true));
    try {
      const { result } = await run("clarify", { input }, "Checking for missing info…");
      state.clarify = result;
      const qs = arr(result.questions).slice(0, 3);
      if (result.needs_questions && qs.length) { renderClarify(result, qs); enable("clarify"); show("clarify"); }
      else await generate();
    } catch (err) { fail(err); }
  });

  /* ---------- 2. 되묻기 ---------- */
  function renderClarify(r, qs) {
    $("#c-reason").textContent = r.reason || "";
    $("#c-list").innerHTML = qs.map((q, i) => `
      <div class="q" data-q="${i}">
        <h3>${esc(q.question)}</h3>
        ${q.why ? `<p>${esc(q.why)}</p>` : ""}
        <div class="chips">${arr(q.options).map((o) => `<button type="button" class="chip">${esc(o)}</button>`).join("")}</div>
        <input placeholder="직접 입력" aria-label="${esc(q.question)} 직접 입력">
      </div>`).join("");
  }
  $("#c-list").addEventListener("click", (e) => {
    const c = e.target.closest(".chip"); if (!c) return;
    const box = c.closest(".q");
    const on = !c.classList.contains("on");
    box.querySelectorAll(".chip").forEach((x) => x.classList.remove("on"));
    c.classList.toggle("on", on);
    if (on) box.querySelector("input").value = "";
  });
  $("#c-list").addEventListener("input", (e) => { if (e.target.matches("input")) e.target.closest(".q").querySelectorAll(".chip").forEach((x) => x.classList.remove("on")); });

  function collectAnswers() {
    const qs = arr(state.clarify?.questions);
    return $$("#c-list .q").map((box) => {
      const q = qs[+box.dataset.q];
      const a = box.querySelector("input").value.trim() || box.querySelector(".chip.on")?.textContent || "";
      return a ? { question: q.question, answer: a } : null;
    }).filter(Boolean);
  }
  $("#c-go").addEventListener("click", () => { state.input.answers = collectAnswers(); generate().catch(fail); });
  $("#c-skip").addEventListener("click", () => { state.input.answers = []; generate().catch(fail); });

  /* ---------- 3. 생성 ---------- */
  async function generate() {
    const { result, source } = await run("generate", { input: state.input }, "Designing the scene…");
    addVersion(normalize(result), source);
  }

  function addVersion(result, source) {
    state.versions.push({ result, source, checks: {}, memo: "", at: new Date().toLocaleString("ko-KR") });
    state.cur = state.versions.length - 1;
    save();
    show("result");
    renderResult(true);
    enable("result", "verify");
    if (!state.example) archiveSave(true);
  }

  /* ---------- 결과 화면 ---------- */
  const srcLabel = { gemini: "Gemini", copy: "Copy", example: "Example" };
  function renderResult(animate = false) {
    const v = state.versions[state.cur]; if (!v) return;
    const r = v.result, prev = state.versions[state.cur - 1];
    $("#versions").innerHTML = state.versions.map((x, i) => `<button data-i="${i}" class="${i === state.cur ? "on" : ""}">v${i + 1} · ${srcLabel[x.source]}</button>`).join("");

    $("#r-changes").innerHTML = r.changes.length ? `
      <div class="changes"><h2>Changed from v${state.cur}</h2><ul>${r.changes.map((c) => `
        <li>${esc(c.change)}<span>대상: ${esc(c.target)}${c.cause ? " · 추정 원인: " + esc(c.cause) : ""}</span></li>`).join("")}</ul></div>` : "";

    $("#r-concept").textContent = r.concept;
    $("#r-user").innerHTML = r.user_specified.length ? r.user_specified.map((x) => `<li><span class="cat">${esc(x.category)}</span><span>${esc(x.value)}</span></li>`).join("") : `<p class="empty">None</p>`;
    $("#r-ai").innerHTML = r.ai_supplemented.length ? r.ai_supplemented.map((x) => `<li><span class="cat">${esc(x.category)}</span><span class="ai">${esc(x.value)}<small>${esc(x.reason || "")}</small></span></li>`).join("") : `<p class="empty">AI가 보완한 내용이 없어요</p>`;

    renderTimeline(r);

    const sc = r.self_check || {};
    const scLabels = { core_kept: "Intent kept", nothing_extra: "Nothing extra", no_conflict_in_prompt: "No conflicts", fits_duration: "Fits length", tool_supported: "Tool-supported" };
    $("#r-conflicts").innerHTML =
      (r.conflicts.length
        ? `<div class="conf">${r.conflicts.map((c) => `<div class="${c.level === "충돌" ? "bad" : ""}"><b>${c.level === "충돌" ? "Conflict" : "Caution"} · ${esc(c.issue)}</b><span>${esc(c.resolution || "")}</span></div>`).join("")}</div>`
        : `<p class="ok"><i class="u"></i>No issues · 특이사항 없음</p>`) +
      (r.tool_notes.length ? `<ul class="notes">${r.tool_notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "") +
      `<div class="checkrow">${Object.entries(scLabels).map(([k, l]) => `<span class="${sc[k] === false ? "no" : ""}">${sc[k] === false ? "✕" : "✓"} ${l}</span>`).join("")}</div>`;

    const finalHTML = prev ? diff(prev.result.final_prompt, r.final_prompt) : esc(r.final_prompt);
    const box = (title, text, html, cls = "") => text ? `<div class="pbox ${cls}"><header><span>${title}</span><button class="ghost sm" data-copy="${esc(text)}">Copy</button></header><pre>${html ?? esc(text)}</pre></div>` : "";
    const tool = tools[state.input?.tool] || tools.generic;
    $("#r-prompts").innerHTML =
      box(prev ? `Main prompt · vs v${state.cur} (추가는 앰버, 삭제는 취소선)` : "Main prompt · 영상 생성 도구에 그대로 입력", r.final_prompt, finalHTML, "main") +
      box("Negative Prompt", r.negative_prompt) +
      (r.start_frame_prompt || r.end_frame_prompt
        ? `<div class="frames">${box("Start frame · 이미지 프롬프트", r.start_frame_prompt)}${box(tool.endFrame === "yes" ? "End frame · 이미지 프롬프트" : "End frame · 이 도구는 끝 프레임 지원이 확인되지 않았어요", r.end_frame_prompt)}</div>`
        : "");
    if (animate && !reduced()) playReveal(r, !!prev);
  }

  /* 결과가 섹션별로 차례로 나타나고, 첫 버전의 Final Prompt는 타이핑되듯 써져요 */
  let typing = 0;
  async function playReveal(r, isDiff) {
    const parts = ["#r-changes", "#r-concept", "#r-user", "#r-ai", "#r-timeline", "#r-conflicts", "#r-prompts", "#r-verify"];
    const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--motion-stagger")) || 90;
    parts.map((q) => { const el = document.querySelector(q); return el && (el.closest(".block, .actions") || el); }).filter(Boolean).forEach((el, k) => {
      el.classList.remove("reveal"); void el.offsetWidth;
      el.style.animationDelay = k * gap + "ms"; el.classList.add("reveal");
    });
    if (isDiff) return;
    const pre = document.querySelector(".pbox.main pre"); if (!pre) return;
    const words = r.final_prompt.split(/(\s+)/), id = ++typing;
    pre.textContent = ""; pre.classList.add("caret");
    await wait(parts.length * gap);
    const per = Math.max(8, Math.min(28, 1400 / words.length));
    for (let k = 0; k < words.length; k += 2) {
      if (id !== typing) return;
      pre.textContent = words.slice(0, k + 2).join("");
      await wait(per);
    }
    pre.classList.remove("caret");
  }

  $("#versions").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { state.cur = +b.dataset.i; save(); renderResult(); } });
  $("#r-prompts").addEventListener("click", (e) => { const b = e.target.closest("[data-copy]"); if (b) copy(b.dataset.copy, b); });
  $("#r-edit").addEventListener("click", () => show("brief"));
  $("#r-verify").addEventListener("click", () => { renderVerify(); show("verify"); });

  /* ---------- 타임라인 ---------- */
  function renderTimeline(r) {
    const tl = r.timeline;
    if (!tl.length) { $("#r-timeline").innerHTML = `<p class="empty">No timeline</p>`; return; }
    const dur = Number(state.input?.duration) || 0;
    const maxEnd = Math.max(...tl.map((s) => s.end));
    const total = Math.max(dur, maxEnd, 1);
    const step = total <= 10 ? 1 : total <= 20 ? 2 : 5;
    const pct = (x) => (x / total) * 100;
    const ticks = [];
    for (let t = 0; t <= total; t += step) ticks.push(`<span class="tick" style="left:${pct(t)}%">${t}s</span>`);
    const seg = (s, text, cls) => `<div class="seg ${cls} ${dur && s.end > dur ? "over" : ""}" style="left:${pct(s.start)}%;width:calc(${pct(s.end - s.start)}% - 3px)" title="${esc(text)}">${esc(text)}</div>`;
    const limit = dur && maxEnd > dur ? `<div class="limit" style="left:${pct(dur)}%"></div>` : "";

    const warns = [];
    if (dur && maxEnd > dur) warns.push(`설계된 행동이 ${maxEnd}초까지 이어져 지정한 ${dur}초를 넘어요. 빨간 구간은 잘릴 수 있어요.`);
    const short = tl.filter((s) => s.end - s.start < 1.5);
    if (short.length) warns.push(`1.5초보다 짧은 구간이 ${short.length}개 있어요. 영상 생성 AI가 이 동작을 건너뛸 수 있어요.`);
    if (tl.length / total > 0.5) warns.push(`${total}초에 행동이 ${tl.length}개라 꽤 빽빽해요. 핵심 행동만 남기는 걸 고려해 보세요.`);

    $("#r-timeline").innerHTML = `
      <div class="ruler">${ticks.join("")}</div>
      <div class="lane"><b>Action</b><div class="track">${tl.map((s) => seg(s, s.action, "")).join("")}${limit}</div></div>
      <div class="lane"><b>Camera</b><div class="track">${tl.map((s) => seg(s, s.camera, "cam")).join("")}${limit}</div></div>
      ${warns.map((w) => `<div class="warn">${esc(w)}</div>`).join("")}
      <ol>${tl.map((s) => `<li><span class="t">${s.start}–${s.end}초</span><span>${esc(s.action)}<em>카메라: ${esc(s.camera)}</em></span></li>`).join("")}</ol>
      <p class="legendline">초 표기는 분석용이에요. 최종 프롬프트에는 도구가 초 단위 제어를 지원할 때만 들어가요.</p>`;
  }

  /* ---------- 4. 검증 ---------- */
  function buildChecks(r, input) {
    const list = [];
    r.timeline.forEach((s, i) => list.push({ id: "a" + i, label: `행동 ${i + 1}: ${s.action}`, sub: `${s.start}–${s.end}초 구간` }));
    [...new Set(r.timeline.map((s) => s.camera).filter(Boolean))].forEach((c, i) => list.push({ id: "c" + i, label: `카메라: ${c}`, sub: "카메라 움직임" }));
    if (r.timeline.length > 1) list.push({ id: "order", label: "행동이 설계한 순서대로 하나씩 나타남", sub: "동시에 일어나거나 순서가 바뀌지 않았는지" });
    list.push({ id: "time", label: "영상 길이 안에 모든 행동이 끝남", sub: "마지막 동작이 잘리지 않았는지" });
    r.user_specified.filter((u) => /인물|배경|분위기/.test(u.category)).forEach((u, i) => list.push({ id: "u" + i, label: `사용자 지정 유지: ${u.value}`, sub: u.category }));
    if (input?.exclude) list.push({ id: "ex", label: `원치 않는 요소가 나오지 않음: ${input.exclude}`, sub: "제외 요소" });
    return list;
  }

  function renderVerify() {
    const v = state.versions[state.cur]; if (!v) return;
    const list = buildChecks(v.result, state.input);
    $("#v-list").innerHTML = list.map((c) => {
      const st = v.checks[c.id] || {};
      return `<div class="ck ${st.status && st.status !== "pass" ? "need" : ""}" data-id="${c.id}">
        <div class="top2"><div class="lbl">${esc(c.label)}<small>${esc(c.sub)}</small></div>
          <div class="seg3" role="group" aria-label="평가">${[["pass", "Pass"], ["partial", "Partial"], ["fail", "Fail"]].map(([k, l]) => `<button type="button" data-v="${k}" class="${st.status === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
        <input placeholder="무엇이 달랐나요? (예: 인물이 처음부터 화면에 있었음)" value="${esc(st.note || "")}">
      </div>`;
    }).join("");
    $("#v-memo").value = v.memo || "";
    summarize(list);
  }

  function summarize(list) {
    const v = state.versions[state.cur];
    list = list || buildChecks(v.result, state.input);
    const n = { pass: 0, partial: 0, fail: 0, none: 0 };
    list.forEach((c) => n[v.checks[c.id]?.status || "none"]++);
    const rated = list.length - n.none;
    $("#v-summary").textContent = rated
      ? `통과 ${n.pass} · 일부 ${n.partial} · 실패 ${n.fail}${n.none ? ` · 미평가 ${n.none}` : ""}${n.partial + n.fail === 0 ? " — 모두 통과했어요. 이 버전을 최종으로 써도 돼요." : ""}`
      : "항목을 하나 이상 평가해 주세요.";
    $("#v-go").disabled = n.partial + n.fail === 0;
  }

  $("#v-list").addEventListener("click", (e) => {
    const b = e.target.closest(".seg3 button"); if (!b) return;
    const box = b.closest(".ck"), v = state.versions[state.cur];
    const st = (v.checks[box.dataset.id] ||= {});
    st.status = st.status === b.dataset.v ? undefined : b.dataset.v;
    box.querySelectorAll(".seg3 button").forEach((x) => x.classList.toggle("on", x.dataset.v === st.status));
    box.classList.toggle("need", !!st.status && st.status !== "pass");
    save(); summarize();
  });
  $("#v-list").addEventListener("input", (e) => {
    const box = e.target.closest(".ck"); if (!box) return;
    (state.versions[state.cur].checks[box.dataset.id] ||= {}).note = e.target.value; save();
  });
  $("#v-memo").addEventListener("input", (e) => { state.versions[state.cur].memo = e.target.value; save(); });

  $("#v-go").addEventListener("click", async () => {
    const v = state.versions[state.cur];
    const checks = buildChecks(v.result, state.input)
      .filter((c) => v.checks[c.id]?.status)
      .map((c) => ({ label: c.label, status: v.checks[c.id].status, note: v.checks[c.id].note || "" }));
    const { changes, ...previous } = v.result;
    try {
      const { result, source } = await run("revise", { input: state.input, previous, checks, memo: v.memo }, "Revising failed items…");
      banner(state.example ? "예시 데이터에서 이어진 수정 결과예요." : "");
      addVersion(normalize(result), source);
    } catch (err) { fail(err); }
  });

  /* ---------- 단어 단위 비교 ---------- */
  function diff(a, b) {
    const A = a.split(/\s+/).filter(Boolean), B = b.split(/\s+/).filter(Boolean);
    if (A.length * B.length > 250000) return esc(b);
    const dp = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < A.length || j < B.length) {
      if (i < A.length && j < B.length && A[i] === B[j]) { out.push(esc(A[i])); i++; j++; }
      else if (j < B.length && (i >= A.length || dp[i][j + 1] >= dp[i + 1][j])) { out.push(`<ins>${esc(B[j])}</ins>`); j++; }
      else { out.push(`<del>${esc(A[i])}</del>`); i++; }
    }
    return out.join(" ").replace(/<\/ins> <ins>/g, " ").replace(/<\/del> <del>/g, " ");
  }

  /* ---------- 예시 ---------- */
  $("#example").addEventListener("click", () => {
    const ex = window.PD_EXAMPLE;
    state.input = JSON.parse(JSON.stringify(ex.input));
    state.versions = []; state.example = true; state.sid = "example";
    fillForm(state.input);
    banner("예시 데이터를 보고 있어요. 화면 구성을 보여주기 위한 고정 데이터이며, 실제 AI 실행 결과가 아니에요.");
    addVersion(normalize(ex.result), "example");
  });

  /* ---------- 아카이브: Google Sheets(서버 경유) 또는 이 브라우저 ---------- */
  const AKEY = "pd.archive.v1";
  const localList = () => { try { return JSON.parse(localStorage.getItem(AKEY) || "[]"); } catch { return []; } };
  const localPut = (list) => { try { localStorage.setItem(AKEY, JSON.stringify(list)); } catch {} };

  function tally(v) {
    const n = { pass: 0, partial: 0, fail: 0 };
    Object.values(v?.checks || {}).forEach((c) => { if (n[c.status] !== undefined) n[c.status]++; });
    return n;
  }
  function record() {
    return {
      id: state.sid || (state.sid = newId()),
      savedAt: new Date().toISOString(),
      input: state.input,
      versions: state.versions.map((v) => ({ ...v, tally: tally(v) }))
    };
  }
  async function archiveCall(action, body = {}) {
    if (state.sheets) {
      const r = await fetch("api/archive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...body }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) throw new Error(d.error || `Sheets 오류 (${r.status})`);
      return d;
    }
    const list = localList();
    if (action === "save") { const i = list.findIndex((x) => x.id === body.record.id); i >= 0 ? (list[i] = body.record) : list.unshift(body.record); localPut(list.slice(0, 50)); return { ok: true }; }
    if (action === "get") return { record: list.find((x) => x.id === body.id) || null };
    return { items: list.map(summary) };
  }
  function summary(rec) {
    const last = rec.versions?.[rec.versions.length - 1];
    const n = last?.tally || tally(last);
    return { id: rec.id, savedAt: rec.savedAt, idea: rec.input?.idea || "", tool: rec.input?.tool || "", duration: rec.input?.duration || "", versions: rec.versions?.length || 0, lastPass: n.pass, lastPartial: n.partial, lastFail: n.fail, finalPrompt: last?.result?.final_prompt || "" };
  }
  const where = () => (state.sheets ? "Google Sheets" : "이 브라우저");

  async function archiveSave(auto = false) {
    if (!state.versions.length) return;
    const btn = $("#r-save");
    btn.disabled = true;
    try {
      await archiveCall("save", { record: record() });
      $("#r-saved").textContent = `${auto ? "자동 저장" : "저장됨"} · ${where()} · ${new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`;
    } catch (e) {
      $("#r-saved").textContent = `저장 실패: ${e.message}`;
    } finally { btn.disabled = false; }
  }
  $("#r-save").addEventListener("click", () => archiveSave(false));

  async function renderArchive() {
    $("#a-where").textContent = state.sheets
      ? "Google Sheets에 저장된 작업이에요. 시트를 열면 버전별 검증 결과도 표로 볼 수 있어요."
      : "Google Sheets가 연결되지 않아 이 브라우저에 저장된 작업만 보여요. 연결 방법은 README의 'Google Sheets 아카이브'를 참고하세요.";
    $("#a-list").innerHTML = `<p class="empty">불러오는 중…</p>`;
    try {
      const { items = [] } = await archiveCall("list");
      const name = (id) => tools[id]?.label || id || "도구 미정";
      $("#a-list").innerHTML = items.length ? items.map((it) => `
        <button class="acard" type="button" data-id="${esc(it.id)}">
          <b>${esc(it.idea)}</b>
          <div class="meta"><span>${esc(name(it.tool))}</span>${it.duration ? `<span>${esc(it.duration)}초</span>` : ""}<span>v${esc(it.versions)}</span>${+it.lastPass || +it.lastPartial || +it.lastFail ? `<span class="pass">Pass ${esc(it.lastPass)} · Partial ${esc(it.lastPartial)} · Fail ${esc(it.lastFail)}</span>` : ""}</div>
          <p>${esc(it.finalPrompt)}</p>
          <time>${esc(new Date(it.savedAt).toLocaleString("ko-KR"))}</time>
        </button>`).join("") : `<p class="empty">아직 저장된 작업이 없어요. 결과 화면에서 Save to archive를 누르거나, 새 버전이 만들어지면 자동으로 저장돼요.</p>`;
    } catch (e) { $("#a-list").innerHTML = `<p class="empty">불러오지 못했어요: ${esc(e.message)}</p>`; }
  }
  $("#a-refresh").addEventListener("click", renderArchive);
  $("#a-list").addEventListener("click", async (e) => {
    const b = e.target.closest(".acard"); if (!b) return;
    try {
      const { record: rec } = await archiveCall("get", { id: b.dataset.id });
      if (!rec) throw new Error("기록을 찾지 못했어요.");
      Object.assign(state, { sid: rec.id, input: rec.input, versions: rec.versions.map(({ tally, ...v }) => ({ ...v, result: normalize(v.result) })), cur: rec.versions.length - 1, example: false });
      fillForm(state.input); save(); banner("");
      $("#r-saved").textContent = `불러옴 · ${where()}`;
      enable("result", "verify"); show("result"); renderResult();
    } catch (err) { banner(`오류: ${esc(err.message)}`); }
  });

  /* ---------- 디자인 토큰 화면 ---------- */
  function renderTokens() {
    const T = window.PD_TOKENS || [];
    const g = (name) => T.filter((t) => t.group === name);
    const label = (t) => `<code>${esc(t.name)}</code><small>${esc(t.value)}${t.description ? " · " + esc(t.description) : ""}</small>`;
    const sizes = T.filter((t) => t.name.startsWith("--font-size"));
    $("#t-body").innerHTML = `
      <div class="tgroup"><h2>Color</h2><div class="swatches">${g("color").map((t) => `<div class="sw"><i style="background:var(${t.name})"></i><div>${label(t)}</div></div>`).join("")}</div></div>
      <div class="tgroup"><h2>Type</h2><div class="trows">${sizes.map((t) => `<div class="trow"><div>${label(t)}</div><span style="font-size:var(${t.name})">머릿속 장면을 영상 언어로 · Direct your scene</span></div>`).join("")}</div></div>
      <div class="tgroup"><h2>Radius</h2><div class="trows">${g("radius").map((t) => `<div class="trow"><div>${label(t)}</div><span class="tbox" style="border-radius:var(${t.name})"></span></div>`).join("")}</div></div>
      <div class="tgroup"><h2>Space</h2><div class="trows">${g("space").map((t) => `<div class="trow"><div>${label(t)}</div><span class="tbar" style="width:var(${t.name})"></span></div>`).join("")}</div></div>
      <div class="tgroup"><h2>Size · Motion · Font</h2><div class="trows">${[...g("size"), ...g("motion"), ...T.filter((t) => t.name.startsWith("--font-family") || t.name.startsWith("--font-weight"))].map((t) => `<div class="trow"><div>${label(t)}</div><span></span></div>`).join("")}</div></div>`;
  }

  /* ---------- 시작 페이지 ---------- */
  $("#brand").addEventListener("click", () => { banner(""); show("home"); });
  $("#h-start").addEventListener("click", () => { show("brief"); $("#f-idea").focus(); });
  $("#h-example").addEventListener("click", () => $("#example").click());
  $("#h-resume").addEventListener("click", () => {
    if (state.example) banner("예시 데이터를 보고 있어요. 실제 AI 실행 결과가 아니에요.");
    show("result");
  });

  /* ---------- 시작 ---------- */
  const saved = load();
  if (saved?.versions?.length) {
    Object.assign(state, saved);
    fillForm(state.input);
    renderResult();
    enable("result", "verify");
  }
  show("home");
  detect();
}
