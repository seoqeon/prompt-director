/*
 * 예시 데이터 — 화면 구성을 미리 보기 위한 고정 데이터입니다.
 * 실제 AI 실행 결과가 아니며, 화면에도 '예시 데이터'로 표시됩니다.
 * 장면은 지난 과제에서 정한 Iterate 테스트 장면(카페 커피잔 → 창가 인물)입니다.
 */
window.PD_EXAMPLE = {
  input: {
    idea: "카페 테이블 위 커피잔으로 시작해서 카메라가 천천히 뒤로 빠지면 창가에 앉아 책을 읽는 사람이 화면에 들어오는 따뜻한 영상",
    tool: "kling",
    duration: "8",
    ratio: "16:9",
    include: "",
    exclude: "다른 손님, 자막",
    answers: [{ question: "창가 인물은 어떤 사람인가요?", answer: "20대 여성, 니트 차림" }]
  },
  result: {
    concept: "커피잔 클로즈업에서 천천히 물러나며, 창가에서 책을 읽는 여성이 프레임에 들어오는 조용한 오후의 카페 장면.",
    user_specified: [
      { category: "배경", value: "카페, 테이블 위 커피잔, 창가 자리" },
      { category: "인물", value: "20대 여성, 니트 차림, 책을 읽고 있음" },
      { category: "카메라", value: "커피잔에서 시작해 천천히 뒤로 빠짐" },
      { category: "분위기", value: "따뜻한 느낌" },
      { category: "길이", value: "8초" }
    ],
    ai_supplemented: [
      { category: "조명·색감", value: "오후 창가 자연광, 따뜻한 색온도, 낮은 대비", reason: "'따뜻한'을 화면 요소로 바꾸기 위해" },
      { category: "카메라", value: "눈높이보다 약간 낮은 테이블 높이에서 시작하는 달리 아웃", reason: "커피잔에서 시작한다는 조건에 맞는 높이" },
      { category: "행동", value: "인물은 페이지를 한 번 넘기는 것 외에 큰 움직임 없음", reason: "8초 안에 카메라 이동이 주인공이 되도록" }
    ],
    timeline: [
      { start: 0, end: 2, action: "김이 살짝 오르는 커피잔이 화면 중앙에 크게 보임", camera: "커피잔 클로즈업, 정지에 가깝게" },
      { start: 2, end: 6, action: "테이블과 창가가 드러나고, 창가에 앉아 책을 읽는 여성이 화면 오른쪽으로 들어옴", camera: "천천히 일정한 속도로 달리 아웃" },
      { start: 6, end: 8, action: "여성이 페이지를 넘김, 커피잔은 화면 왼쪽 앞에 남음", camera: "와이드 구도에서 멈춤" }
    ],
    conflicts: [
      { level: "주의", issue: "8초 안에 클로즈업 → 인물 등장 → 페이지 넘김까지 세 단계가 있어 마지막 동작이 잘릴 수 있음", resolution: "페이지 넘김을 짧은 동작으로 두고, 생략돼도 핵심(인물 등장)은 유지되도록 순서를 앞쪽에 배치" }
    ],
    tool_notes: [
      "초 단위 제어가 확인되지 않아 최종 프롬프트는 at first / then / finally 순서 표현으로 작성",
      "Kling의 Negative Prompt 입력란에 '다른 손님, 자막'을 별도로 제공"
    ],
    final_prompt: "A slow, steady dolly-out shot in a quiet café on a warm afternoon. At first, a close-up of a ceramic coffee cup on a wooden table, with a thin wisp of steam rising, fills the center of the frame. Then the camera smoothly pulls back at table height, revealing the window seat, where a woman in her twenties wearing a soft knit sweater sits reading a book, entering the frame from the right. Finally, the camera settles into a wide shot with the coffee cup in the left foreground as she gently turns a page. Soft natural window light, warm color temperature, low contrast, calm and intimate mood.",
    negative_prompt: "other customers, people walking by, subtitles, text overlay",
    start_frame_prompt: "Close-up of a ceramic coffee cup on a wooden café table, thin steam rising, soft warm afternoon window light, shallow depth of field, blurred window seat in the background, low contrast, 16:9.",
    end_frame_prompt: "Wide shot of a quiet café window seat, a woman in her twenties in a soft knit sweater reading a book, ceramic coffee cup on a wooden table in the left foreground, soft warm afternoon window light, low contrast, 16:9.",
    self_check: { core_kept: true, nothing_extra: true, no_conflict_in_prompt: true, fits_duration: true, tool_supported: true }
  }
};
