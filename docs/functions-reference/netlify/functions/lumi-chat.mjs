// netlify/functions/lumi-chat.mjs
// 루미와 대화. 대화 기록은 이 함수만 저장함 (학생 브라우저는 읽기만).
// 요청: POST /api/lumi-chat  (Authorization: Bearer <학생 ID 토큰>)
//   { sessionId, phase: "first" | "connect" }               → 대화 시작 (루미 첫 말)
//   { sessionId, phase: "first" | "connect", message: "..." } → 학생 말 보내기
// 응답: { reply, turn, readyToWrite, done }
// 필요한 환경 변수: OPENAI_API_KEY, OPENAI_MODEL (수업에서 쓴 경량 모델)

import OpenAI from 'openai';
import { db, FieldValue, handler, HttpError, requireStudent } from '../lib/admin.mjs';
import {
  OPENING, CONNECT_OPENING, MODERATION_REPLY, LUMI_SCHEMA,
  buildLumiSystem, isSafeReply, pickFallback,
} from '../lib/prompts.mjs';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const MAX_MESSAGE = 200;
const MIN_PINS = 3;

export default handler(async (req, body) => {
  const user = await requireStudent(req);
  const { sessionId, phase } = body;
  if (!['first', 'connect'].includes(phase)) throw new HttpError(400, '알 수 없는 단계예요.');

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
    if (existing) return { reply: existing.text, turn: turnCount[phase], readyToWrite: !!s.readyToWrite, done: false };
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
    return { reply: text, turn: 0, readyToWrite: false, done: false };
  }

  // ── 2) 학생 말
  const message = String(body.message).trim().slice(0, MAX_MESSAGE);
  if (!message) throw new HttpError(400, '하고 싶은 말을 적어 주세요.');
  const turn = turnCount[phase] + 1;
  if (turn > maxTurns) throw new HttpError(429, '이제 글로 써 볼 시간이에요!');

  const artwork = (await db.doc(`artworks/${s.artworkId}`).get()).data() || {};
  const grade = Number(s.gradeLevel || cls.gradeLevel || 4);
  const intro = grade >= 5 ? artwork.intro?.g56 : artwork.intro?.g34;

  let result;
  let flagged = false;

  // (1) 입력 거르기
  try {
    const mod = await openai.moderations.create({ model: 'omni-moderation-latest', input: message });
    flagged = !!mod.results?.[0]?.flagged;
  } catch (e) {
    console.error('moderation 실패', e);
  }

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
      const r = await openai.responses.create(
        {
          model: process.env.OPENAI_MODEL,
          instructions,
          input: history,
          text: { format: { type: 'json_schema', name: 'lumi_reply', strict: true, schema: LUMI_SCHEMA } },
        },
        { timeout: 20_000, maxRetries: 1 },
      );
      result = JSON.parse(r.output_text);
      if (!isSafeReply(result.reply, { phase, title: artwork.title, artist: artwork.artist })) {
        result.reply = pickFallback(result.stage);
        result.fallback = true;
      }
    } catch (e) {
      console.error('OpenAI 실패', e);
      result = { reply: pickFallback('description'), stage: 'description', response_type: 'other', ready_to_write: false, needs_teacher_attention: false, fallback: true };
    }
  }

  const done = turn >= maxTurns;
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

  return { reply: result.reply, turn, readyToWrite, done };
});

export const config = { path: '/api/lumi-chat' };
