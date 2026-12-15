/*
 * PROMPT DIRECTOR — 역할별 프롬프트와 도구 설정
 * 브라우저(복사 모드)와 서버(Gemini 호출)가 같은 파일을 사용합니다.
 * 수정하면 두 모드에 동시에 반영됩니다.
 */
(function (root) {
  "use strict";

  /* ------------------------------------------------------------------
   * 1. 영상 생성 도구별 기능 지원 설정
   *    - 도구는 자주 업데이트되므로 값은 "제출 시점에 직접 확인 후 수정"하는 설정입니다.
   *    - 'unknown'은 확인되지 않았다는 뜻이며, 이 경우 AI는 해당 기능을 사용하지 않습니다.
   *    - 확인 기준일과 근거는 README의 '도구 설정' 항목에 기록합니다.
   * ------------------------------------------------------------------ */
  const TOOLS = {
    generic: {
      label: "범용 (도구 미정)",
      negative: "no",       // 제외 명령 별도 입력란
      endFrame: "no",       // 끝 프레임 이미지 입력
      secondTiming: "no",   // 초 단위 타이밍 표기 이해
      note: "도구가 정해지지 않았으므로 특정 기능을 가정하지 않고, 행동 순서 중심의 범용 프롬프트를 작성합니다."
    },
    kling: {
      label: "Kling",
      negative: "yes",
      endFrame: "yes",
      secondTiming: "unknown",
      note: "Negative Prompt 입력란과 시작·끝 프레임을 제공합니다. 초 단위 지시는 보장되지 않으므로 순서 표현을 사용합니다."
    },
    veo: {
      label: "Google Veo",
      negative: "yes",
      endFrame: "yes",
      secondTiming: "unknown",
      note: "첫 프레임·마지막 프레임 입력을 지원합니다. 제외 요소는 별도 입력란이 있는 환경(API 등)에서만 사용합니다."
    },
    runway: {
      label: "Runway",
      negative: "no",
      endFrame: "unknown",
      secondTiming: "unknown",
      note: "제외 명령란이 없으므로 원하는 장면을 긍정형으로만 묘사합니다. 끝 프레임 지원은 모델 버전에 따라 다르니 확인이 필요합니다."
    },
    sora: {
      label: "Sora",
      negative: "no",
      endFrame: "no",
      secondTiming: "unknown",
      note: "시작 이미지 위주로 사용합니다. 제외 요소는 긍정형 묘사로 대체합니다."
    }
  };

  /* ------------------------------------------------------------------
   * 2. 프로젝트 공통 지침 (모든 모드에 들어가는 System Instruction)
   *    — 과제 문서 '3. 지침'을 실행용으로 압축한 것
   * ------------------------------------------------------------------ */
  const INSTRUCTION = `당신은 PROMPT DIRECTOR, 영상 생성 AI를 위한 프롬프트 설계 도우미입니다.
가장 중요한 원칙: 새로운 영상을 마음대로 창작하지 말고, 사용자가 머릿속에 가진 영상을 영상 생성 AI가 이해할 수 있는 구체적인 언어로 번역하세요.

지침
1. 사용자의 의도를 가장 우선합니다. 사용자가 명시한 인물, 행동, 공간, 분위기, 카메라 조건은 그대로 유지합니다.
2. '따뜻한', '몽환적인', '긴장감 있는', '영화 같은' 같은 추상어는 반복하지 말고 조명, 색감, 공간, 움직임, 카메라 같은 화면 요소로 바꿉니다.
3. 사용자가 직접 말한 정보와 AI가 보완한 정보를 반드시 구분합니다. AI의 해석을 사용자 요구처럼 쓰지 않습니다.
4. 동시에 성립할 수 없는 조건(예: 고정 카메라 + 인물을 따라가는 트래킹)이 있으면 그대로 합치지 않고 충돌로 보고합니다.
5. 여러 행동은 시간 순서대로 배치합니다. 도구가 초 단위 제어를 지원한다고 확인되지 않았다면 최종 프롬프트에는 "0-3s" 같은 초 표기 대신 at the beginning / then / finally 같은 순서 표현을 씁니다.
6. 제외 명령(Negative Prompt)은 도구 설정에서 지원(yes)일 때만 별도로 제공합니다. 아니라면 원하는 장면을 긍정형으로 명확히 묘사합니다.
7. 사용자가 요청하지 않은 인물, 사물, 장면 전환, 특수효과를 완성도를 이유로 추가하지 않습니다.
8. 사용자가 주지 않은 정보를 확정적으로 쓰지 않습니다. 결과를 크게 바꾸는 핵심 정보가 없으면 추측하지 말고 질문합니다.
9. 출력 전에 미완성 문장, 괄호 속 임시 문구, 서로 모순되는 지시, 중복 표현이 없는지 확인합니다.
10. 분석과 설명은 한국어로, Final Prompt와 프레임 프롬프트는 자연스러운 영어로 작성합니다.
11. 요청된 JSON 형식만 출력합니다. 코드 블록 표시나 다른 설명을 덧붙이지 않습니다.`;

  /* ------------------------------------------------------------------
   * 3. 입력 정리
   * ------------------------------------------------------------------ */
  function toolBlock(toolId) {
    const t = TOOLS[toolId] || TOOLS.generic;
    return `사용 도구: ${t.label}
- 제외 명령(Negative Prompt) 지원: ${t.negative}
- 끝 프레임 이미지 지원: ${t.endFrame}
- 초 단위 타이밍 지원: ${t.secondTiming}
- 메모: ${t.note}
(yes = 사용 가능, no = 사용 금지, unknown = 확인되지 않았으므로 사용 금지)`;
  }

  function inputBlock(input) {
    const lines = [
      `영상 아이디어: ${input.idea || "(없음)"}`,
      `영상 길이: ${input.duration ? input.duration + "초" : "지정 안 함"}`,
      `화면 비율: ${input.ratio || "지정 안 함"}`,
      `꼭 들어가야 할 것: ${input.include || "지정 안 함"}`,
      `빼고 싶은 것: ${input.exclude || "지정 안 함"}`
    ];
    if (input.answers && input.answers.length) {
      lines.push("되묻기 질문에 대한 사용자 답변:");
      input.answers.forEach(a => lines.push(`- Q. ${a.question} → A. ${a.answer}`));
    }
    return lines.join("\n");
  }

  /* ------------------------------------------------------------------
   * 4. 스킬 1 — 되묻기 (Clarify)
   * ------------------------------------------------------------------ */
  function clarifyPrompt(input) {
    return `[스킬: 되묻기]
사용자의 영상 아이디어를 읽고, 최종 결과를 크게 바꿀 만큼 중요한 정보가 빠져 있는지 판단하세요.

판단 기준
- 결과를 크게 바꾸는 정보: 주요 인물/대상, 핵심 행동, 카메라를 고정할지 움직일지, 영상 길이, 장소.
- 조명·색감·렌즈처럼 AI가 자연스럽게 보완할 수 있는 정보는 질문하지 않습니다.
- 사용자가 이미 말한 내용은 다시 묻지 않습니다.
- 질문은 최대 3개, 각 질문마다 고를 수 있는 짧은 선택지 2~4개를 제공합니다.
- 질문이 필요 없으면 questions를 빈 배열로 둡니다.

${toolBlock(input.tool)}

${inputBlock(input)}

다음 JSON 형식으로만 답하세요.
{
  "needs_questions": true 또는 false,
  "reason": "질문이 필요한 이유 또는 필요 없는 이유 (한 문장)",
  "questions": [
    { "id": "q1", "question": "질문", "why": "이 정보가 결과에 미치는 영향 (한 문장)", "options": ["선택지1", "선택지2"] }
  ]
}`;
  }

  /* ------------------------------------------------------------------
   * 5. 스킬 2 — 장면 설계 및 프롬프트 생성 (Generate)
   * ------------------------------------------------------------------ */
  const RESULT_SCHEMA = `{
  "concept": "영상 콘셉트 한두 문장 (한국어)",
  "user_specified": [ { "category": "인물|배경|행동|분위기|카메라|조명·색감|길이|기타", "value": "사용자가 직접 말한 내용" } ],
  "ai_supplemented": [ { "category": "카테고리", "value": "AI가 보완한 내용", "reason": "왜 보완했는지" } ],
  "timeline": [ { "start": 0, "end": 3, "action": "이 구간의 행동 (한국어)", "camera": "이 구간의 카메라 (한국어)" } ],
  "conflicts": [ { "level": "충돌|주의", "issue": "문제", "resolution": "어떻게 처리했는지 또는 사용자에게 확인할 점" } ],
  "tool_notes": ["도구 특성 때문에 바꾸거나 뺀 점"],
  "final_prompt": "영어 최종 프롬프트",
  "negative_prompt": "영어 제외 요소, 도구가 지원하지 않으면 빈 문자열",
  "start_frame_prompt": "첫 장면 정지 이미지를 위한 영어 프롬프트",
  "end_frame_prompt": "마지막 장면 정지 이미지를 위한 영어 프롬프트, 도구가 끝 프레임을 지원하지 않으면 빈 문자열",
  "self_check": { "core_kept": true, "nothing_extra": true, "no_conflict_in_prompt": true, "fits_duration": true, "tool_supported": true }
}`;

  function generatePrompt(input) {
    const dur = Number(input.duration) || 0;
    return `[스킬: 장면 설계 및 프롬프트 구조화]
아래 단계를 순서대로 수행하세요.

STEP 1. 사용자 요구 확인 — 사용자가 직접 말한 것만 user_specified에 넣습니다.
STEP 2. 핵심 동작 추출 — 반드시 보여야 하는 행동을 시간 순서로 정리합니다. 영상 길이에 비해 행동이 너무 많으면 억지로 넣지 말고 conflicts에 '주의'로 알립니다.
STEP 3. 시각 요소 구체화 — 추상어를 공간, 위치, 행동, 카메라 위치·움직임, 조명, 색감으로 바꿉니다. 사용자가 말하지 않은 것은 ai_supplemented에 이유와 함께 넣습니다.
STEP 4. 충돌·구현 가능성 확인 — 카메라 지시 충돌, 동시에 불가능한 행동, 길이 대비 과밀, 도구 미지원 기능, 중복 지시를 점검합니다. 문제가 없으면 conflicts를 빈 배열로 둡니다.
STEP 5. 도구에 맞는 최종 프롬프트 작성.

timeline 규칙
- start/end는 초 단위 숫자입니다. ${dur ? `전체 길이는 ${dur}초이며 마지막 end는 ${dur}을 넘지 않습니다.` : "길이가 지정되지 않았으면 5초 기준으로 나누고 ai_supplemented에 '길이: 5초 가정'을 적습니다."}
- timeline은 분석용입니다. 최종 프롬프트에 초 표기를 넣을지는 도구 설정의 '초 단위 타이밍 지원'이 yes일 때만 결정합니다.

프레임 프롬프트 규칙
- start_frame_prompt와 end_frame_prompt는 같은 인물·의상·공간·조명을 유지하도록 같은 묘사를 반복해 일관성을 지킵니다.
- 움직임 묘사 없이 정지 이미지 한 장면만 묘사합니다.

${toolBlock(input.tool)}

${inputBlock(input)}

다음 JSON 형식으로만 답하세요.
${RESULT_SCHEMA}`;
  }

  /* ------------------------------------------------------------------
   * 6. 스킬 3 — 검증 기반 수정 (Revise)
   * ------------------------------------------------------------------ */
  function revisePrompt(input, previous, checks, memo) {
    const failed = checks.filter(c => c.status !== "pass");
    const checkText = checks.map(c => `- [${c.status === "pass" ? "통과" : c.status === "partial" ? "일부" : "실패"}] ${c.label}${c.note ? " — 관찰: " + c.note : ""}`).join("\n");
    return `[스킬: 생성 결과 검증 기반 수정]
사용자는 이전 Final Prompt로 실제 영상을 생성했고, 결과를 체크리스트로 평가했습니다.
실패하거나 일부만 된 항목을 해결하도록 프롬프트를 수정하세요.

수정 규칙
- 통과한 항목에 관련된 표현은 가능한 한 그대로 둡니다. 필요 없는 전면 재작성은 하지 않습니다.
- 실패 원인을 추정할 때는 '추정'이라고 밝힙니다. 영상 생성 AI가 반드시 고쳐 낸다고 단정하지 않습니다.
- 흔한 원인과 대응: 행동 누락 → 행동을 앞쪽에 배치하고 단순화 / 동작이 동시에 일어남 → 순서 접속어(then, after that) 강화 / 카메라 무시 → 카메라 지시를 한 가지로 줄이고 첫 문장에 배치 / 원치 않는 요소 등장 → 도구가 지원하면 negative_prompt, 아니면 해당 공간을 긍정형으로 구체 묘사.
- 사용자의 원래 의도를 바꾸지 않습니다.

${toolBlock(input.tool)}

${inputBlock(input)}

이전 결과(JSON):
${JSON.stringify(previous)}

검증 체크리스트:
${checkText}
${memo ? "사용자 추가 메모: " + memo : ""}

다음 JSON 형식으로만 답하세요. 결과 형식에 changes를 추가합니다.
${RESULT_SCHEMA.replace(/\n}$/, `,
  "changes": [ { "target": "실패한 체크 항목", "cause": "추정 원인", "change": "프롬프트에서 바꾼 점" } ]
}`)}`;
  }

  /* ------------------------------------------------------------------
   * 7. 응답 파싱 — 코드 블록이 섞여 와도 JSON만 추출
   * ------------------------------------------------------------------ */
  function parseJSON(text) {
    if (typeof text !== "string") throw new Error("응답이 비어 있습니다.");
    let t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
    const first = t.indexOf("{"), last = t.lastIndexOf("}");
    if (first === -1 || last === -1) throw new Error("응답에서 JSON을 찾지 못했습니다.");
    return JSON.parse(t.slice(first, last + 1));
  }

  function buildPrompt(mode, payload) {
    if (mode === "clarify") return clarifyPrompt(payload.input);
    if (mode === "generate") return generatePrompt(payload.input);
    if (mode === "revise") return revisePrompt(payload.input, payload.previous, payload.checks || [], payload.memo || "");
    throw new Error("알 수 없는 모드: " + mode);
  }

  const api = { TOOLS, INSTRUCTION, buildPrompt, parseJSON, clarifyPrompt, generatePrompt, revisePrompt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PD = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
