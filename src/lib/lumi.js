// 루미와 대화: 서버 함수 /api/lumi-chat
// 대화 기록 저장은 서버가 함 (학생 브라우저는 루미 말을 꾸밀 수 없음)
// 응답: { reply, turn, readyToWrite, done }
import { callApi } from './api.js'

/** 대화 시작: 루미 첫 말 (이미 시작했으면 그대로). 첫 감상 전(phase first)이면 서버가 status를 chatting으로 바꿈 */
export function lumiStart(sessionId, phase = 'first') {
  return callApi('lumi-chat', { sessionId, phase })
}

/** 학생 말 보내기 → 루미 답 */
export function lumiSend(sessionId, phase, message) {
  return callApi('lumi-chat', { sessionId, phase, message })
}
