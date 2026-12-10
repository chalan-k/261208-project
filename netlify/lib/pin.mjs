// netlify/lib/pin.mjs – 학생 ID와 PIN 해시 (student-login, student-pin, teacher 함수가 함께 씀)
import { scryptSync, randomBytes } from 'node:crypto';

// 반 코드: 영문 대문자+숫자 4~8자 (교사 화면에서 만드는 코드는 6자)
export const CLASS_CODE_RE = /^[A-Z0-9]{4,8}$/;

// 처음 비밀번호: 모든 학생이 같음 → 처음 들어올 때 학생이 새 비밀번호를 만들어야 함 (mustChangePin)
export const DEFAULT_PIN = '1234';

export function studentUid(classCode, number) {
  return `${classCode}_${String(number).padStart(2, '0')}`;
}

export function hashPin(pin, saltHex) {
  return scryptSync(pin, Buffer.from(saltHex, 'hex'), 32).toString('hex');
}

/** studentSecrets 문서 내용 (새 솔트로 해시) */
export function secretFor(pin, { mustChangePin }) {
  const pinSalt = randomBytes(16).toString('hex');
  return { pinSalt, pinHash: hashPin(pin, pinSalt), failedCount: 0, lockedUntil: null, mustChangePin };
}

/** 학생이 새로 만드는 비밀번호로 쓸 수 없는 것: 숫자 4자리가 아님, 같은 숫자 4개(0000, 1111…), 1234, 4321 */
export function weakPinReason(pin) {
  if (!/^\d{4}$/.test(pin)) return '비밀번호는 숫자 4자리로 만들어요.';
  if (/^(\d)\1{3}$/.test(pin)) return '같은 숫자 4개는 쓸 수 없어요. 다른 숫자를 섞어 주세요.';
  if (pin === '1234' || pin === '4321') return '1234나 4321은 너무 쉬워요. 다른 숫자로 만들어 주세요.';
  return null;
}
