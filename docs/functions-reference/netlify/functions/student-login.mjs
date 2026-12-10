// netlify/functions/student-login.mjs
// 학생 입장: 반 코드 + 번호 + PIN 4자리 → Firebase 맞춤 토큰 발급
// 브라우저: const { token } = await post('/api/student-login', { classCode, number, pin });
//           await signInWithCustomToken(auth, token);

import { timingSafeEqual } from 'node:crypto';
import { db, adminAuth, FieldValue, Timestamp, handler, HttpError } from '../lib/admin.mjs';
import { studentUid, hashPin } from '../lib/pin.mjs';

const MAX_FAIL = 5;
const LOCK_MINUTES = 5;
const FAIL_MSG = '반 코드, 번호, 비밀번호를 다시 확인해 주세요.';

export default handler(async (req, body) => {
  const classCode = String(body.classCode || '').trim().toUpperCase();
  const number = Number(body.number);
  const pin = String(body.pin || '');

  if (!/^[A-Z0-9]{4,8}$/.test(classCode) || !Number.isInteger(number) || number < 1 || number > 40 || !/^\d{4}$/.test(pin)) {
    throw new HttpError(400, FAIL_MSG);
  }

  const uid = studentUid(classCode, number);
  const [studentSnap, secretSnap] = await Promise.all([
    db.doc(`students/${uid}`).get(),
    db.doc(`studentSecrets/${uid}`).get(),
  ]);
  if (!studentSnap.exists || !secretSnap.exists) throw new HttpError(401, FAIL_MSG);
  if (studentSnap.get('active') === false) throw new HttpError(403, '선생님께 말씀드려 주세요.');

  const secret = secretSnap.data();
  const now = Date.now();
  if (secret.lockedUntil && secret.lockedUntil.toMillis() > now) {
    throw new HttpError(429, `잠깐 쉬었다가 ${LOCK_MINUTES}분 뒤에 다시 해 봐요. 선생님께 말해도 돼요.`);
  }

  const ok = timingSafeEqual(
    Buffer.from(hashPin(pin, secret.pinSalt), 'hex'),
    Buffer.from(secret.pinHash, 'hex'),
  );

  if (!ok) {
    const failed = (secret.failedCount || 0) + 1;
    await secretSnap.ref.update(
      failed >= MAX_FAIL
        ? { failedCount: 0, lockedUntil: Timestamp.fromMillis(now + LOCK_MINUTES * 60_000) }
        : { failedCount: failed },
    );
    throw new HttpError(401, FAIL_MSG);
  }

  await Promise.all([
    secretSnap.ref.update({ failedCount: 0, lockedUntil: null }),
    studentSnap.ref.update({ lastLoginAt: FieldValue.serverTimestamp() }),
  ]);

  // 토큰 안의 값은 보안 규칙에서 request.auth.token.role / classCode / number 로 쓰임
  const token = await adminAuth.createCustomToken(uid, { role: 'student', classCode, number });
  return { token, needsNickname: !studentSnap.get('nickname') };
});

export const config = { path: '/api/student-login' };
