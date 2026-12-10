// Firebase 초기화 (npm 방식, 모듈러 문법)
// - 설정값은 .env.local의 VITE_FIREBASE_* 에서 읽음
// - 로그인 유지: browserSessionPersistence → 브라우저 탭을 닫으면 로그아웃 (공용 크롬북 대비)
// - 처음 쓸 때 초기화함 (아직 Firebase를 쓰지 않는 화면에는 영향 없음)
import { initializeApp } from 'firebase/app'
import { initializeAuth, browserSessionPersistence, browserPopupRedirectResolver } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
}

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId,
)

let app = null
let auth = null
let db = null

function init() {
  if (app) return
  if (!isFirebaseConfigured) {
    throw new Error('Firebase 설정값이 없어요. .env.local을 확인하고 npm run dev를 다시 시작해 주세요.')
  }
  app = initializeApp(firebaseConfig)
  auth = initializeAuth(app, {
    persistence: browserSessionPersistence,
    popupRedirectResolver: browserPopupRedirectResolver, // 구글 로그인 팝업용
  })
  db = getFirestore(app)
}

export function getFirebaseAuth() {
  init()
  return auth
}

export function getDb() {
  init()
  return db
}
