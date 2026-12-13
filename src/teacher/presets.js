// 교과서 명화 목록 (public/presets/artworks.json, scripts/build-textbook-presets.mjs가 만듦)
// 기본 작품 설명 (public/presets/descriptions.json = presetId → description, scripts/build-descriptions.mjs가 만듦)
// 기본 보이는 것 메모 (public/presets/aicontext.json = presetId → 글, 같은 스크립트가 그림을 직접 보고 만듦, 루미가 봄)
import { DEFAULT_CROP } from '../lib/crop.js'
import { normalizeDescription } from '../lib/description.js'

let cache = null
let descCache = null
let aiContextCache = null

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
  ;[descCache, aiContextCache] = await Promise.all([
    descCache ?? getJson('/presets/descriptions.json', {}),
    aiContextCache ?? getJson('/presets/aicontext.json', {}),
  ])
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
    cardCrop: { ...(p.focus ?? DEFAULT_CROP) },
    focus: p.focus ?? null, // 교과서 명화 목록에 정해 둔 포커스가 있으면 (없으면 자동)
    // 보이는 것 메모: 기본값을 넣고, 기본값도 따로 적어 둠(aiContextDefault) → 선생님이 고치지 않았을 때만 나중에 새 기본값으로 바뀜
    aiContext: aiContextCache?.[p.presetId] ?? '',
    aiContextDefault: aiContextCache?.[p.presetId] ?? '',
    ...(description ? { description } : {}),
  }
}
