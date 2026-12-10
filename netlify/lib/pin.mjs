// netlify/lib/pin.mjs – 학생 ID와 PIN 해시 (student-login, teacher 함수가 함께 씀)
import { scryptSync } from 'node:crypto';

// 반 코드: 영문 대문자+숫자 4~8자 (교사 화면에서 만드는 코드는 6자)
export const CLASS_CODE_RE = /^[A-Z0-9]{4,8}$/;

export function studentUid(classCode, number) {
  return `${classCode}_${String(number).padStart(2, '0')}`;
}

export function hashPin(pin, saltHex) {
  return scryptSync(pin, Buffer.from(saltHex, 'hex'), 32).toString('hex');
}
