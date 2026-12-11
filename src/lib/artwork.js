// 작품 표시 도우미 (학생·교사 화면이 같은 규칙을 씀)

/** 학생에게 보이는 제목: 한글 제목(titleKo)이 있으면 그것, 없으면 title */
export const displayTitle = (a) => (a?.titleKo || a?.title || '').trim()

/** 출처 표기 문구: 교과서 명화에서 가져온 작품은 credit 그대로, 직접 추가한 작품은 정보로 만듦 */
export function creditLine(a) {
  if (!a) return ''
  if (a.credit) return a.credit
  const parts = [a.artist, [displayTitle(a), a.year].filter(Boolean).join(', '), a.collection].filter(Boolean)
  return `${parts.join('. ')}${a.license ? `. 이미지 라이선스: ${a.license}` : ''}`
}
