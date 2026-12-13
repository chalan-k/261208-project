// netlify/functions/teacher.mjs
// 교사용 서버 작업 (모두 Authorization: Bearer <교사 구글 로그인 ID 토큰> 필요)
//   action: "register"       { inviteCode }                → 교사 등록
//   action: "createStudents" { classCode, ranges: [{ start, count }, …] } → 번호 묶음으로 학생 만들기
//        예: [{ start: 1, count: 10 }, { start: 51, count: 10 }] → 1~10, 51~60번. 번호는 1~99
//        묶음끼리 겹치거나 이미 있는 번호가 있으면 하나도 만들지 않고 400 ("12번은 이미 있어요")
//        이미 만든 반에도 더 추가할 수 있음(기존 학생은 그대로)
//   action: "resetPin"       { classCode, number }         → 비밀번호를 1234로 되돌리기
//   action: "unlock"         { classCode, number }         → 잠금 풀기
//   action: "bulk"           { classCode, numbers: [1, 2, 5…], op } → 여러 학생 한꺼번에 (최대 99명, batch 한 번에 저장)
//        op: "resetPin"(1234로 되돌리기) | "unlock"(잠금 풀기) | "disable"(사용 중지) | "enable"(사용 다시 허용)
//        응답: { done: 처리한 인원, skipped: [없는 번호] }
// 잠김 표시: studentSecrets는 브라우저가 못 읽으므로 students 문서에 locked / lockedUntil을 함께 기록 (서버만 씀)
// 처음 비밀번호는 모두 1234(DEFAULT_PIN). mustChangePin 칸은 남겨 두지만 로그인 흐름에서는 보지 않음 → 바꾸기는 학생이 고름(/api/student-pin)
// students 문서의 pinChanged(false/true)로 교사 화면에 "아직 1234 / 비밀번호 바꿈"을 보여 줌 (서버만 씀)
// 필요한 환경 변수: TEACHER_INVITE_CODE
//
// [참고 코드에서 고친 점]
// - 가입: 학생 계정(맞춤 토큰)으로도 가입 코드만 알면 교사가 될 수 있었음 → 구글 로그인 계정만 허용
// - 가입: 코드 앞뒤 공백·소문자 때문에 틀리지 않게 정리해서 비교, 비교는 시간 차이가 드러나지 않게(timingSafeEqual)
// - 반 코드 형식 검사 없이 문서 경로에 넣어서, 빈 값이면 500 오류가 났음 → 400으로 안내
// - 학생 일괄 생성: 번호마다 따로 읽어서(최대 40번 왕복) 느렸음 → getAll로 한 번에 읽음
// - PIN 재발급·잠금 풀기: 번호가 숫자가 아니어도 그대로 진행했음 → 1~40 검사

import { timingSafeEqual } from 'node:crypto';
import { db, FieldValue, handler, HttpError, requireUser, requireTeacher } from '../lib/admin.mjs';
import { studentUid, secretFor, DEFAULT_PIN, CLASS_CODE_RE, isStudentNumber, MAX_NUMBER } from '../lib/pin.mjs';

// 처음 비밀번호는 모든 학생이 1234 (학생이 처음 들어올 때 새로 만듦)
function newPin() {
  return DEFAULT_PIN;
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
  if (!isStudentNumber(n)) throw new HttpError(400, '번호를 확인해 주세요.');
  return n;
}

/** 번호 묶음 [{ start, count }] → 번호 목록 (범위·겹침 검사) */
function numbersFromRanges(ranges) {
  if (!Array.isArray(ranges) || !ranges.length) throw new HttpError(400, '번호 묶음을 넣어 주세요.');
  const seen = new Set();
  for (const r of ranges) {
    const start = Number(r?.start);
    const count = Number(r?.count);
    if (!Number.isInteger(start) || !Number.isInteger(count) || count < 1) throw new HttpError(400, '시작 번호와 인원을 확인해 주세요.');
    const end = start + count - 1;
    if (!isStudentNumber(start) || !isStudentNumber(end)) throw new HttpError(400, `번호는 1~${MAX_NUMBER}번까지예요.`);
    for (let n = start; n <= end; n++) {
      if (seen.has(n)) throw new HttpError(400, `${n}번이 묶음 두 곳에 들어 있어요.`);
      seen.add(n);
    }
  }
  return [...seen].sort((a, b) => a - b);
}

