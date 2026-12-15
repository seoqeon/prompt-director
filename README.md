# PROMPT DIRECTOR v2

영상 아이디어를 영상 생성 AI가 이해할 수 있는 영어 프롬프트로 구조화하는 웹앱입니다.
지난 과제(PROMPT DIRECTOR 프롬프트 설계)의 지침·스킬·출력 형식을 그대로 실행하는 앱으로 만들고, 받은 피드백을 기능으로 반영했습니다.

## 활용 요소

| 요소 | 사용한 곳 |
|---|---|
| **API** | Google Gemini API: 되묻기, 장면 설계, 검증 기반 수정 3개 스킬 실행 (서버 함수 경유, 키는 서버 환경변수에만 저장) |
| **데이터베이스** | Google Sheets: 작업(Sessions)과 버전별 검증 결과(Versions)를 시트 두 개에 저장 |
| **앱스크립트** | `apps-script/Code.gs`: 시트를 읽고 쓰는 웹 앱 API (저장·목록·불러오기, 토큰 인증, 동시 저장 잠금) |
| **디자인 토큰** | `tokens/tokens.json` (W3C DTCG 형식) → `public/tokens.css` 자동 생성. 앱 안 **Tokens** 화면에서 전체 확인 |

## 핵심 흐름

1. **Brief**: 영상 설명, 사용할 도구, 길이, 화면 비율, 꼭 넣을 것, 뺄 것을 입력합니다.
2. **Clarify**: 결과를 크게 바꾸는 정보(인물, 핵심 행동, 카메라 고정 여부 등)가 빠졌으면 질문 최대 3개를 선택지 버튼으로 보여줍니다.
3. **Design**: 과제에서 정한 5단계로 출력합니다.
   - User-specified(아이보리) / AI-filled(앰버, 보완 이유 포함)
   - Timeline: 행동·카메라 타임라인. 길이 초과, 1.5초 미만 구간, 과밀 구성을 경고합니다.
   - Conflict check와 자체 점검 5항목
   - Final Prompt, Negative Prompt(도구가 지원할 때만), 시작·끝 프레임 이미지 프롬프트
4. **Verify**: 실제로 생성한 영상을 체크리스트로 평가하면, 실패·일부 항목만 고친 v2, v3를 만들고 Final Prompt를 단어 단위로 비교합니다.
5. **Archive**: 새 버전이 생길 때마다 자동 저장됩니다. 저장된 작업을 다시 불러와 이어서 검증할 수 있습니다.

### AI 작업 진행 표시
Gemini가 응답하는 동안 각 스킬 프롬프트에 적힌 작업 순서를 단계별로 보여줍니다. 장면 설계는 STEP 1~5, 수정은 4단계입니다. 결과는 섹션별로 차례로 나타나고, 첫 버전의 Final Prompt는 타이핑되듯 표시됩니다.
모델은 한 번의 호출로 전체를 처리하므로, 단계 표시는 실시간 측정이 아니라 **예상 순서**입니다(화면에도 그렇게 적혀 있습니다). 시스템의 '동작 줄이기' 설정을 켜면 애니메이션 없이 바로 표시됩니다.

## 지난 피드백 → 반영한 기능

| 피드백 | 반영 |
|---|---|
| 지침과 스킬의 역할 분리 | `prompts.js`에 공통 지침(INSTRUCTION) 1개 + 스킬 3개(되묻기·장면 설계·검증 수정)로 분리 |
| 사용 도구·버전 명시 | 도구 선택 필수, 도구별 지원 기능을 입력 화면에 표시 |
| 시간 제어·제외 명령 지원 여부 확인 | 도구 설정이 `yes`일 때만 초 표기·Negative Prompt 사용, `unknown`은 사용 금지 |
| 충돌하는 촬영 조건 검사 | 충돌/주의 카드 + 프롬프트 내 충돌 자체 점검 |
| 사용자 지정과 AI 보완 구분 | 두 열로 나누고 색으로 구분, 보완 이유 표시 |
| 미완성 문구 제거 | 지침 9번 + 자체 점검 |
| 실제 생성 결과로 검증 | 검증 체크리스트 → 수정안 → 버전 비교 루프, 결과는 Sheets에 기록 |

