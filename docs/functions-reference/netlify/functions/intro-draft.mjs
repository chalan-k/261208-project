// netlify/functions/intro-draft.mjs
// 교사 전용: 작품 소개 글 초안(3~4학년용, 5~6학년용) 만들기
// 요청: POST /api/intro-draft { artworkId }  (Authorization: Bearer <교사 ID 토큰>)
// 응답: { g34, g56, check_list }  → 화면에서 교사가 고친 뒤 "검수 완료"를 눌러야 학생에게 보임
// ※ 여기서는 저장하지 않음. 저장은 교사 화면(Firestore)에서.

import OpenAI from 'openai';
import { db, handler, HttpError, requireTeacher } from '../lib/admin.mjs';
import { INTRO_SYSTEM, INTRO_SCHEMA } from '../lib/prompts.mjs';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export default handler(async (req, body) => {
  await requireTeacher(req);
  const snap = await db.doc(`artworks/${body.artworkId}`).get();
  if (!snap.exists) throw new HttpError(404, '작품을 찾을 수 없어요.');
  const a = snap.data();

  const input = [
    `제목: ${a.title || ''}`,
    `작가: ${a.artist || ''}`,
    `연도: ${a.year || ''}`,
    `소장처: ${a.collection || ''}`,
    `원문 링크: ${a.sourceUrl || ''}`,
    `교사 메모(그림에 보이는 것): ${a.aiContext || ''}`,
  ].join('\n');

  const r = await openai.responses.create(
    {
      model: process.env.OPENAI_MODEL,
      instructions: INTRO_SYSTEM,
      input,
      text: { format: { type: 'json_schema', name: 'intro_draft', strict: true, schema: INTRO_SCHEMA } },
    },
    { timeout: 25_000, maxRetries: 1 },
  );
  return JSON.parse(r.output_text);
});

export const config = { path: '/api/intro-draft' };
