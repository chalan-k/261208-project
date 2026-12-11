// 위키미디어 그림 URL을 원하는 너비의 축소본 URL로 바꾸기
// (카드·목록은 작은 그림, 자세히 보기는 큰 그림)
// - 축소본 주소(.../thumb/a/ab/이름/1920px-이름) → 너비만 바꿈
// - 원본 주소(.../commons/a/ab/이름) → 축소본 주소로 바꿈 (원본보다 작은 너비만 요청할 것)
// - 물음표(?) 뒤가 붙은 주소(위키미디어 API가 준 주소, 교과서 명화 목록)는 그대로 씀
//   예) ...Korea-Silla-Cheonmado-02.jpg?utm_content=thumbnail_unscaled = 원본이 요청한 크기보다 작아서 원본을 준 것
//   (예전에는 ? 뒤까지 파일 이름으로 읽어 깨진 주소를 만들었음)
// 위키미디어 주소가 아니면 그대로 돌려줌
const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/'
const THUMB = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/([0-9a-f]\/[0-9a-f]{2}\/[^/?#]+)\/\d+px-[^/?#]+$/
const ORIGINAL = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f]\/[0-9a-f]{2}\/([^/?#]+))$/

export function sizedImage(url, width) {
  const t = THUMB.exec(url || '')
  if (t) return `${COMMONS}thumb/${t[1]}/${width}px-${t[1].split('/').pop()}`
  const o = ORIGINAL.exec(url || '')
  if (o) return `${COMMONS}thumb/${o[1]}/${width}px-${o[2]}`
  return url
}
