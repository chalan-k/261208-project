// netlify/functions/teacher.mjs
// 교사용 서버 작업 (모두 Authorization: Bearer <교사 구글 로그인 ID 토큰> 필요)
//   action: "register"       { inviteCode }                → 교사 등록
//   action: "createStudents" { classCode, count }          → 번호 1~count 학생 + PIN 생성 (이미 있는 번호는 건너뜀)
//   action: "resetPin"       { classCode, number }         → 새 PIN
//   action: "unlock"         { classCode, number }         → 잠금 풀기
// PIN은 응답으로 한 번만 돌려줌 → 화면에서 곧바로 로그인 카드 인쇄
// 필요한 환경 변수: TEACHER_INVITE_CODE

import { randomBytes, randomInt } from 'node:crypto';
import { db, FieldValue, handler, HttpError, requireUser, requireTeacher } from '../lib/admin.mjs';
import { studentUid, hashPin } from '../lib/pin.mjs';

function newPin() {
  // 0000~9999, 너무 쉬운 PIN(같은 숫자 4개, 1234 등) 피하기
  const bad = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123']);
  let pin;
  do { pin = String(randomInt(0, 10000)).padStart(4, '0'); } while (bad.has(pin));
  return pin;
}

function secretFor(pin) {
  const pinSalt = randomBytes(16).toString('hex');
  return { pinSalt, pinHash: hashPin(pin, pinSalt), failedCount: 0, lockedUntil: null };
}

async function requireOwnClass(uid, classCode) {
  const c = await db.doc(`classes/${classCode}`).get();
  if (!c.exists || c.get('teacherUid') !== uid) throw new HttpError(403, '내 반이 아니에요.');
  return c;
}

export default handler(async (req, body) => {
  const { action } = body;

  if (action === 'register') {
    const user = await requireUser(req);
    if (!process.env.TEACHER_INVITE_CODE || body.inviteCode !== process.env.TEACHER_INVITE_CODE) {
      throw new HttpError(403, '가입 코드가 맞지 않아요.');
    }
    await db.doc(`teachers/${user.uid}`).set(
      { displayName: user.name || '', createdAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    return { ok: true };
  }

  const teacher = await requireTeacher(req);
  const classCode = String(body.classCode || '').toUpperCase();
  const classSnap = await requireOwnClass(teacher.uid, classCode);

  if (action === 'createStudents') {
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > 40) throw new HttpError(400, '1~40명까지 만들 수 있어요.');

    const batch = db.batch();
    const created = [];
    for (let n = 1; n <= count; n++) {
      const uid = studentUid(classCode, n);
      const exists = (await db.doc(`students/${uid}`).get()).exists;
      if (exists) continue;
      const pin = newPin();
      batch.set(db.doc(`students/${uid}`), {
        classCode, number: n, nickname: '', active: true, createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(db.doc(`studentSecrets/${uid}`), secretFor(pin));
      created.push({ number: n, pin });
    }
    batch.update(classSnap.ref, { studentCount: Math.max(count, classSnap.get('studentCount') || 0) });
    await batch.commit();
    return { classCode, created }; // 이미 있던 번호는 created에 없음
  }

  const number = Number(body.number);
  const uid = studentUid(classCode, number);
  const studentSnap = await db.doc(`students/${uid}`).get();
  if (!studentSnap.exists) throw new HttpError(404, '그 번호의 학생이 없어요.');

  if (action === 'resetPin') {
    const pin = newPin();
    await db.doc(`studentSecrets/${uid}`).set(secretFor(pin));
    return { classCode, number, pin };
  }

  if (action === 'unlock') {
    await db.doc(`studentSecrets/${uid}`).update({ failedCount: 0, lockedUntil: null });
    return { ok: true };
  }

  throw new HttpError(400, '알 수 없는 작업이에요.');
});

export const config = { path: '/api/teacher' };
