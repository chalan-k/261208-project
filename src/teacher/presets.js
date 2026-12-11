// 교과서 명화 목록 (public/presets/artworks.json, scripts/build-textbook-presets.mjs가 만듦)
// 기본 작품 설명 (public/presets/descriptions.json = presetId → description, scripts/build-descriptions.mjs가 만듦)
import { DEFAULT_CROP } from '../lib/crop.js'
import { normalizeDescription } from '../lib/description.js'

let cache = null
let descCache = null

async function getJson(url, fallback) {
  try {
    const res = await fetch(url)
    return res.ok ? await res.json() : fallback
  } catch {
    return fallback
  }
}

export async function loadPresets() {
  cache ??= await getJson('/presets/artworks.json', [])
  return cache
}

/** presetId → 기본 설명 (없으면 빈 객체) */
export async function loadDescriptions() {
  descCache ??= await getJson('/presets/descriptions.json', {})
  return descCache
}

/** 기본 설명 (origin "default"), 없으면 null */
export function defaultDescription(presetId) {
  const d = descCache?.[presetId]
  return d ? normalizeDescription(d, { origin: 'default' }) : null
}

/** 교과서 명화 → artworks 문서에 넣을 값 (처음 담거나 저장할 때 만듦, presetId로 다시 찾음). 기본 설명도 함께 */
export function presetToArtwork(p) {
  const description = defaultDescription(p.presetId)
  return {
    title: p.titleKo, // 학생에게 보이는 제목은 한글
    titleKo: p.titleKo,
    titleOriginal: p.title,
    artist: p.artist,
    year: p.year,
    collection: p.collection,
    imageUrl: p.imageUrl,
    thumbUrl: p.thumbUrl,
    license: p.license,
    sourceUrl: p.sourceUrl,
    credit: p.credit,
    presetId: p.presetId,
    tags: p.tags ?? { era: [], style: [], material: [] },
    region: p.region,
    ...(p.note ? { note: p.note } : {}),
    cardCrop: { ...DEFAULT_CROP },
    aiContext: '',
    ...(description ? { description } : {}),
  }
}
