# 프로젝트 작업 규칙

Vanilla JavaScript + Vite 프로젝트입니다. GitHub에 업로드한 뒤 Netlify와 연동하여 배포합니다.
코드 작업 전에 반드시 이 규칙을 확인하세요.

## 작업 규칙

1. HTML, CSS, JavaScript 코드는 각각 분리된 파일로 작성한다.
2. `index.html`은 프로젝트 루트에, 애플리케이션의 CSS와 JavaScript 파일은 `src` 폴더에 둔다. `vite.config.js` 등 설정 파일은 프로젝트 루트에 둔다.
3. JavaScript는 모듈 방식(`<script type="module">`)으로 연결하고, CSS는 각 페이지의 JavaScript 진입 파일(`src/pages/*.js`)에서 import하여 Vite 빌드에 포함되도록 한다.
4. 외부 JavaScript 라이브러리는 `npm install`로 설치하고 import하여 사용한다. CDN 방식은 사용하지 않는다.
5. 기존 파일과 설정이 있다면 먼저 확인하고 필요한 부분만 수정한다.

## 설계 문서

앱 "그림친구 감상노트"의 설계도는 `docs/`에 있습니다. 작업 전에 읽으세요.
- `docs/결정사항.md` — 검토 후 정한 내용. **다른 설계 문서와 다르면 이 문서가 우선**
- `docs/기능명세.md`, `docs/데이터구조.md`, `docs/루미_프롬프트.md`, `docs/firestore.rules`, `docs/functions-reference/`

## 빌드 및 배포

- 개발 서버
  - 화면만: `npm run dev` (서버 함수 /api/* 없음)
  - 서버 함수까지: `npx netlify dev` → http://localhost:8888 (`npm run dev`가 켜져 있으면 먼저 끄기)
- 빌드: `npm run build` → 결과물은 `dist` 폴더 (`dist`는 `.gitignore`에 포함)
- Netlify 설정은 `netlify.toml` (Build command `npm run build`, Publish `dist`, Functions `netlify/functions`)
- 서버 함수: `netlify/functions/*.mjs`, 공통 코드 `netlify/lib/*.mjs`
- OpenAI 호출은 `netlify/lib/openai.mjs`의 `createStructured`/`isFlagged`만 씀 (Responses API + json_schema strict, store:false, 거절·미완성 확인). `OPENAI_API_KEY`/`OPENAI_MODEL`이 없으면 루미는 "연습 모드"(예비 질문)
- 환경 변수: `.env.local` (GitHub에 올리지 않음). 이름 목록은 `.env.example`
- **firebase-admin은 13.x로 고정**: 14.x는 ESM 전용 jose를 require()로 불러와서, require(esm)를 끈 Netlify(AWS Lambda)에서 함수가 시작되지 않음
- 비밀 키 파일(`service-account.json`)은 절대 커밋하지 않음. 값은 `node scripts/env-from-service-account.mjs`로 `.env.local`에 옮김
