// netlify/lib/admin.mjs
// 서버 함수에서 함께 쓰는 Firebase 관리자 SDK 초기화 + 공통 도우미
// 필요한 Netlify 환경 변수 (함수 범위 Functions scope):
//   FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY
// ※ 서비스 계정 JSON 전체를 넣지 않고 세 값만 넣는 이유: 함수 환경 변수 총량 제한(약 4KB)

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      // Netlify에 붙여 넣으면 줄바꿈이 \n 글자로 들어오므로 되돌림
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    }),
  });
}

export const adminAuth = getAuth();
export const db = getFirestore();
export { FieldValue, Timestamp };

// ── 응답 도우미
export function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// 함수 본문을 감싸 오류를 JSON으로 돌려줌
export function handler(fn) {
  return async (req, context) => {
    if (req.method !== 'POST') return json(405, { error: 'POST만 가능해요.' });
    try {
      const body = await req.json().catch(() => ({}));
      return json(200, await fn(req, body, context));
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: e.message });
      console.error(e);
      return json(500, { error: '잠깐 문제가 생겼어요. 다시 해 볼까요?' });
    }
  };
}

// Authorization: Bearer <Firebase ID 토큰> 확인
export async function requireUser(req) {
  const h = req.headers.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new HttpError(401, '로그인이 필요해요.');
  try {
    return await adminAuth.verifyIdToken(token);
  } catch {
    throw new HttpError(401, '다시 로그인해 주세요.');
  }
}

export async function requireStudent(req) {
  const user = await requireUser(req);
  if (user.role !== 'student') throw new HttpError(403, '학생만 쓸 수 있어요.');
  return user; // user.uid, user.classCode, user.number
}

export async function requireTeacher(req) {
  const user = await requireUser(req);
  const t = await db.doc(`teachers/${user.uid}`).get();
  if (!t.exists) throw new HttpError(403, '교사 등록이 필요해요.');
  return user;
}