// ── 학생 한 명에 대한 작업을 batch에 담기 (한 명 작업과 일괄 작업이 같은 코드를 씀)
const BULK_OPS = ['resetPin', 'unlock', 'disable', 'enable'];
const UNLOCKED = { locked: false, lockedUntil: null };

function addStudentOp(batch, op, studentRef) {
  const secretRef = db.doc(`studentSecrets/${studentRef.id}`);
  if (op === 'resetPin') {
    // 비밀번호 1234로 되돌리기 → 다음에 들어올 때 새 비밀번호를 다시 만듦 (잠금도 풀림)
    batch.set(secretRef, secretFor(newPin(), { mustChangePin: true }));
    batch.update(studentRef, { pinChanged: false, ...UNLOCKED });
  } else if (op === 'unlock') {
    batch.set(secretRef, { failedCount: 0, lockedUntil: null }, { merge: true });
    batch.update(studentRef, UNLOCKED);
  } else if (op === 'disable') {
    batch.update(studentRef, { active: false });
  } else if (op === 'enable') {
    batch.update(studentRef, { active: true });
  }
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
    const numbers = numbersFromRanges(body.ranges);
    const snaps = await db.getAll(...numbers.map((n) => db.doc(`students/${studentUid(classCode, n)}`)));
    const taken = numbers.filter((_, i) => snaps[i].exists);
    if (taken.length) throw new HttpError(400, `${taken.slice(0, 5).map((n) => `${n}번`).join(', ')}${taken.length > 5 ? ` 등 ${taken.length}명` : ''}은 이미 있어요.`);
    const before = (await db.collection('students').where('classCode', '==', classCode).count().get()).data().count;

    const batch = db.batch(); // 최대 99명 × 2건 + 1 = 199건 (batch 한도 500건 안)
    const created = [];
    numbers.forEach((n) => {
      const uid = studentUid(classCode, n);
      const pin = newPin();
      batch.set(db.doc(`students/${uid}`), {
        classCode, number: n, nickname: '', active: true, pinChanged: false, createdAt: FieldValue.serverTimestamp(),
      });
      batch.set(db.doc(`studentSecrets/${uid}`), secretFor(pin, { mustChangePin: true }));
      created.push({ number: n, pin });
    });
    batch.update(classSnap.ref, {
      studentCount: before + created.length,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return { classCode, created };
  }

  if (action === 'bulk') {
    const op = String(body.op || '');
    if (!BULK_OPS.includes(op)) throw new HttpError(400, '알 수 없는 작업이에요.');
    if (!Array.isArray(body.numbers) || !body.numbers.length) throw new HttpError(400, '학생을 골라 주세요.');
    const numbers = [...new Set(body.numbers.map(studentNumber))].sort((a, b) => a - b);
    if (numbers.length > MAX_NUMBER) throw new HttpError(400, `한 번에 ${MAX_NUMBER}명까지 할 수 있어요.`);

    // 번호로 문서 ID를 만들기 때문에 다른 반 학생은 애초에 고를 수 없음 + classCode도 한 번 더 확인
    const refs = numbers.map((n) => db.doc(`students/${studentUid(classCode, n)}`));
    const snaps = await db.getAll(...refs);
    const batch = db.batch();
    const skipped = [];
    let done = 0;
    snaps.forEach((snap, i) => {
      if (!snap.exists || snap.get('classCode') !== classCode) return skipped.push(numbers[i]);
      addStudentOp(batch, op, snap.ref);
      done++;
    });
    if (done) await batch.commit(); // 최대 99명 × 2건 = 198건 (batch 한도 500건 안)
    return { done, skipped };
  }

  const number = studentNumber(body.number);
  const uid = studentUid(classCode, number);
  const studentSnap = await db.doc(`students/${uid}`).get();
  if (!studentSnap.exists) throw new HttpError(404, '그 번호의 학생이 없어요.');

  if (action === 'resetPin' || action === 'unlock') {
    const batch = db.batch();
    addStudentOp(batch, action, studentSnap.ref);
    await batch.commit();
    return action === 'resetPin' ? { classCode, number, pin: newPin() } : { ok: true };
  }

  throw new HttpError(400, '알 수 없는 작업이에요.');
});

export const config = { path: '/api/teacher' };
