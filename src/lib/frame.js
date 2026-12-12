// 작품 액자 고르기 (② 자세히 보기, ④ 첫 감상, ⑥ 감상 더해 쓰기의 큰 그림) — 모양은 src/styles/theme.css .frame--*
// artworks.frame에 교사가 고른 값이 있으면 그것, 비어 있으면 작품 정보로 자동
//   scroll    족자        : 한국·중국 그림(region 한국/중국, 수묵·채색·동양화)
//   lightwood 밝은 나무   : 일본 판화(region 일본)
//   gold      금박        : 서양, 1850년 이전
//   wood      나무        : 서양, 1850~1910년
//   thin      얇은 검정   : 1910년 이후·추상·연도를 모름·교사가 직접 추가한 작품

export const FRAMES = [
  { value: '', label: '자동' },
  { value: 'scroll', label: '족자' },
  { value: 'lightwood', label: '밝은 나무' },
  { value: 'gold', label: '금박' },
  { value: 'wood', label: '나무' },
  { value: 'thin', label: '얇은 검정' },
]
const KINDS = new Set(FRAMES.map((f) => f.value).filter(Boolean))

/**
 * year 글자에서 연도 읽기: 숫자 4자리(첫 번째) 또는 "18세기 후반" 같은 "~세기"
 * @returns 연도 (모르면 null)
 */
export function yearOf(text) {
  const s = String(text ?? '')
  const four = s.match(/(\d{4})/)
  if (four) return Number(four[1])
  const century = s.match(/(\d{1,2})\s*세기/)
  if (century) {
    const start = (Number(century[1]) - 1) * 100
    if (/후반|말/.test(s)) return start + 75
    if (/중반|중엽/.test(s)) return start + 50
    return start + 25
  }
  const bc = s.match(/(\d{3})\s*년/)
  return bc ? Number(bc[1]) : null
}

const tagList = (a) => [...(a?.tags?.era ?? []), ...(a?.tags?.style ?? []), ...(a?.tags?.material ?? [])].join(' ')

/** @returns 'scroll' | 'lightwood' | 'gold' | 'wood' | 'thin' */
export function pickFrame(artwork) {
  if (!artwork) return 'thin'
  if (KINDS.has(artwork.frame)) return artwork.frame
  if (!artwork.presetId) return 'thin' // 교사가 직접 추가한 작품
  const tags = tagList(artwork)
  const region = String(artwork.region ?? '')
  if (/한국|중국/.test(region) || /수묵|채색|동양화|산수화|풍속화|민화/.test(tags)) return 'scroll'
  if (/일본/.test(region)) return 'lightwood'
  if (/추상/.test(tags)) return 'thin'
  const year = yearOf(artwork.year)
  if (year == null) return 'thin'
  if (year < 1850) return 'gold'
  if (year < 1910) return 'wood'
  return 'thin'
}
