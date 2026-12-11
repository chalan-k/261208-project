// 교과서 명화 목록 (public/presets/artworks.json, scripts/build-textbook-presets.mjs가 만듦)
import { DEFAULT_CROP } from '../lib/crop.js'

const PRESETS_URL = '/presets/artworks.json'
let cache = null

export async function loadPresets() {
  if (cache) return cache
  try {
    const res = await fetch(PRESETS_URL)
    cache = res.ok ? await res.json() : []
  } catch {
    cache = []
  }
  return cache
}

/** 교과서 명화 → artworks 문서에 넣을 값 (처음 켜거나 저장할 때 만듦, presetId로 다시 찾음) */
export function presetToArtwork(p) {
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
    intro: { g34: '', g56: '', reviewed: { g34: false, g56: false } },
  }
}
