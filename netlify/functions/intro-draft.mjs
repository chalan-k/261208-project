// netlify/functions/intro-draft.mjs
// 교사가 직접 추가한 작품의 기본 작품 설명 만들기 → artworks/{id}.description에 바로 저장 (origin "default")
// 요청: POST /api/intro-draft  (Authorization: Bearer <교사 ID 토큰>)
//   { artworkId }  → 저장된 작품을 읽어서 만듦 (교사 화면이 작품을 저장한 직후 저절로 부름, 버튼 없음)
// 응답: { description }
// - 근거는 교사가 적은 작품 정보(제목·화가·연도·소장처)와 "보이는 것 메모"(aiContext)뿐. 모르는 사실은 쓰지 않음
// - 선생님이 고친 설명(origin "teacher")은 덮어쓰지 않음 (409)
// - 교과서 명화(presetId)는 public/presets/descriptions.json의 기본 설명을 쓰므로 여기서 만들지 않음 (400)
// 모양·정리: src/lib/description.js, 프롬프트·스키마: netlify/lib/prompts.mjs (DESCRIBE_SYSTEM_TEACHER, describeSchema)
//
// [참고 코드에서 고친 점]
// - 폼 값을 받아 초안만 돌려줬음 → 저장된 작품을 읽어 서버가 바로 저장 (교사 화면의 버튼·검수 단계 없앰)
// - 글자 수 제한 없이 입력을 AI에 보냈음 → 칸마다 길이 제한
// - OpenAI 호출은 netlify/lib/openai.mjs (거절·미완성 확인, store:false, 출력 상한)

import { db, FieldValue, handler, HttpError, requireTeacher } from '../lib/admin.mjs';
import { aiEnabled, createStructured, failureDetail } from '../lib/openai.mjs';
import { DESCRIBE_SYSTEM_TEACHER, describeSchema } from '../lib/prompts.mjs';
import { normalizeDescription, isEmptyDescription } from '../../src/lib/description.js';

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export default handler(async (req, body) => {
  const teacher = await requireTeacher(req);
  if (!aiEnabled) throw new HttpError(503, 'AI 키(OPENAI_API_KEY, OPENAI_MODEL)가 설정되지 않아 설명을 만들 수 없어요.');
  const artworkId = String(body.artworkId || '');
  if (!ID_RE.test(artworkId)) throw new HttpError(400, '작품을 찾을 수 없어요.');

  const ref = db.doc(`artworks/${artworkId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get('ownerUid') !== teacher.uid) throw new HttpError(404, '내 작품이 아니에요.');
  const a = snap.data();
  if (a.presetId) throw new HttpError(400, '교과서 명화는 기본 설명이 미리 들어 있어요.');
  if (a.description?.origin === 'teacher' && !isEmptyDescription(a.description)) {
    throw new HttpError(409, '선생님이 고친 설명이 있어서 새로 만들지 않았어요.');
  }

  const title = clip(a.titleKo || a.title, 60);
  const artist = clip(a.artist, 60);
  if (!title || !artist) throw new HttpError(400, '제목과 화가를 먼저 넣어 주세요.');
  const input = [
    '[선생님이 적은 작품 정보]',
    `제목: ${title}`,
    a.titleOriginal ? `원제목: ${clip(a.titleOriginal, 120)}` : '',
    `화가: ${artist}`,
    `연도: ${clip(a.year, 30) || '(모름)'}`,
    `소장처: ${clip(a.collection, 60) || '(모름)'}`,
    '',
    '[보이는 것 메모 (그림에 보이는 것)]',
    clip(a.aiContext, 600) || '(없음)',
  ]
    .filter((l) => l !== '')
    .join('\n');

  let raw;
  try {
    raw = await createStructured({
      instructions: DESCRIBE_SYSTEM_TEACHER,
      input,
      name: 'artwork_description',
      schema: describeSchema(1),
      maxOutputTokens: 8000, // 추론 모델은 생각하는 토큰도 여기에 포함
      timeout: 25_000,
    });
  } catch (e) {
    console.error('[intro-draft] 설명 만들기 실패', { artworkId, detail: failureDetail(e) });
    throw new HttpError(502, 'AI가 설명을 만들지 못했어요. 잠시 뒤 다시 저장해 주세요.');
  }
  const description = normalizeDescription(raw, { origin: 'default' });
  if (isEmptyDescription(description)) throw new HttpError(502, 'AI가 빈 설명을 돌려줬어요. 잠시 뒤 다시 저장해 주세요.');

  // 그 사이 선생님이 설명을 고쳤으면 덮어쓰지 않음
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get('description.origin') === 'teacher' && !isEmptyDescription(fresh.get('description'))) {
      throw new HttpError(409, '선생님이 고친 설명이 있어서 새로 만들지 않았어요.');
    }
    tx.update(ref, { description, updatedAt: FieldValue.serverTimestamp() });
  });
  return { description };
});

export const config = { path: '/api/intro-draft' };
