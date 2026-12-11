// netlify/functions/lumi-chat.mjs
// 루미와 대화. 대화 기록은 이 함수만 저장함 (학생 브라우저는 읽기만).
// 요청: POST /api/lumi-chat  (Authorization: Bearer <학생 ID 토큰>)
//   { sessionId, phase: "first" | "connect" }               → 대화 시작 (루미 첫 말)
//   { sessionId, phase: "first" | "connect", message: "..." } → 학생 말 보내기
// 응답: { reply, turn, readyToWrite, done, practice }
// 필요한 환경 변수: OPENAI_API_KEY, OPENAI_MODEL (수업에서 쓴 경량 모델)
//   → 둘 중 하나라도 없으면 "연습 모드": AI 없이 정해진 질문(예비 질문)을 차례로 돌려줌
//
// [참고 코드에서 고친 점]
// - OpenAI 클라이언트를 파일을 불러올 때 만들어서, 키가 없으면 함수가 아예 시작되지 않았음 → 필요할 때 만듦 + 연습 모드
// - sessionId를 검사 없이 문서 경로에 넣었음("a/b" 같은 값이면 500) → 형식 검사
// - AI가 실패해 예비 질문으로 답할 때, 마지막 대화(maxTurns)에도 질문을 던졌음 → 마무리 문장으로
// - OpenAI 호출은 netlify/lib/openai.mjs (거절·미완성 확인, store:false, 출력 상한)

import { db, FieldValue, handler, HttpError, requireStudent } from '../lib/admin.mjs';
import { aiEnabled, createStructured, isFlagged } from '../lib/openai.mjs';
import {
  OPENING, CONNECT_OPENING, MODERATION_REPLY, LUMI_SCHEMA, CLOSING, STAGE_ORDER,
  buildLumiSystem, isSafeReply, pickFallback,
} from '../lib/prompts.mjs';

