// netlify/functions/intro-draft.mjs
// 교사 전용: 작품 소개 글 초안(3~4학년용, 5~6학년용) 만들기
// 요청: POST /api/intro-draft  (Authorization: Bearer <교사 ID 토큰>)
//   { artwork: { title, artist, year, collection, sourceUrl, aiContext } }
// 응답: { g34, g56, check_list }  → 화면에서 교사가 고친 뒤 "검수 완료"를 눌러야 학생에게 보임
// ※ 여기서는 저장하지 않음. 저장은 교사 화면(Firestore)에서.
//
// [참고 코드에서 고친 점]
// - artworkId로 저장된 작품을 읽었음 → 아직 저장하지 않은 새 작품에서도 초안을 만들 수 있게 폼의 값을 받음
// - 글자 수 제한 없이 입력을 AI에 보냈음 → 칸마다 길이 제한
// - OpenAI 호출은 netlify/lib/openai.mjs (거절·미완성 확인, store:false, 출력 상한)

import { handler, HttpError, requireTeacher } from '../lib/admin.mjs';
import { aiEnabled, createStructured } from '../lib/openai.mjs';
import { INTRO_SYSTEM, INTRO_SCHEMA } from '../lib/prompts.mjs';

const clip = (v, n) => String(v ?? '').trim().slice(0, n);

export default handler(async (req, body) => {
  await requireTeacher(req);
  if (!aiEnabled) throw new HttpError(503, 'AI 키(OPENAI_API_KEY, OPENAI_MODEL)가 설정되지 않아 초안을 만들 수 없어요.');

  const a = body.artwork || {};
  const title = clip(a.title, 60);
  const artist = clip(a.artist, 40);
  if (!title || !artist) throw new HttpError(400, '제목과 작가를 먼저 넣어 주세요.');

  const input = [
    `제목: ${title}`,
    `작가: ${artist}`,
    `연도: ${clip(a.year, 30)}`,
    `소장처: ${clip(a.collection, 60)}`,
    `원문 링크: ${clip(a.sourceUrl, 300)}`,
    `교사 메모(그림에 보이는 것): ${clip(a.aiContext, 600)}`,
  ].join('\n');

  try {
    return await createStructured({
      instructions: INTRO_SYSTEM,
      input,
      name: 'intro_draft',
      schema: INTRO_SCHEMA,
      maxOutputTokens: 3000,
      timeout: 25_000,
    });
  } catch (e) {
    console.error('intro-draft 실패', e);
    throw new HttpError(502, 'AI가 초안을 만들지 못했어요. 잠시 뒤 다시 눌러 주세요.');
  }
});

export const config = { path: '/api/intro-draft' };
