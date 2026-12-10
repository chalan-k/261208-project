// 로그인 도우미 (교사: 구글 로그인 / 학생: 서버가 준 맞춤 토큰)
import { GoogleAuthProvider, signInWithPopup, signInWithCustomToken, signOut, onAuthStateChanged } from 'firebase/auth'
import { getFirebaseAuth } from './firebase.js'

/** 학생: /api/student-login이 준 토큰으로 로그인 */
export async function signInStudent(token) {
  const { user } = await signInWithCustomToken(getFirebaseAuth(), token)
  return user
}

/** 학생으로 로그인했으면 { uid, classCode, number }, 아니면 null */
export async function getStudentClaims(user) {
  if (!user) return null
  const { claims } = await user.getIdTokenResult()
  return claims.role === 'student' ? { uid: user.uid, classCode: claims.classCode, number: claims.number } : null
}

/** 구글 로그인 (공용 기기에서 다른 사람 계정으로 바로 들어가지 않도록 계정을 매번 고르게 함) */
export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const { user } = await signInWithPopup(getFirebaseAuth(), provider)
  return user
}

export function signOutUser() {
  return signOut(getFirebaseAuth())
}

/** 처음 로그인 상태가 확인될 때까지 기다림 (로그인 안 됐으면 null) */
export function waitForUser() {
  const auth = getFirebaseAuth()
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop()
      resolve(user)
    })
  })
}

/** 로그인 오류를 사람이 읽을 문장으로. 사용자가 창을 닫은 경우는 null(안내 안 함) */
export function authErrorMessage(err) {
  switch (err?.code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return null
    case 'auth/popup-blocked':
      return '로그인 창이 막혔어요. 주소창 오른쪽의 팝업 차단을 풀고 다시 눌러 주세요.'
    case 'auth/unauthorized-domain':
      return `이 주소(${location.hostname})는 로그인이 허용되지 않았어요. Firebase 콘솔 > Authentication > 설정 > 승인된 도메인에 추가해 주세요.`
    case 'auth/operation-not-allowed':
      return 'Firebase 콘솔 > Authentication에서 Google 로그인을 사용 설정해 주세요.'
    case 'auth/network-request-failed':
      return '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?'
    default:
      return '로그인하지 못했어요. 잠시 뒤 다시 해 주세요.'
  }
}
