// netlify/lib/nickname.mjs
// 별명 검사와 저장 (학생 /api/student-profile, 교사 /api/teacher action "setNickname"이 함께 씀)
// - 1~10자, 글자·숫자·공백만 (앞뒤 공백은 지우고 가운데 공백은 하나로)
// - 같은 반 중복 막기 (공백·대소문자는 무시하고 비교)
// - 금칙어 + OpenAI Moderation(키가 있을 때, 무료. 실패하면 통과시키고 서버 로그에 남김)
// - 저장할 때: 학생 문서 nickname, 갤러리 글의 nickname(올릴 때 복사해 둔 값)도 새 별명으로, nicknameHistory에 기록
import { db, FieldValue, HttpError } from './admin.mjs';
import { aiEnabled, isFlagged } from './openai.mjs';

export const NICK_MAX = 10;
export const NICK_DAILY_LIMIT = 3; // 학생이 하루에 바꿀 수 있는 횟수 (처음 정하기는 세지 않음)

// 금칙어 (공백을 지우고 비교). 화면에는 어떤 낱말인지 알려 주지 않음
const BANNED = [
  '시발', '씨발', '씨바', '시바', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '븅신', '개새', '새끼', 'ㅅㄲ', '지랄', 'ㅈㄹ', '좆', '존나', 'ㅈㄴ',
  '미친', '미쳤', 'ㅁㅊ', '닥쳐', '꺼져', '죽어', '죽여', '엿먹', '창녀', '걸레', '섹스', '야동', '등신', '찐따', '애미', '느금', '니미',
  '멍청', '못생', 'fuck', 'shit', 'bitch', 'sex',
];

/** 앞뒤 공백 지우고 가운데 공백은 하나로 */
export const cleanNickname = (value) => String(value ?? '').trim().replace(/\s+/g, ' ');

/** 모양 검사 (화면 src/lib/nickname.js와 같은 규칙). 문제 없으면 null */
export function nicknameShapeProblem(nick) {
  if (!nick) return '별명을 써 주세요.';
  if ([...nick].length > NICK_MAX) return `별명은 ${NICK_MAX}자까지 쓸 수 있어요.`;
  if (!/^[\p{L}\p{N} ]+$/u.test(nick)) return '별명은 글자, 숫자, 띄어쓰기만 쓸 수 있어요.';
  return null;
}

const squash = (s) => s.replace(/\s+/g, '').toLowerCase();

/** 모양·금칙어·Moderation·같은 반 중복을 모두 검사하고, 문제가 있으면 400 */
export async function checkNickname(classCode, uid, nick) {
  const shape = nicknameShapeProblem(nick);
  if (shape) throw new HttpError(400, shape);
  const flat = squash(nick);
  if (BANNED.some((w) => flat.includes(w))) throw new HttpError(400, '그 별명은 쓸 수 없어요. 다른 별명을 생각해 볼까요?');
  if (aiEnabled && (await isFlagged(nick))) throw new HttpError(400, '그 별명은 쓸 수 없어요. 다른 별명을 생각해 볼까요?');
  const classmates = await db.collection('students').where('classCode', '==', classCode).select('nickname').get();
  if (classmates.docs.some((d) => d.id !== uid && squash(String(d.get('nickname') ?? '')) === flat)) {
    throw new HttpError(400, '우리 반에 같은 별명이 있어요. 다른 별명으로 해 주세요.');
  }
}

/** 오늘 날짜 (서울) "2026-12-14" */
export const seoulDay = (ms = Date.now()) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);

/**
 * 별명 저장: 학생 문서 + 그 학생의 갤러리 글 + nicknameHistory
 * @param extra 학생 문서에 함께 쓸 값 (하루 횟수 nicknameChange 등)
 */
export async function saveNickname(studentSnap, nick, by, extra = {}) {
  const uid = studentSnap.id;
  const from = String(studentSnap.get('nickname') ?? '');
  const classCode = studentSnap.get('classCode');
  const gallery = await db.collection('gallery').where('studentUid', '==', uid).select().get();
  // 갤러리 글은 학생 한 명이면 많아야 수십 개 → 한 batch (500건 안)
  const batch = db.batch();
  batch.update(studentSnap.ref, { nickname: nick, ...extra });
  for (const d of gallery.docs) batch.update(d.ref, { nickname: nick });
  batch.set(db.collection('nicknameHistory').doc(), {
    classCode, studentUid: uid, number: studentSnap.get('number') ?? null, from, to: nick, by, at: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { nickname: nick, from };
}
