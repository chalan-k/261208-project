// 작품 그림 주소와 <img> 불러오기
//
// 1) 위키미디어 그림 URL → 원하는 너비의 축소본 URL (sizedImage)
//    - 위키미디어는 정해진 너비(STEPS)만 만들어 줌. 다른 너비(예: 400px)는 HTTP 400·429로 거절
//      → 요청한 너비를 가장 가까운 큰 표준 너비로 올림 (예전 작품 탭은 400px을 불러 [예시 작품] 8점이 깨졌음)
//    - 축소본 주소(.../thumb/a/ab/이름/1920px-이름) → 너비만 바꿈
//    - 원본 주소(.../commons/a/ab/이름) → 축소본 주소로 바꿈
//    - 위키미디어 API가 준 주소(물음표 뒤 utm_…, 교과서 명화 목록):
//        · 그 축소본보다 작은 너비만 바꿈 (더 크게는 원본이 작을 수 있어서 그대로 둠. larger: true면 바꿈 → 실패 대비 원래 주소를 따로 둘 것)
//        · thumbnail_unscaled(원본이 이미 작음)는 그대로
//    - 위키미디어 주소가 아니면 그대로
// 2) 카드·선반·목록의 작은 그림은 우리 사이트에 미리 받아 둔 public/presets/thumbs/{presetId}.jpg를 먼저 씀
//    (scripts/download-thumbs.mjs). 없으면 위키미디어 주소로 (artImgAttrs)
// 3) data-art가 붙은 <img>는 불러오기에 실패하면: 대신 쓸 주소(data-fallback) → 2초 뒤 한 번 더 → 회색 칸에 제목(data-title)
//    (이 파일을 불러오면 문서 전체에 한 번 걸림)
import { esc } from './dom.js'

const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/'
// https://w.wiki/GHai (위키미디어 표준 축소본 너비)
const STEPS = [20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840]
// upload.·thumb. 둘 다, 축소본(thumb/…/NNNpx-이름)·원본, 물음표 뒤(API 주소)까지
const WM = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(thumb\/)?([0-9a-f]\/[0-9a-f]{2}\/([^/?#]+))(?:\/(\d+)px-[^/?#]+)?(\?[^#]*)?$/

/** 위키미디어가 만들어 주는 너비로 올림 */
export const snapWidth = (w) => STEPS.find((s) => s >= w) ?? STEPS[STEPS.length - 1]

export function sizedImage(url, width, { larger = false } = {}) {
  const m = WM.exec(url || '')
  if (!m) return url
  const [, isThumb, path, name, current, query] = m
  if (isThumb && !current) return url // 이상한 축소본 주소
  const w = snapWidth(width)
  if (query) {
    if (/unscaled/.test(query)) return url
    if (current && w >= Number(current) && !larger) return url
  }
  return `${COMMONS}thumb/${path}/${w}px-${name}`
}

/** 우리 사이트에 받아 둔 카드용 그림 (교과서 명화만) */
export const localThumb = (artwork) => (artwork?.presetId ? `/presets/thumbs/${artwork.presetId}.jpg` : '')

/**
 * 작품 그림 <img>의 속성 문자열
 * @param {{ src: string, fallback?: string, title?: string, lazy?: boolean }} o
 *   src: 먼저 불러올 주소, fallback: 실패하면 쓸 주소, title: 끝내 못 불러오면 회색 칸에 쓸 글
 */
export function imgAttrs({ src, fallback = '', title = '', lazy = true }) {
  const first = src || fallback
  return [
    `src="${esc(first)}"`,
    'data-art',
    fallback && fallback !== first ? `data-fallback="${esc(fallback)}"` : '',
    `data-title="${esc(title)}"`,
    lazy ? 'loading="lazy"' : '',
    'decoding="async"',
  ]
    .filter(Boolean)
    .join(' ')
}

/** 카드·선반·목록 그림: 우리 사이트 썸네일 → 없으면 위키미디어(width 너비) */
export function artImgAttrs(artwork, { width = 500, title = '', lazy = true, remote } = {}) {
  const wm = remote ?? sizedImage(artwork?.thumbUrl || artwork?.imageUrl, width)
  return imgAttrs({ src: localThumb(artwork) || wm, fallback: wm, title, lazy })
}

// ── 불러오기 실패 처리 (error는 거품이 일지 않아 capture로 받음)
function showMissing(img) {
  if (img.nextElementSibling?.classList.contains('img-missing')) return
  const title = img.dataset.title || ''
  const box = document.createElement('span')
  box.className = 'img-missing'
  box.setAttribute('role', 'img')
  box.setAttribute('aria-label', title ? `${title}, 그림을 불러오지 못했어요` : '그림을 불러오지 못했어요')
  box.textContent = title || '그림을 불러오지 못했어요'
  img.style.display = 'none' // 전체 [hidden] 규칙이 없고 칸마다 img에 display를 주므로 직접
  img.after(box)
  const host = img.parentElement
  if (host && getComputedStyle(host).position === 'static') host.classList.add('img-missing-host')
  img.dispatchEvent(new CustomEvent('art-missing', { bubbles: true }))
}

function onArtError(e) {
  const img = e.target
  if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-art')) return
  if (!img.getAttribute('src')) return // 주소가 빈 칸(아직 안 정함)도 error가 남 → 무시
  const fallback = img.dataset.fallback
  if (fallback) {
    delete img.dataset.fallback
    if (fallback !== img.src) return void (img.src = fallback)
  }
  if (!img.dataset.retried) {
    img.dataset.retried = '1'
    const again = img.src
    setTimeout(() => {
      // 같은 주소를 다시 넣으면 다시 불러옴 (src를 지우면 그 자체로 error가 나서 바로 회색 칸이 됐음)
      if (img.isConnected) img.src = again
    }, 2000)
    return
  }
  showMissing(img)
}

if (typeof document !== 'undefined' && !window.__artImgErrors) {
  window.__artImgErrors = true
  document.addEventListener('error', onArtError, true)
}
