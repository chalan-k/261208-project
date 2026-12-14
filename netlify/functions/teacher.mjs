// netlify/functions/teacher.mjs
// 교사용 서버 작업 (모두 Authorization: Bearer <교사 구글 로그인 ID 토큰> 필요)
//   action: "register"       { inviteCode }                → 교사 등록
//   action: "createStudents" { classCode, numbers: [1, 2, 3, 51] } → 그 번호의 학생 만들기 (PIN 1234)
//        [반 설정] 새 반 만들기(반과 함께), [학생] 탭 [+ 학생 추가]가 부름. 번호는 1~99
//        번호가 겹치거나 이미 있는 번호가 있으면 하나도 만들지 않고 400 ("12번은 이미 있어요")
//   action: "removeStudents" { classId, uids: ["LUMI4B_05", …] } → 고른 학생 빼기 (전학 등, [학생] 탭 [− 학생 빼기])
//        학생마다 감상 세션(표시·대화·고친 글 포함)·갤러리 글·별명 기록 → 학생 문서·PIN 해시 → 로그인 계정 → roster의 선생님 메모 이름
//        다른 반 학생 uid는 건너뜀. 응답: { removed, sessions, gallery, numbers, studentCount }
//   action: "setNickname"    { classCode, number, nickname } → 선생님이 별명 정하기·고치기 ([학생] 표 별명 칸)
//        1~10자, 같은 반 중복, 금칙어 + Moderation (netlify/lib/nickname.mjs). 하루 횟수 제한 없음. nicknameHistory에 by: "teacher"
//   action: "deleteClass"    { classId, confirmName }      → 반 영구 삭제 (반 이름을 그대로 넣어야 함, 주인 교사만)
//        지우는 순서: 감상 세션(표시·대화·고친 글은 세션 문서 안의 칸) → 갤러리 글 → 별명 기록 → 학생 문서·PIN 해시 → 학생 로그인 계정(Auth) → 선생님 메모 이름(roster) → 반 문서
//        Firestore는 500개씩 batch. 시작할 때 반 문서에 deleting: true → 중간에 실패해도 다시 부르면 이어서 지움(그동안 학생 로그인 막힘)
//        응답: { ok: true, deleted: { students, sessions, gallery } }. 작품 라이브러리(artworks)는 그대로. 반 코드는 지운 뒤 다른 반이 다시 쓸 수 있음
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
import { db, adminAuth, FieldValue, handler, HttpError, requireUser, requireTeacher } from '../lib/admin.mjs';
import { studentUid, secretFor, DEFAULT_PIN, CLASS_CODE_RE, isStudentNumber, MAX_NUMBER } from '../lib/pin.mjs';
import { cleanNickname, checkNickname, saveNickname } from '../lib/nickname.mjs';

/** 선생님 메모 이름 문서 (교사만 읽고 씀, 학생·갤러리·OpenAI로 보내지 않음) */
const rosterRef = (classCode) => db.doc(`classes/${classCode}/private/roster`);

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

/** 번호 배열 → 검사한 번호 목록 (1~99, 정수, 겹침 없음) */
function checkedNumbers(list) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, '만들 번호를 넣어 주세요.');
  const seen = new Set();
  for (const v of list) {
    const n = Number(v);
    if (!isStudentNumber(n)) throw new HttpError(400, `번호는 1~${MAX_NUMBER}번까지예요.`);
    if (seen.has(n)) throw new HttpError(400, `${n}번이 두 번 들어 있어요.`);
    seen.add(n);
  }
  return [...seen].sort((a, b) => a - b);
}

/** 반의 실제 학생 수 → classes.studentCount */
async function syncStudentCount(classSnap, classCode) {
  const count = (await db.collection('students').where('classCode', '==', classCode).count().get()).data().count;
  await classSnap.ref.update({ studentCount: count, updatedAt: FieldValue.serverTimestamp() });
  return count;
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

// ── 반 삭제: 쿼리 결과를 500개씩 지우기 (batch 한도). 지운 개수를 돌려줌
async function deleteWhere(collectionName, field, value, extraRefs = () => []) {
  let deleted = 0;
  for (;;) {
    const snap = await db.collection(collectionName).where(field, '==', value).limit(250).get();
    if (snap.empty) return deleted;
    const batch = db.batch();
    for (const d of snap.docs) {
      batch.delete(d.ref);
      for (const ref of extraRefs(d)) batch.delete(ref); // 학생 문서 + PIN 해시(studentSecrets) → 250 × 2 = 500
    }
    await batch.commit();
    deleted += snap.size;
  }
}

/** 고른 학생 빼기: 반 삭제와 같은 순서를 학생마다 (deleteWhere를 그대로 씀) */
async function removeStudents(classCode, classSnap, list) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, '뺄 학생을 골라 주세요.');
  const uids = [...new Set(list.map(String))];
  if (uids.length > MAX_NUMBER) throw new HttpError(400, `한 번에 ${MAX_NUMBER}명까지 뺄 수 있어요.`);
  const snaps = await db.getAll(...uids.map((uid) => db.doc(`students/${uid}`)));
  // 이 반 학생만 (다른 반 uid는 건너뜀)
  const mine = snaps.filter((s) => s.exists && s.get('classCode') === classCode);
  let sessions = 0;
  let gallery = 0;
  for (const s of mine) {
    sessions += await deleteWhere('sessions', 'studentUid', s.id);
    gallery += await deleteWhere('gallery', 'studentUid', s.id);
    await deleteWhere('nicknameHistory', 'studentUid', s.id);
  }
  const batch = db.batch(); // 최대 99명 × 2건
  for (const s of mine) {
    batch.delete(s.ref);
    batch.delete(db.doc(`studentSecrets/${s.id}`));
  }
  await batch.commit();
  if (mine.length) {
    const result = await adminAuth.deleteUsers(mine.map((s) => s.id));
    const real = result.errors.filter((e) => e.error?.code !== 'auth/user-not-found');
    if (real.length) console.error('학생 로그인 계정 지우기 실패', real.map((e) => e.error?.message));
    const roster = await rosterRef(classCode).get();
    const labels = mine.filter((s) => roster.get(s.id) !== undefined);
    if (labels.length) await roster.ref.update(Object.fromEntries(labels.map((s) => [s.id, FieldValue.delete()])));
  }
  const studentCount = await syncStudentCount(classSnap, classCode);
  const numbers = mine.map((s) => s.get('number')).sort((a, b) => a - b);
  return { removed: mine.length, sessions, gallery, numbers, studentCount };
}

