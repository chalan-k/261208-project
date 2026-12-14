// netlify/functions/student-login.mjs
// 학생 입장: 반 코드 + 번호 + PIN 4자리 → Firebase 맞춤 토큰 발급
// 응답: { token, needsNickname } — 처음 비밀번호 1234로도 바로 들어감 (PIN 바꾸기는 학생 화면 [내 정보]에서 골라서)
//   needsNickname: 별명이 없고, 반 설정 [별명 바꾸기 막기](nicknameLocked)가 꺼져 있을 때만 true (켜져 있으면 선생님이 정해 줌)
// 브라우저: const { token } = await post('/api/student-login', { classCode, number, pin });
//           await signInWithCustomToken(auth, token);
// 보관한 반(archived)·지우는 중인 반(deleting)은 403 "이 반은 지금 쓰지 않아요. 선생님께 물어보세요." (번호 목록·로그인 모두)
// 번호 목록: { action: 'numbers', classCode } → { numbers: [1, 2, 3, 51, 52] } (로그인 화면 번호 고르기, 실제 있는 번호만)
//   이름·별명은 주지 않음. 사용 중지한 학생도 번호는 보임(누르면 "선생님께 말씀드려 주세요")
//
// [참고 코드에서 고친 점]
// - 틀린 횟수를 트랜잭션으로 셈: 여러 번 빠르게 보내면 횟수가 덜 세어져 5번 잠금을 피할 수 있었음
// - 잠금·풀림을 students 문서에도 기록(locked, lockedUntil) → 교사 화면에 "잠김" 표시 (studentSecrets는 브라우저가 못 읽음)
// - 저장된 해시가 망가져 있으면 timingSafeEqual이 오류를 내며 500이 났음 → 길이가 다르면 '틀림'으로 처리

import { db, adminAuth, FieldValue, Timestamp, handler, HttpError } from '../lib/admin.mjs';
import { studentUid, pinMatches, isStudentNumber, CLASS_CODE_RE } from '../lib/pin.mjs';

const MAX_FAIL = 5;
const LOCK_MINUTES = 5;
const FAIL_MSG = '반 코드, 번호, 비밀번호를 다시 확인해 주세요.';
const LOCK_MSG = `잠깐 쉬었다가 ${LOCK_MINUTES}분 뒤에 다시 해 봐요. 선생님께 말해도 돼요.`;

const CLOSED_MSG = '이 반은 지금 쓰지 않아요. 선생님께 물어보세요.';

/** 보관한 반(archived)·지우는 중인 반(deleting)은 학생이 들어올 수 없음 */
async function requireOpenClass(classCode) {
  const c = await db.doc(`classes/${classCode}`).get();
  if (c.exists && (c.get('archived') === true || c.get('deleting') === true)) throw new HttpError(403, CLOSED_MSG);
  return c;
}

export default handler(async (req, body) => {
  const classCode = String(body.classCode || '').trim().toUpperCase();

  if (body.action === 'numbers') {
    if (!CLASS_CODE_RE.test(classCode)) throw new HttpError(400, '반 코드를 확인해 주세요.');
    await requireOpenClass(classCode);
    const snap = await db.collection('students').where('classCode', '==', classCode).select('number').get();
    const numbers = snap.docs.map((d) => d.get('number')).filter(isStudentNumber).sort((a, b) => a - b);
    return { numbers };
  }

  const number = Number(body.number);
  const pin = String(body.pin || '');

  if (!CLASS_CODE_RE.test(classCode) || !isStudentNumber(number) || !/^\d{4}$/.test(pin)) {
    throw new HttpError(400, FAIL_MSG);
  }

  const classSnap = await requireOpenClass(classCode);
  const uid = studentUid(classCode, number);
  const studentRef = db.doc(`students/${uid}`);
  const secretRef = db.doc(`studentSecrets/${uid}`);

  // PIN 확인과 틀린 횟수 기록을 한 번에 (동시에 여러 번 보내도 정확히 셈)
  const result = await db.runTransaction(async (tx) => {
    const [studentSnap, secretSnap] = await tx.getAll(studentRef, secretRef);
    if (!studentSnap.exists || !secretSnap.exists) return { error: [401, FAIL_MSG] };
    if (studentSnap.get('active') === false) return { error: [403, '선생님께 말씀드려 주세요.'] };

    const secret = secretSnap.data();
    const now = Date.now();
    if (secret.lockedUntil && secret.lockedUntil.toMillis() > now) return { error: [429, LOCK_MSG] };

    if (!pinMatches(pin, secret)) {
      const failed = (secret.failedCount || 0) + 1;
      if (failed >= MAX_FAIL) {
        const lockedUntil = Timestamp.fromMillis(now + LOCK_MINUTES * 60_000);
        tx.update(secretRef, { failedCount: 0, lockedUntil });
        tx.update(studentRef, { locked: true, lockedUntil });
      } else {
        tx.update(secretRef, { failedCount: failed });
      }
      return { error: failed >= MAX_FAIL ? [429, LOCK_MSG] : [401, FAIL_MSG] };
    }

    tx.update(secretRef, { failedCount: 0, lockedUntil: null });
    tx.update(studentRef, { lastLoginAt: FieldValue.serverTimestamp(), locked: false, lockedUntil: null });
    return { nickname: studentSnap.get('nickname') || '' };
  });

  // 트랜잭션 안에서 던지면 틀린 횟수 기록까지 취소되므로, 끝난 뒤에 오류를 알림
  if (result.error) throw new HttpError(...result.error);

  // 토큰 안의 값은 보안 규칙에서 request.auth.token.role / classCode / number 로 쓰임
  const token = await adminAuth.createCustomToken(uid, { role: 'student', classCode, number });
  return { token, needsNickname: !result.nickname && classSnap.get('nicknameLocked') !== true };
});

export const config = { path: '/api/student-login' };