## 환경변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `GEMINI_API_KEY` | AI 실행에 필요 | [Google AI Studio](https://aistudio.google.com/apikey)에서 발급 |
| `GEMINI_MODEL` | 선택 | 기본값 `gemini-flash-latest` |
| `GEMINI_FALLBACK_MODELS` | 선택 | 기본 모델이 혼잡(503·429)할 때 넘어갈 모델, 쉼표로 구분. 기본값 `gemini-flash-lite-latest` |
| `SHEETS_URL` | 아카이브에 필요 | Apps Script 웹 앱 URL (`…/exec`) |
| `SHEETS_TOKEN` | 아카이브에 필요 | Apps Script `setup` 실행 로그에 나온 값 |

**Gemini가 혼잡할 때:** 같은 모델로 한 번 더 시도하고, 그래도 안 되면 대체 모델로 처리합니다. 대체 모델을 쓰면 화면에 알려줍니다. 모두 실패하면 **다시 시도 / 복사 모드로 진행** 중에서 고를 수 있어서, 작업이 끊기지 않습니다.

키와 토큰은 서버에만 둡니다. 브라우저 코드나 화면에는 나오지 않습니다.
- `GEMINI_API_KEY`가 없으면: **Copy mode**로 동작합니다. 프롬프트를 복사해 다른 AI에 붙여넣고 답을 가져오는 방식입니다.
- `SHEETS_URL`이 없으면: 아카이브를 **이 브라우저**에만 저장합니다.

## 실행 방법 (내 컴퓨터)

필요한 것: Node.js 18 이상. 외부 패키지는 없습니다.

```bash
# macOS / Linux
GEMINI_API_KEY=키 SHEETS_URL=웹앱URL SHEETS_TOKEN=토큰 node server.mjs

# Windows PowerShell
$env:GEMINI_API_KEY="키"; $env:SHEETS_URL="웹앱URL"; $env:SHEETS_TOKEN="토큰"; node server.mjs
```

브라우저에서 `http://localhost:8888`을 엽니다. 오른쪽 위에 **Gemini · 모델명 | Sheets**가 보이면 둘 다 연결된 것입니다.

## Google Sheets 아카이브 설정

1. 새 Google 스프레드시트를 만들고 이름을 정합니다(예: PROMPT DIRECTOR Archive).
2. **확장 프로그램 → Apps Script**를 엽니다.
3. `apps-script/Code.gs` 내용을 전부 붙여넣고 저장합니다.
4. 위쪽 함수 선택에서 **setup**을 고르고 **실행**합니다. 처음에는 권한 허용 창이 뜹니다. 본인 계정으로 허용하세요.
5. 아래 **실행 로그**에 나온 `SHEETS_TOKEN = …` 값을 복사합니다. 스프레드시트에 `Sessions`, `Versions` 시트가 생긴 것도 확인하세요.
6. **배포 → 새 배포 → 유형 선택(톱니바퀴) → 웹 앱**을 고르고 아래처럼 설정한 뒤 **배포**합니다.
   - 실행 사용자: **나**
   - 액세스 권한: **모든 사용자**
7. 나온 **웹 앱 URL**(`https://script.google.com/macros/s/…/exec`)이 `SHEETS_URL`입니다.
8. `SHEETS_URL`과 `SHEETS_TOKEN`을 Netlify 환경변수(또는 위 실행 명령)에 넣습니다.

> 액세스 권한이 '모든 사용자'여도 토큰이 맞지 않는 요청은 거절됩니다. 토큰은 Netlify 서버 함수만 알고 있습니다.
> `Code.gs`를 고친 뒤에는 **배포 → 배포 관리 → 수정 → 새 버전**으로 다시 배포해야 반영됩니다.

## Netlify 배포

Netlify의 드래그 앤 드롭 배포에서는 서버 함수가 동작하지 않으므로 **GitHub 연결**로 배포합니다.

