# 서버 함수·지표 참고 코드

안티그래비티가 만들 때 **그대로 옮기거나 참고**할 코드입니다. (문법 검사만 함, 실제 Firebase/OpenAI 연결 테스트는 단계별로 직접)

```
netlify/
  lib/admin.mjs        Firebase 관리자 SDK, 로그인 확인, 응답 도우미
  lib/pin.mjs          학생 ID, PIN 해시
  lib/prompts.mjs      루미 시스템 프롬프트, 출력 형식, 예비 질문, 소개 글 프롬프트
  functions/student-login.mjs   반 코드+번호+PIN → 맞춤 토큰   (/api/student-login)
  functions/teacher.mjs         교사 가입, 학생 일괄 생성, PIN 재발급, 잠금 풀기 (/api/teacher)
  functions/lumi-chat.mjs       루미 대화 (/api/lumi-chat)
  functions/intro-draft.mjs     소개 글 AI 초안 (/api/intro-draft)
src/lib/metrics.js     단서 수·근거 문장 수·미술 용어 수·추가된 문장
```

필요한 패키지: `npm i firebase firebase-admin openai` (개발용: `npm i -D netlify-cli`)

Netlify 환경 변수 (Functions 범위):
| 이름 | 값 |
|---|---|
| OPENAI_API_KEY | OpenAI 키 |
| OPENAI_MODEL | 수업에서 쓴 경량 모델 이름 |
| FIREBASE_PROJECT_ID | 서비스 계정 JSON의 project_id |
| FIREBASE_CLIENT_EMAIL | 서비스 계정 JSON의 client_email |
| FIREBASE_PRIVATE_KEY | 서비스 계정 JSON의 private_key (따옴표 없이 통째로) |
| TEACHER_INVITE_CODE | 동료 교사에게만 알려 줄 가입 코드 |

`VITE_FIREBASE_*` 값들은 브라우저용(Builds 범위)입니다.
