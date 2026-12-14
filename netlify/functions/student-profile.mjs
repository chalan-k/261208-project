// netlify/functions/student-profile.mjs
// 학생: 별명 정하기·바꾸기 (처음 들어올 때 별명 화면, 학생 화면 맨 위 [내 정보] > 내 별명 [바꾸기])
// 요청: POST /api/student-profile  (Authorization: Bearer <학생 ID 토큰>)  { action: "setNickname", nickname }
// 응답: { ok: true, nickname, left } — left = 오늘 더 바꿀 수 있는 횟수
// - 1~10자(글자·숫자·공백), 같은 반 중복, 금칙어 + Moderation (netlify/lib/nickname.mjs)
// - 반 설정 nicknameLocked가 켜져 있으면 403 "선생님이 별명을 정해 줘요."
// - 하루 3번까지 (서울 날짜 기준, students.nicknameChange { day, count } — 서버만 씀). 별명이 없을 때 처음 정하는 것은 세지 않음
// - 바꾸면 갤러리 글의 별명도 새 별명으로, nicknameHistory에 기록 (by: "student")

import { db, handler, HttpError, requireStudent } from '../lib/admin.mjs';
import { cleanNickname, checkNickname, saveNickname, seoulDay, NICK_DAILY_LIMIT } from '../lib/nickname.mjs';

export default handler(async (req, body) => {
  const user = await requireStudent(req);
  if (body.action !== 'setNickname') throw new HttpError(400, '알 수 없는 작업이에요.');

  const studentSnap = await db.doc(`students/${user.uid}`).get();
  if (!studentSnap.exists || studentSnap.get('active') === false) throw new HttpError(403, '선생님께 말씀드려 주세요.');
  const classCode = studentSnap.get('classCode');
  const cls = await db.doc(`classes/${classCode}`).get();
  if (cls.get('nicknameLocked') === true) throw new HttpError(403, '선생님이 별명을 정해 줘요.');

  const nick = cleanNickname(body.nickname);
  const current = String(studentSnap.get('nickname') ?? '');
  if (nick === current) return { ok: true, nickname: nick, left: null, same: true };

  const first = !current;
  const today = seoulDay();
  const change = studentSnap.get('nicknameChange');
  const used = change?.day === today ? Number(change.count) || 0 : 0;
  if (!first && used >= NICK_DAILY_LIMIT) throw new HttpError(429, `별명은 하루에 ${NICK_DAILY_LIMIT}번까지 바꿀 수 있어요. 내일 다시 해 봐요.`);

  await checkNickname(classCode, user.uid, nick);
  const count = first ? used : used + 1;
  await saveNickname(studentSnap, nick, 'student', first ? {} : { nicknameChange: { day: today, count } });
  return { ok: true, nickname: nick, left: NICK_DAILY_LIMIT - count };
});

export const config = { path: '/api/student-profile' };
