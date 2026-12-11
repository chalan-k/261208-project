// 작품이 학생에게 보여 줄 준비가 됐는지 ("준비 덜 됨" 표시)
// 기준(넷 다 있으면 표시 없음):
//   1) 한글 제목            → 수정 화면의 제목 칸
//   2) 반 학년 수준(3~4 / 5~6)에 맞는 소개 글 + 검수 완료 → 그 학년 소개 글 칸
//   3) 루미 참고 메모       → 루미 참고 메모 칸
//   4) 카드 부분 영역       → 카드용 부분 영역 (처음 값 그대로면 아직 고르지 않은 것으로 봄)
import { DEFAULT_CROP } from '../lib/crop.js'

const sameCrop = (a, b) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(Number(a?.[k]) - b[k]) < 0.0005)

/**
 * @returns {{ key: 'title'|'intro'|'aiContext'|'crop', label: string }[]} 빠진 것 (없으면 빈 배열)
 */
export function missingParts(a, gradeLevel = 4) {
  const introKey = gradeLevel >= 5 ? 'g56' : 'g34'
  const gradeLabel = gradeLevel >= 5 ? '5~6' : '3~4'
  const out = []
  if (!/[가-힣]/.test(a.titleKo || a.title || '')) out.push({ key: 'title', label: '한글 제목' })
  if (!(a.intro?.reviewed?.[introKey] === true && String(a.intro?.[introKey] ?? '').trim())) {
    out.push({ key: 'intro', label: `소개 글 검수(${gradeLabel}학년)`, introKey })
  }
  if (!String(a.aiContext ?? '').trim()) out.push({ key: 'aiContext', label: '루미 참고 메모' })
  if (!a.cardCrop || sameCrop(a.cardCrop, DEFAULT_CROP)) out.push({ key: 'crop', label: '카드 부분 영역' })
  return out
}