async function deleteClass(teacherUid, classCode, classSnap, confirmName) {
  const name = String(classSnap.get('name') ?? '');
  if (String(confirmName ?? '') !== name) throw new HttpError(400, `반 이름 '${name}'을 그대로 넣어 주세요.`);
  // 표시: 지우는 중 (학생 로그인 막힘, 실패하면 다시 눌러 이어서)
  await classSnap.ref.update({ deleting: true, deletingAt: FieldValue.serverTimestamp() });

  // 학생 uid 목록은 학생 문서를 지우기 전에 모아 둠 (로그인 계정 지우기용)
  const studentSnap = await db.collection('students').where('classCode', '==', classCode).select().get();
  const uids = studentSnap.docs.map((d) => d.id);

  // 1) 감상 세션 (표시 marks · 루미 대화 chat · 고친 글 revisions는 세션 문서 안의 칸이라 함께 지워짐)
  const sessions = await deleteWhere('sessions', 'classCode', classCode);
  // 2) 갤러리 글
  const gallery = await deleteWhere('gallery', 'classCode', classCode);
  // 2-1) 별명 기록
  await deleteWhere('nicknameHistory', 'classCode', classCode);
  // 3) 학생 문서 + PIN 해시
  const students = await deleteWhere('students', 'classCode', classCode, (d) => [db.doc(`studentSecrets/${d.id}`)]);
  // 4) 학생 로그인 계정 (맞춤 토큰으로 들어온 적이 있으면 Auth 사용자가 있음. 없는 uid는 그냥 넘어감)
  for (let i = 0; i < uids.length; i += 1000) {
    const result = await adminAuth.deleteUsers(uids.slice(i, i + 1000));
    const real = result.errors.filter((e) => e.error?.code !== 'auth/user-not-found');
    if (real.length) {
      console.error('학생 로그인 계정 지우기 실패', real.map((e) => e.error?.message));
      throw new HttpError(500, '학생 로그인 계정을 다 지우지 못했어요. [반 삭제]를 다시 누르면 이어서 지워요.');
    }
  }
  // 5) 선생님 메모 이름, 마지막에 반 문서
  await rosterRef(classCode).delete();
  await classSnap.ref.delete();
  return { students, sessions, gallery };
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
  const classCode = String(body.classCode || body.classId || '').trim().toUpperCase();
  const classSnap = await requireOwnClass(teacher.uid, classCode);

  if (action === 'deleteClass') {
    // 학생 uid 목록을 다시 모으므로, 이어서 지울 때(deleting: true)는 이미 지운 학생 계정은 빠짐 → 남은 것만 지움
    const deleted = await deleteClass(teacher.uid, classCode, classSnap, body.confirmName);
    return { ok: true, deleted };
  }

  if (action === 'removeStudents') {
    return { ok: true, ...(await removeStudents(classCode, classSnap, body.uids)) };
  }

  if (action === 'createStudents') {
    const numbers = checkedNumbers(body.numbers);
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

  if (action === 'setNickname') {
    const nick = cleanNickname(body.nickname);
    if (nick === String(studentSnap.get('nickname') ?? '')) return { ok: true, nickname: nick, same: true };
    await checkNickname(classCode, uid, nick);
    await saveNickname(studentSnap, nick, 'teacher');
    return { ok: true, nickname: nick };
  }

  if (action === 'resetPin' || action === 'unlock') {
    const batch = db.batch();
    addStudentOp(batch, action, studentSnap.ref);
    await batch.commit();
    return action === 'resetPin' ? { classCode, number, pin: newPin() } : { ok: true };
  }

  throw new HttpError(400, '알 수 없는 작업이에요.');
});

export const config = { path: '/api/teacher' };