const MAX_MESSAGE = 200;
const MIN_PINS = 3;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export default handler(async (req, body) => {
  const user = await requireStudent(req);
  const { sessionId, phase } = body;
  if (!['first', 'connect'].includes(phase)) throw new HttpError(400, '알 수 없는 단계예요.');
  if (!SESSION_ID_RE.test(String(sessionId || ''))) throw new HttpError(400, '감상 기록을 찾을 수 없어요.');

  const ref = db.doc(`sessions/${sessionId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get('studentUid') !== user.uid) throw new HttpError(404, '감상 기록을 찾을 수 없어요.');
  const s = snap.data();

  const allowed = phase === 'first' ? ['looking', 'chatting'] : ['writingFinal'];
  if (!allowed.includes(s.status)) throw new HttpError(409, '지금은 루미와 이야기할 수 없는 단계예요.');

  const cls = (await db.doc(`classes/${s.classCode}`).get()).data() || {};
  const lumi = { minTurns: 3, maxTurns: 7, connectTurns: 3, ...(cls.lumi || {}) };
  const minTurns = phase === 'first' ? lumi.minTurns : 1;
  const maxTurns = phase === 'first' ? lumi.maxTurns : lumi.connectTurns;

  const chat = s.chat || [];
  const turnCount = { first: 0, connect: 0, ...(s.turnCount || {}) };
  const now = Date.now(); // 배열 안에는 serverTimestamp를 못 넣어서 숫자(ms)로 저장

  // ── 1) 대화 시작
  if (!body.message) {
    const existing = chat.find(m => m.phase === phase);
    if (existing) return { reply: existing.text, turn: turnCount[phase], readyToWrite: !!s.readyToWrite, done: false, practice: !aiEnabled };
    if (phase === 'first' && (s.pins || []).filter(p => p.memo).length < MIN_PINS) {
      throw new HttpError(400, `단서 핀을 ${MIN_PINS}개 이상 꽂아 주세요.`);
    }
    const text = phase === 'first' ? OPENING : CONNECT_OPENING;
    const update = {
      chat: [...chat, { role: 'lumi', text, phase, at: now }],
      turnCount,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (phase === 'first') { update.status = 'chatting'; update['timing.chattingAt'] = FieldValue.serverTimestamp(); }
    await ref.update(update);
    return { reply: text, turn: 0, readyToWrite: false, done: false, practice: !aiEnabled };
  }

  // ── 2) 학생 말
  const message = String(body.message).trim().slice(0, MAX_MESSAGE);
  if (!message) throw new HttpError(400, '하고 싶은 말을 적어 주세요.');
  const turn = turnCount[phase] + 1;
  if (turn > maxTurns) throw new HttpError(429, '이제 글로 써 볼 시간이에요!');
  const done = turn >= maxTurns;

  const artwork = (await db.doc(`artworks/${s.artworkId}`).get()).data() || {};
  const grade = Number(s.gradeLevel || cls.gradeLevel || 4);
  const introKey = grade >= 5 ? 'g56' : 'g34';
  const intro = artwork.intro?.reviewed?.[introKey] ? artwork.intro?.[introKey] : '';

  let result;
  let flagged = false;

  // 예비 질문: 펠드먼 단계 순서대로 (연습 모드, AI 실패 때)
  const fallbackStage = STAGE_ORDER[Math.min(turn - 1, STAGE_ORDER.length - 1)];
  const fallbackResult = () => ({
    reply: pickFallback(fallbackStage), stage: fallbackStage, response_type: 'other',
    ready_to_write: false, needs_teacher_attention: false, fallback: true,
  });

  if (!aiEnabled) {
    result = fallbackResult();
  } else {
    // (1) 입력 거르기
    flagged = await isFlagged(message);

    if (flagged) {
      result = { reply: MODERATION_REPLY, stage: 'description', response_type: 'other', ready_to_write: false, needs_teacher_attention: true };
    } else {
      // (2) 루미 답 만들기
      const history = [...chat.filter(m => m.phase === phase), { role: 'student', text: message }]
        .slice(-14)
        .map(m => ({ role: m.role === 'lumi' ? 'assistant' : 'user', content: m.text }));
      const instructions = buildLumiSystem({
        grade, phase, aiContext: artwork.aiContext, pins: s.pins, intro, turn, minTurns, maxTurns,
      });
      try {
        result = await createStructured({
          instructions,
          input: history,
          name: 'lumi_reply',
          schema: LUMI_SCHEMA,
          maxOutputTokens: 1000, // 추론 모델은 생각하는 토큰도 여기에 포함됨
          timeout: 20_000,
        });
        if (!isSafeReply(result.reply, { phase, title: artwork.title, titleKo: artwork.titleKo, titleOriginal: artwork.titleOriginal, artist: artwork.artist })) {
          result.reply = pickFallback(result.stage);
          result.fallback = true;
        }
      } catch (e) {
        console.error('OpenAI 실패', e);
        result = fallbackResult();
      }
    }
  }

  // 마지막 대화인데 예비 질문으로 답하게 됐으면 질문 대신 마무리
  if (done && result.fallback && !flagged) result.reply = CLOSING;

  const readyToWrite = phase === 'first' ? (done || (turn >= minTurns && !!result.ready_to_write)) : !!s.readyToWrite;

  // (3) 저장 – 그 사이 다른 말이 저장됐으면(두 번 누름) 거절
  await db.runTransaction(async tx => {
    const fresh = await tx.get(ref);
    if ((fresh.get(`turnCount.${phase}`) || 0) !== turnCount[phase]) throw new HttpError(409, '조금 천천히 보내 줘요.');
    tx.update(ref, {
      chat: [
        ...(fresh.get('chat') || []),
        { role: 'student', text: message, phase, at: now, flagged },
        {
          role: 'lumi', text: result.reply, phase, at: Date.now(),
          stage: result.stage, responseType: result.response_type, fallback: !!result.fallback,
        },
      ],
      [`turnCount.${phase}`]: turn,
      readyToWrite,
      ...(flagged || result.needs_teacher_attention ? { flagged: true } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  return { reply: result.reply, turn, readyToWrite, done, practice: !aiEnabled };
});

export const config = { path: '/api/lumi-chat' };
