// 서버 함수(/api/*) 부르기
// - 로그인한 사용자가 있으면 ID 토큰을 Authorization: Bearer 헤더로 붙여 보냄
// - 실패하면 서버가 보낸 안내 문장을 담은 ApiError를 던짐
import { getFirebaseAuth } from './firebase.js'

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function callApi(name, body = {}) {
  const user = getFirebaseAuth().currentUser
  const headers = { 'Content-Type': 'application/json' }
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`

  let res
  try {
    res = await fetch(`/api/${name}`, { method: 'POST', headers, body: JSON.stringify(body) })
  } catch {
    throw new ApiError(0, '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
  }

  const isJson = (res.headers.get('content-type') || '').includes('application/json')
  const data = isJson ? await res.json().catch(() => ({})) : {}
  if (res.ok && isJson) return data

  // 서버 함수가 없으면(npm run dev로만 실행 등) JSON이 아닌 응답이 옴
  if (!isJson || res.status === 404) {
    throw new ApiError(res.status, '서버 기능에 연결하지 못했어요. npx netlify dev로 실행했는지 확인해 주세요.')
  }
  throw new ApiError(res.status, data.error || '잠깐 문제가 생겼어요. 다시 해 볼까요?')
}
