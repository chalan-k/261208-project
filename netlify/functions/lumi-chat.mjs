// netlify/functions/lumi-chat.mjs
// 루미와 대화. 대화 기록은 이 함수만 저장함 (학생 브라우저는 읽기만).
// 요청: POST /api/lumi-chat  (Authorization: Bearer <학생 ID 토큰>)
//   { sessionId, phase: "first" | "connect" }               → 대화 시작 (루미 첫 말)
//   { sessionId, phase: "first" | "connect", message: "..." } → 학생 말 보내기
// 응답: { reply, turn, readyToWrite, done, practice }
// 필요한 환경 변수: OPENAI_API_KEY, OPENAI_MODEL (수업에서 쓴 경량 모델)
//   → 둘 중 하나라도 없으면 "연습 모드": AI 없이 정해진 질문(예비 질문)을 차례로 돌려줌
//
// 학생 말 처리 순서
//   1) 입력 거르기(Moderation, AI가 켜져 있을 때)
//   2) 뜻 없는 말(aa, ㅋㅋㅋ, 2글자 이하) → AI를 부르지 않고 표시 + 느낌 고르기 질문. 학생 말 횟수(turn)에 세지 않음.
//      같은 대화에서 3번 넘게 나오면 교사 화면에 ⚠ (sessions.nonsenseCount, 서버만 씀)
//   3) "잘 모르겠어", "몰라"만 말함 → AI 없이 표시 + 느낌 고르기 + 문장 틀 (같은 말 반복 안 함)
//   4) 그 밖 → AI. 실패하면 예비 질문 (까닭을 서버 로그와 chat 기록의 fallbackReason에 남김)
// fallbackReason: "practice"(AI 키·모델 없음) | "api_error" | "parse_error" | "unsafe_reply" | "timeout" | "nonsense"
//
// [참고 코드에서 고친 점]
// - OpenAI 클라이언트를 파일을 불러올 때 만들어서, 키가 없으면 함수가 아예 시작되지 않았음 → 필요할 때 만듦 + 연습 모드
// - sessionId를 검사 없이 문서 경로에 넣었음("a/b" 같은 값이면 500) → 형식 검사
// - AI가 실패해 예비 질문으로 답할 때, 마지막 대화(maxTurns)에도 질문을 던졌음 → 마무리 문장으로
// - 예비 질문이 같은 말을 되풀이했음 → 이번 대화에서 루미가 한 말은 빼고 고름
// - OpenAI 호출은 netlify/lib/openai.mjs (거절·미완성 확인, store:false, 출력 상한)

import { db, FieldValue, handler, HttpError, requireStudent } from '../lib/admin.mjs';
import { aiEnabled, createStructured, isFlagged, failureKind, failureDetail } from '../lib/openai.mjs';
import {
  CONNECT_OPENING, MODERATION_REPLY, LUMI_SCHEMA, CLOSING, STAGE_ORDER,
  buildLumiSystem, buildOpening, unsafeReason, pickFallback,
  isNonsense, isUnsure, nonsenseReply, unsureReply,
} from '../lib/prompts.mjs';
import { sessionMarks, marksForLumi, MIN_MARKS } from '../../src/lib/marks.js';

