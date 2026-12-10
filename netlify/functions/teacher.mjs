// netlify/functions/teacher.mjs
// 교사용 서버 작업 (모두 Authorization: Bearer <교사 구글 로그인 ID 토큰> 필요)
//   action: "register"       { inviteCode }                → 교사 등록
//   action: "createStudents" { classCode, count }          → 번호 1~count 학생 + PIN 생성 (이미 있는 번호는 건너뜀)
//   action: "resetPin"       { classCode, number }         → 새 PIN
//   action: "unlock"         { classCode, number }         → 잠금 풀기
// PIN은 응답으로 한 번만 돌려줌 → 화면에서 곧바로 로그인 카드 인쇄
// 필요한 환경 변수: TEACHER_INVITE_CODE
//
// [참고 코드에서 고친 점]
// - 가입: 학생 계정(맞춤 토큰)으로도 가입 코드만 알면 교사가 될 수 있었음 → 구글 로그인 계정만 허용
// - 가입: 코드 앞뒤 공백·소문자 때문에 틀리지 않게 정리해서 비교, 비교는 시간 차이가 드러나지 않게(timingSafeEqual)
// - 반 코드 형식 검사 없이 문서 경로에 넣어서, 빈 값이면 500 오류가 났음 → 400으로 안내
// - 학생 일괄 생성: 번호마다 따로 읽어서(최대 40번 왕복) 느렸음 → getAll로 한 번에 읽음
// - PIN 재발급·잠금 풀기: 번호가 숫자가 아니어도 그대로 진행했음 → 1~40 검사

import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { db, FieldValue, handler, HttpError, requireUser, requireTeacher } from '../lib/admin.mjs';
import { studentUid, hashPin, CLASS_CODE_RE } from '../lib/pin.mjs';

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

function sameText(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function requireOwnClass(uid, classCode) {
  if (!CLASS_CODE_RE.test(classCode)) throw new HttpError(400, '반 코드를 확인해 주세요.');
  const c = await db.doc(`classes/${classCode}`).get();
  if (!c.exists || c.get('teacherUid') !== uid) throw new HttpError(403, '내 반이 아니에요.');
  return c;
}

function studentNumber(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 40) throw new HttpError(400, '번호를 확인해 주세요.');
  return n;
}

export default handler(async (req, body) => {
  const { action } = body;

  if (action === 'register') {
    const user = await requireUser(req);
    if (user.role === 'student' || user.firebase?.sign_in_provider !== 'google.com') {
      throw new HttpError(403, '구글 계정으로 로그인한 선생님만 가입할 수 있어요.');
    }
    const expected = String(process.env.TEACHER_INVITE_CODE || '').trim().toUpperCase();
    const given = String(body.inviteCode || '').trim().toUpperCase();
    if (!expected || !sameText(given, expected)) {
      throw new HttpError(403, '가입 코드가 맞지 않아요.');
    }
    await db.doc(`teachers/${user.uid}`).set(
      { displayName: user.name || '', createdAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    return { ok: true };
  }

  const teacher = await requireTeacher(req);
  const classCode = String(body.classCode || '').trim().toUpperCase();
  const classSnap = await requireOwnClass(teacher.uid, classCode);

  if (action === 'createStudents') {
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > 40) throw new HttpError(400, '1~40명까지 만들 수 있어요.');

    const numbers = Array.from({ length: count }, (_, i) => i + 1);
    const snaps = await db.getAll(...numbers.map((n) => db.doc(`students/${studentUid(classCode, n)}`)));

    const batch = db.batch();
    const created = [];
    numbers.forEach((n, i) => {
      if (snaps[i].exists) return; // 이미 있는 번호는 건너뜀
      const uid = studentUid(classCode, n);
      const pin = newPin();
      batch.set(db.doc(`students/${uid}`), {
        classCode, number: n, nickname: '', active: true, createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(db.doc(`studentSecrets/${uid}`), secretFor(pin));
      created.push({ number: n, pin });
    });
    batch.update(classSnap.ref, {
      studentCount: Math.max(count, classSnap.get('studentCount') || 0),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return { classCode, created }; // 이미 있던 번호는 created에 없음
  }

  const number = studentNumber(body.number);
  const uid = studentUid(classCode, number);
  const studentSnap = await db.doc(`students/${uid}`).get();
  if (!studentSnap.exists) throw new HttpError(404, '그 번호의 학생이 없어요.');

  if (action === 'resetPin') {
    const pin = newPin();
    await db.doc(`studentSecrets/${uid}`).set(secretFor(pin));
    return { classCode, number, pin };
  }

  if (action === 'unlock') {
    await db.doc(`studentSecrets/${uid}`).set({ failedCount: 0, lockedUntil: null }, { merge: true });
    return { ok: true };
  }

  throw new HttpError(400, '알 수 없는 작업이에요.');
});

export const config = { path: '/api/teacher' };
