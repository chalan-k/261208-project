// 작품이 학생에게 보여 줄 준비가 됐는지 (편집 서랍 맨 위 "학생 화면 준비: …이(가) 비어 있어요")
// 기준(넷 다 있으면 안내 없음):
//   1) 한글 제목
//   2) 작품 설명 (description, 학년에 맞는 것이 없으면 다른 학년 것도 인정) — 검수 단계는 없음
//   3) 보이는 것 메모(aiContext)
//   4) 카드 부분 영역 (처음 값 그대로면 아직 고르지 않은 것으로 봄)
import { DEFAULT_CROP } from '../lib/crop.js'
import { descriptionFor } from '../lib/description.js'

const sameCrop = (a, b) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(Number(a?.[k]) - b[k]) < 0.0005)

/**
 * @returns {{ key: 'title'|'description'|'aiContext'|'crop', label: string }[]} 빠진 것 (없으면 빈 배열)
 */
export function missingParts(a, gradeLevel = 4) {
  const out = []
  if (!/[가-힣]/.test(a.titleKo || a.title || '')) out.push({ key: 'title', label: '한글 제목' })
  if (!descriptionFor(a, gradeLevel)?.lead) out.push({ key: 'description', label: '작품 설명' })
  if (!String(a.aiContext ?? '').trim()) out.push({ key: 'aiContext', label: '보이는 것 메모' })
  if (!a.cardCrop || sameCrop(a.cardCrop, DEFAULT_CROP)) out.push({ key: 'crop', label: '카드 부분 영역' })
  return out
}