1. 이 폴더의 내용을 GitHub 저장소에 올립니다.
2. Netlify → **Add new project → Import an existing project → GitHub** → 저장소 선택 → **Deploy**. 설정은 `netlify.toml`에 들어 있습니다.
3. **Project configuration → Environment variables**에 위 환경변수 4개를 추가합니다.
4. **Deploys → Trigger deploy → Clear cache and deploy**로 다시 배포합니다.

## 디자인 토큰

- 원본은 `tokens/tokens.json`입니다. 색 13개, 글자 크기 6개, 굵기 5개, 모서리 7개, 간격 8개, 크기 2개, 움직임 4개, 글꼴 1개로 총 46개입니다.
- `npm run tokens`를 실행하면 `public/tokens.css`(CSS 변수)와 `public/tokens.js`(Tokens 화면용)가 다시 만들어집니다.
- `style.css`에는 색·모서리·글자 크기를 직접 쓰지 않고 토큰 변수만 씁니다.

## 폴더 구조

```
public/
  index.html     화면
  tokens.css     ★ 디자인 토큰 (자동 생성)
  tokens.js      Tokens 화면용 토큰 목록 (자동 생성)
  style.css      토큰만 사용하는 스타일
  prompts.js     ★ 공통 지침 + 스킬 3개 + 도구 설정 (서버와 복사 모드가 같이 사용)
  app.js         화면 동작, 작업 진행 표시, 타임라인, 검증, 아카이브
  example.js     예시 데이터 (고정, 실제 AI 결과 아님)
tokens/tokens.json               디자인 토큰 원본 (DTCG)
apps-script/Code.gs              Google Sheets 아카이브 웹 앱
netlify/functions/director.mjs   Gemini 호출 + Sheets 중계 서버 함수
server.mjs                       로컬 실행 서버 (같은 함수를 사용)
scripts/                         토큰 생성, 미리보기 한 파일 만들기
tests/                           자동 테스트 (npm test)
docs/                            작업 이력, Iterate 실험 절차
```

## 도구 설정 (`public/prompts.js`의 TOOLS)

도구별 기능은 자주 바뀌므로 **제출 전에 직접 확인하고 고쳐야 하는 설정**입니다. `yes`는 사용, `no`와 `unknown`은 사용 금지입니다.

| 도구 | 제외 명령 | 끝 프레임 | 초 단위 제어 |
|---|---|---|---|
| 범용 | no | no | no |
| Kling | yes | yes | unknown |
| Google Veo | yes | yes | unknown |
| Runway | no | unknown | unknown |
| Sora | no | no | unknown |

Artlist는 여러 모델(Kling, Veo 등)을 고르는 플랫폼입니다. Artlist에서 고른 모델에 맞춰 선택하세요. Negative Prompt는 Artlist 화면에 입력칸이 있을 때만 쓸 수 있습니다.

## 테스트

```bash
npm test   # 자동 테스트 17개: 프롬프트 생성, Gemini 서버 함수(재시도·대체 모델 포함), Sheets 중계, Apps Script 모의 실행
```

브라우저 흐름 테스트 결과는 `docs/작업이력.md`에 있습니다. 복사 모드, Gemini 모드(응답 모의), 아카이브, 토큰 화면, 동작 줄이기 설정, 모바일 375px를 확인했습니다.

## 한계

- 이미지·영상을 직접 생성하지 않습니다. 시작·끝 프레임은 텍스트 프롬프트만 제공합니다.
- 검증은 사용자가 영상을 보고 직접 평가하는 방식입니다.
- 실제 Gemini 호출, 실제 Google Sheets 저장, Netlify 배포는 키와 계정을 연결한 뒤 확인해야 합니다. 작업 환경에서는 모의 응답으로 요청 형식과 오류 처리를 검증했습니다.
- Sheets 셀 하나의 글자 수 한도 때문에 한 작업의 기록이 약 4만 9천 자를 넘으면 저장되지 않습니다(버전 10개 이상일 때 해당될 수 있음).
- 도구 설정값은 직접 확인이 필요한 초기값입니다.
