// netlify/lib/pin.mjs – 학생 ID와 PIN 해시 (student-login, student-pin, teacher 함수가 함께 씀)
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

// 반 코드: 영문 대문자+숫자 4~8자 (교사 화면에서 만드는 코드는 6자)
export const CLASS_CODE_RE = /^[A-Z0-9]{4,8}$/;

// 처음 비밀번호: 모든 학생이 같음. 1234로도 바로 들어갈 수 있고, 바꾸기는 학생이 고름(학생 화면 [내 정보])
// mustChangePin 칸은 남겨 두지만 로그인 흐름에서는 보지 않음 (결정사항 30)
export const DEFAULT_PIN = '1234';

// 학생 번호: 1~99 (번호 묶음으로 만듦, 예: 1~10, 51~60)
export const MIN_NUMBER = 1;
export const MAX_NUMBER = 99;
export const isStudentNumber = (n) => Number.isInteger(n) && n >= MIN_NUMBER && n <= MAX_NUMBER;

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

/** PIN이 저장된 해시와 맞는지 (망가진 해시는 길이가 달라 '틀림') */
export function pinMatches(pin, secret) {
  const a = Buffer.from(hashPin(pin, secret.pinSalt || ''), 'hex');
  const b = Buffer.from(secret.pinHash || '', 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** 학생이 새로 만드는 비밀번호로 쓸 수 없는 것: 숫자 4자리가 아님, 같은 숫자 4개(0000, 1111…), 1234, 4321 */
export function weakPinReason(pin) {
  if (!/^\d{4}$/.test(pin)) return '비밀번호는 숫자 4자리로 만들어요.';
  if (/^(\d)\1{3}$/.test(pin)) return '같은 숫자 4개는 쓸 수 없어요. 다른 숫자를 섞어 주세요.';
  if (pin === '1234' || pin === '4321') return '1234나 4321은 너무 쉬워요. 다른 숫자로 만들어 주세요.';
  return null;
}
