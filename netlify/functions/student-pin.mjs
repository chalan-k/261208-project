// netlify/functions/student-pin.mjs
// 학생: 나만의 비밀번호 만들기 (처음 비밀번호 1234로 들어온 뒤)
// 요청: POST /api/student-pin  (Authorization: Bearer <학생 ID 토큰>)  { newPin: "4자리 숫자" }
// 응답: { ok: true }
// - 숫자 4자리, 같은 숫자 4개(0000·1111…)·1234·4321이 아니어야 함
// - 새 솔트·해시 저장 + mustChangePin: false, students 문서에 pinChanged: true (교사 화면 표시용, 서버만 씀)

import { db, handler, HttpError, requireStudent } from '../lib/admin.mjs';
import { secretFor, weakPinReason } from '../lib/pin.mjs';

export default handler(async (req, body) => {
  const user = await requireStudent(req);
  const newPin = String(body.newPin ?? '');
  const reason = weakPinReason(newPin);
  if (reason) throw new HttpError(400, reason);

  const studentRef = db.doc(`students/${user.uid}`);
  const studentSnap = await studentRef.get();
  if (!studentSnap.exists || studentSnap.get('active') === false) throw new HttpError(403, '선생님께 말씀드려 주세요.');

  const batch = db.batch();
  batch.set(db.doc(`studentSecrets/${user.uid}`), secretFor(newPin, { mustChangePin: false }));
  batch.update(studentRef, { pinChanged: true });
  await batch.commit();
  return { ok: true };
});

export const config = { path: '/api/student-pin' };
