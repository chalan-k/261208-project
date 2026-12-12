// 감상 세션의 상태 (sessions.status) — docs/데이터구조.md
// status 하나가 "하는 중/마침"과 "지금 단계"를 함께 나타냄 (따로 step 칸을 두지 않음)
//   하는 중(doing) = looking(② 자세히 보기) · chatting(③ 루미와 이야기) · writingFirst(④ 첫 감상)
//                    · reading(⑤ 소개 글) · writingFinal(⑥ 감상 더해 쓰기)
//   마침(done)     = done
//   그만둠(dropped) = [처음부터 다시 하기]로 새로 시작해서 그만둔 감상 (문서는 지우지 않음, 어디에도 세지 않음)
import { normalizeArtworkShow } from './showArtworks.js'

export const DOING = ['looking', 'chatting', 'writingFirst', 'reading', 'writingFinal']
export const MAX_DOING = 5 // 학생 한 명이 동시에 하는 감상은 5개까지

export const isDoing = (s) => DOING.includes(s?.status)
export const isDone = (s) => s?.status === 'done'

export const STEP_OF_STATUS = { looking: 2, chatting: 3, writingFirst: 4, reading: 5, writingFinal: 6, done: 7 }
export const STEP_NAMES = ['', '고르기', '자세히 보기', '루미와 이야기', '첫 감상', '소개 글', '감상 더해 쓰기', '갤러리']
const CIRCLED = ['', '①', '②', '③', '④', '⑤', '⑥', '⑦']

/** "② 자세히 보기까지 했어요" */
export function stepLabel(status) {
  const n = STEP_OF_STATUS[status] ?? 2
  return `${CIRCLED[n]} ${STEP_NAMES[n]}까지 했어요`
}

/** 소개 글(작품 정보)을 이미 본 감상인지 → 제목을 보여 줘도 됨 */
export const sawIntro = (s) => ['reading', 'writingFinal', 'done'].includes(s?.status)

/**
 * 이 작품이 지금 우리 반 작품인지 (교사가 내리지 않았는지)
 * - 고른 작품만 / 무작위(선반에서): 선반(artworkShow.artworkIds)에 있어야 함
 * - 내 작품 전체 / 무작위(전체에서): 이 반 선생님의 작품이면 됨
 */
export function inClassArtworks(cls, artwork) {
  if (!artwork) return false
  const show = normalizeArtworkShow(cls)
  const onShelf = show.artworkIds.includes(artwork.id)
  if (show.mode === 'selected' || (show.mode === 'random' && show.randomPool === 'selected')) return onShelf
  return onShelf || artwork.ownerUid === cls.teacherUid
}
