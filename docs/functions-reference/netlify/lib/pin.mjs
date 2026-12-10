// netlify/lib/pin.mjs – 학생 ID와 PIN 해시 (student-login, teacher 함수가 함께 씀)
import { scryptSync } from 'node:crypto';

export function studentUid(classCode, number) {
  return `${classCode}_${String(number).padStart(2, '0')}`;
}

export function hashPin(pin, saltHex) {
  return scryptSync(pin, Buffer.from(saltHex, 'hex'), 32).toString('hex');
}
