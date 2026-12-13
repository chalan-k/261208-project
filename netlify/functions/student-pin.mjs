// netlify/functions/student-pin.mjs
// 학생: PIN 바꾸기 (학생 화면 맨 위 [내 정보] > [PIN 바꾸기], 고르는 것 — 강제 아님)
// 요청: POST /api/student-pin  (Authorization: Bearer <학생 ID 토큰>)  { currentPin: "지금 PIN", newPin: "4자리 숫자" }
// 응답: { ok: true }
// - 지금 PIN이 맞아야 함 (공용 크롬북에 로그인이 남아 있을 때 다른 사람이 바꾸지 못하게). 틀린 횟수는 로그인과 같이 셈(5번 → 5분 잠금)
// - 새 PIN: 숫자 4자리, 같은 숫자 4개(0000·1111…)·1234·4321이 아니어야 함
// - 새 솔트·해시 저장 + mustChangePin: false, students 문서에 pinChanged: true (교사 화면 표시용, 서버만 씀)

import { db, Timestamp, handler, HttpError, requireStudent } from '../lib/admin.mjs';
import { secretFor, weakPinReason, pinMatches } from '../lib/pin.mjs';

const MAX_FAIL = 5;
const LOCK_MINUTES = 5;

export default handler(async (req, body) => {
  const user = await requireStudent(req);
  const newPin = String(body.newPin ?? '');
  const reason = weakPinReason(newPin);
  if (reason) throw new HttpError(400, reason);

  const currentPin = String(body.currentPin ?? '');
  if (!/^\d{4}$/.test(currentPin)) throw new HttpError(400, '지금 PIN 4자리를 넣어 주세요.');
  if (currentPin === newPin) throw new HttpError(400, '지금 PIN과 다른 숫자로 만들어 주세요.');

  const studentRef = db.doc(`students/${user.uid}`);
  const secretRef = db.doc(`studentSecrets/${user.uid}`);
  const studentSnap = await studentRef.get();
  if (!studentSnap.exists || studentSnap.get('active') === false) throw new HttpError(403, '선생님께 말씀드려 주세요.');

  // 지금 PIN 확인 (틀린 횟수 기록은 트랜잭션으로)
  const check = await db.runTransaction(async (tx) => {
    const secret = (await tx.get(secretRef)).data() ?? {};
    const now = Date.now();
    if (secret.lockedUntil && secret.lockedUntil.toMillis() > now) return [429, `잠깐 쉬었다가 ${LOCK_MINUTES}분 뒤에 다시 해 봐요.`];
    if (pinMatches(currentPin, secret)) return null;
    const failed = (secret.failedCount || 0) + 1;
    if (failed >= MAX_FAIL) {
      const lockedUntil = Timestamp.fromMillis(now + LOCK_MINUTES * 60_000);
      tx.update(secretRef, { failedCount: 0, lockedUntil });
      tx.update(studentRef, { locked: true, lockedUntil });
      return [429, `잠깐 쉬었다가 ${LOCK_MINUTES}분 뒤에 다시 해 봐요.`];
    }
    tx.update(secretRef, { failedCount: failed });
    return [401, '지금 PIN이 맞지 않아요.'];
  });
  if (check) throw new HttpError(...check);

  const batch = db.batch();
  batch.set(secretRef, secretFor(newPin, { mustChangePin: false }));
  batch.update(studentRef, { pinChanged: true });
  await batch.commit();
  return { ok: true };
});

export const config = { path: '/api/student-pin' };