const MAX_MESSAGE = 200;
const MAX_NONSENSE = 30; // 뜻 없는 말을 이만큼 넘게 보내면 더 받지 않음 (기록이 끝없이 늘지 않게)
// 교사 화면 ⚠ 기준(3번 넘게)은 src/teacher/monitorTab.js의 NONSENSE_WARN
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
  const nonsenseCount = s.nonsenseCount || 0;
  // 학생이 그림에 한 표시: 메모와 위치 말만 (좌표 숫자는 루미에게 넘기지 않음). 예전 세션의 pins도 표시로 바꿔 읽음
  const marks = marksForLumi(sessionMarks(s));
  const now = Date.now(); // 배열 안에는 serverTimestamp를 못 넣어서 숫자(ms)로 저장

  // 이번 대화(같은 phase)에서 루미가 이미 한 말 → 예비 질문·고르기 질문에서 뺌
  const phaseChat = chat.filter((m) => m.phase === phase);
  const usedLumi = phaseChat.filter((m) => m.role === 'lumi').map((m) => m.text);

  // ── 1) 대화 시작: 첫 말은 AI 없이 서버가 표시 메모와 위치로 만듦
  if (!body.message) {
    const existing = phaseChat[0];
    if (existing) return { reply: existing.text, turn: turnCount[phase], readyToWrite: !!s.readyToWrite, done: false, practice: !aiEnabled };
    if (phase === 'first' && marks.length < MIN_MARKS) {
      throw new HttpError(400, `그림에 표시를 ${MIN_MARKS}개 이상 하고 메모를 적어 주세요.`);
    }
    const text = phase === 'first' ? buildOpening(marks) : CONNECT_OPENING;
    const update = {
      chat: [...chat, { role: 'lumi', text, phase, at: now, stage: 'interpretation' }],
      turnCount,
      updatedAt: FieldValue.serverTimestamp(),
      recordAt: FieldValue.serverTimestamp(), // [오늘]/[전체] 기준 (진행 중인 감상 = 마지막 수정 시각)
    };
    if (phase === 'first') { update.status = 'chatting'; update['timing.chattingAt'] = FieldValue.serverTimestamp(); }
    await ref.update(update);
    return { reply: text, turn: 0, readyToWrite: false, done: false, practice: !aiEnabled };
  }

  // ── 2) 학생 말
  const message = String(body.message).trim().slice(0, MAX_MESSAGE);
  if (!message) throw new HttpError(400, '하고 싶은 말을 적어 주세요.');
  if (turnCount[phase] + 1 > maxTurns) throw new HttpError(429, '이제 글로 써 볼 시간이에요!');

  const logFallback = (reason, detail) =>
    console.error(`[lumi-chat] 예비 질문 사용: ${reason}`, { sessionId, phase, turn: turnCount[phase] + 1, detail });

  // (1) 입력 거르기 (뜻 없는 말이어도 영어 욕설일 수 있으므로 먼저)
  const flagged = aiEnabled ? await isFlagged(message) : false;

  // (2) 뜻 없는 말: AI를 부르지 않고, 학생 말 횟수에도 세지 않음
  if (!flagged && isNonsense(message)) {
    if (nonsenseCount >= MAX_NONSENSE) throw new HttpError(429, '그림을 보고 떠오른 생각을 써 볼까?');
    const reply = nonsenseReply({ marks, count: nonsenseCount, used: usedLumi });
    logFallback('nonsense', `뜻 없는 말 ${nonsenseCount + 1}번째`);
    await save({
      student: { nonsense: true },
      lumi: { text: reply, stage: 'interpretation', responseType: 'nonsense', fallback: true, fallbackReason: 'nonsense' },
      turn: turnCount[phase],
      extra: { nonsenseCount: nonsenseCount + 1 }, // 교사 화면은 NONSENSE_WARN(3)보다 많으면 ⚠
    });
    return { reply, turn: turnCount[phase], readyToWrite: !!s.readyToWrite, done: false, practice: !aiEnabled };
  }

  const turn = turnCount[phase] + 1;
  const done = turn >= maxTurns;

  const artwork = (await db.doc(`artworks/${s.artworkId}`).get()).data() || {};
  const grade = Number(s.gradeLevel || cls.gradeLevel || 4);
  // 작품 설명(description)은 루미에게 넘기지 않음 — 루미는 정답이나 작품 정보를 말하지 않음

  // 예비 질문: 단계 순서대로, 이미 한 말은 빼고 (연습 모드, AI 실패 때)
  const fallbackStage = STAGE_ORDER[Math.min(turn - 1, STAGE_ORDER.length - 1)];
  const fallbackResult = (reason, detail) => {
    logFallback(reason, detail);
    const f = pickFallback({ stage: fallbackStage, marks, used: usedLumi, turn, phase });
    return {
      reply: f.text, stage: f.stage, response_type: 'other',
      ready_to_write: false, needs_teacher_attention: false, fallback: true, fallbackReason: reason,
    };
  };

  let result;
  if (flagged) {
    result = { reply: MODERATION_REPLY, stage: 'interpretation', response_type: 'other', ready_to_write: false, needs_teacher_attention: true };
  } else if (isUnsure(message)) {
    // (3) "잘 모르겠어"만: 같은 질문을 되풀이하지 않고 표시 + 느낌 고르기 + 문장 틀 (AI 없이도 늘 같은 품질)
    const unsureCount = phaseChat.filter((m) => m.role === 'lumi' && m.responseType === 'unsure').length;
    result = {
      reply: unsureReply({ marks, count: unsureCount, used: usedLumi }),
      stage: 'interpretation', response_type: 'unsure', ready_to_write: false, needs_teacher_attention: false, byServer: true,
    };
  } else if (!aiEnabled) {
    result = fallbackResult('practice', 'OPENAI_API_KEY 또는 OPENAI_MODEL이 비어 있음 → 연습 모드');
  } else {
    // (4) AI
    const history = [...phaseChat, { role: 'student', text: message }]
      .slice(-14)
      .map((m) => ({ role: m.role === 'lumi' ? 'assistant' : 'user', content: m.text }));
    const instructions = buildLumiSystem({
      grade, phase, aiContext: artwork.aiContext, marks, turn, minTurns, maxTurns, lastLumi: usedLumi.at(-1),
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
      if (typeof result?.reply !== 'string') {
        result = fallbackResult('parse_error', `reply가 문자열이 아님: ${JSON.stringify(result).slice(0, 120)}`);
      } else {
        const why = unsafeReason(result.reply, {
          phase, used: usedLumi,
          title: artwork.title, titleKo: artwork.titleKo, titleOriginal: artwork.titleOriginal, artist: artwork.artist,
        });
        if (why) {
          // 학생 말 분류(response_type)는 AI 판단을 그대로 남기고, 말만 예비 질문으로
          const type = result.response_type;
          result = { ...fallbackResult('unsafe_reply', `${why}: ${result.reply.slice(0, 80)}`), response_type: type || 'other' };
        }
      }
    } catch (e) {
      result = fallbackResult(failureKind(e), failureDetail(e));
    }
  }

  // 마지막 대화인데 예비 질문으로 답하게 됐으면 질문 대신 마무리
  if (done && (result.fallback || result.byServer) && !flagged) result.reply = CLOSING;

  const readyToWrite = phase === 'first' ? (done || (turn >= minTurns && !!result.ready_to_write)) : !!s.readyToWrite;

  await save({
    student: { flagged },
    lumi: {
      text: result.reply, stage: result.stage, responseType: result.response_type,
      fallback: !!result.fallback, ...(result.fallbackReason ? { fallbackReason: result.fallbackReason } : {}),
    },
    turn,
    extra: { readyToWrite, ...(flagged || result.needs_teacher_attention ? { flagged: true } : {}) },
  });

  return { reply: result.reply, turn, readyToWrite, done, practice: !aiEnabled };

  // ── 저장: 그 사이 다른 말이 저장됐으면(두 번 누름) 거절
  async function save({ student, lumi: lumiMsg, turn: nextTurn, extra }) {
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      if ((fresh.get(`turnCount.${phase}`) || 0) !== turnCount[phase] || (fresh.get('nonsenseCount') || 0) !== nonsenseCount) {
        throw new HttpError(409, '조금 천천히 보내 줘요.');
      }
      tx.update(ref, {
        chat: [
          ...(fresh.get('chat') || []),
          { role: 'student', text: message, phase, at: now, ...student },
          { role: 'lumi', phase, at: Date.now(), ...lumiMsg },
        ],
        [`turnCount.${phase}`]: nextTurn,
        ...extra,
        updatedAt: FieldValue.serverTimestamp(),
        recordAt: FieldValue.serverTimestamp(), // [오늘]/[전체] 기준 (진행 중인 감상 = 마지막 수정 시각)
      });
    });
  }
});

export const config = { path: '/api/lumi-chat' };
