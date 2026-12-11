// [작품] 탭 → [교과서 명화]: 초등 미술 교과서에 자주 나오는 명화 중 저작권이 끝난 작품 (public/presets/artworks.json)
// - 썸네일 격자 + 필터(지역 한국/서양/일본, 시대, 화가) + 검색
// - 누르면 크게 보기 + 정보(작가, 연도, 소장처, 라이선스, 출처) + note가 있으면 "선생님 확인: …"
// - [우리 작품 목록에 추가] → artworks 문서를 새로 만들고(ownerUid = 나) 바로 수정 화면으로
// - 이미 추가한 작품은 presetId로 확인해서 "추가됨"
// 목록 파일은 scripts/build-textbook-presets.mjs로 만듦 (위키미디어 공용, 라이선스 확인)
import { esc } from '../lib/dom.js'
import { DEFAULT_CROP } from '../lib/crop.js'
import { createArtwork } from '../lib/store.js'

const PRESET_URL = '/presets/artworks.json'
const REGIONS = [
  { key: 'all', label: '전체' },
  { key: 'korea', label: '한국', match: (r) => r === '한국' },
  { key: 'west', label: '서양', match: (r) => r === '유럽' || r === '미국' },
  { key: 'japan', label: '일본', match: (r) => r === '일본' },
]

let cache = null
async function loadPresets() {
  if (cache) return cache
  const res = await fetch(PRESET_URL, { cache: 'no-cache' })
  if (!res.ok) throw new Error(`목록 파일을 불러오지 못함 (${res.status})`)
  cache = await res.json()
  return cache
}

const artistKo = (p) => String(p.artist ?? '').replace(/\s*\(.*\)\s*$/, '') // "김홍도 (Kim Hong-do)" → "김홍도"

/**
 * @param host 그릴 곳
 * @param opts.myArtworks 내 작품 (presetId로 "추가됨" 확인)
 * @param opts.onAdded (artwork) 추가한 뒤 (수정 화면 열기)
 */
export async function renderPresetLibrary(host, ctx, { myArtworks, onAdded }) {
  const added = new Map(myArtworks.filter((a) => a.presetId).map((a) => [a.presetId, a]))
  const filter = { region: 'all', era: '', artist: '', text: '' }

  host.innerHTML = '<p class="placeholder-text">교과서 명화를 불러오는 중이에요…</p>'
  let presets
  try {
    presets = await loadPresets()
  } catch (err) {
    console.error(err)
    host.innerHTML = '<p class="form-error">교과서 명화 목록을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.</p>'
    return
  }

  const eras = [...new Set(presets.flatMap((p) => p.tags?.era ?? []))]
  const artists = [...new Set(presets.map(artistKo))].sort((a, b) => a.localeCompare(b, 'ko'))

  host.innerHTML = `
    <p class="help">초등 미술 교과서에 자주 나오는 명화 중 저작권이 끝난 ${presets.length}점이에요. 이미지는 위키미디어 공용에서 가져왔고 라이선스를 확인했어요.
      검색으로 고른 그림이 다른 작품일 수도 있으니, 추가하기 전에 크게 보고 확인해 주세요.</p>
    <div class="toolbar preset-filters">
      <div class="chips" role="group" aria-label="지역">
        ${REGIONS.map((r) => `<button type="button" class="chip" data-region="${r.key}" aria-pressed="${r.key === 'all'}">${r.label}</button>`).join('')}
      </div>
      <label class="visually-hidden" for="pf-era">시대</label>
      <select id="pf-era" class="select"><option value="">시대 전체</option>${eras.map((e) => `<option>${esc(e)}</option>`).join('')}</select>
      <label class="visually-hidden" for="pf-artist">화가</label>
      <select id="pf-artist" class="select"><option value="">화가 전체</option>${artists.map((a) => `<option>${esc(a)}</option>`).join('')}</select>
      <label class="visually-hidden" for="pf-text">찾기</label>
      <input id="pf-text" type="search" placeholder="제목·화가로 찾기" />
    </div>
    <p class="help" data-count></p>
    <ul class="art-grid" data-grid></ul>

    <dialog class="preset-view" data-view aria-labelledby="pv-title">
      <div class="preset-view__inner">
        <figure class="preset-view__art"><img alt="" data-img></figure>
        <div class="preset-view__info">
          <h3 id="pv-title" data-title></h3>
          <p class="sub" data-orig></p>
          <p class="preset-view__note" data-note hidden></p>
          <dl class="preset-meta" data-meta></dl>
          <p class="preset-view__credit" data-credit></p>
          <div class="row">
            <button type="button" class="btn btn--primary" data-add></button>
            <button type="button" class="btn btn--ghost" data-close>닫기</button>
          </div>
        </div>
      </div>
    </dialog>`

  const $ = (sel) => host.querySelector(sel)
  const grid = $('[data-grid]')
  const dialog = $('[data-view]')
  let current = null

  function visible() {
    const q = filter.text.trim().toLowerCase()
    const region = REGIONS.find((r) => r.key === filter.region)
    return presets.filter(
      (p) =>
        (!region.match || region.match(p.region)) &&
        (!filter.era || (p.tags?.era ?? []).includes(filter.era)) &&
        (!filter.artist || artistKo(p) === filter.artist) &&
        (!q || [p.titleKo, p.title, p.artist].some((v) => String(v ?? '').toLowerCase().includes(q))),
    )
  }

  function drawGrid() {
    const list = visible()
    $('[data-count]').textContent = `${list.length}점 · 추가한 작품 ${[...added.keys()].filter((id) => presets.some((p) => p.presetId === id)).length}점`
    grid.innerHTML = list.length
      ? list
          .map(
            (p) => `<li>
              <button type="button" class="art-tile" data-preset="${esc(p.presetId)}">
                <img src="${esc(p.thumbUrl)}" alt="" loading="lazy">
                <span class="art-tile__title">${esc(p.titleKo)}</span>
                <span class="art-tile__artist">${esc(artistKo(p))} · ${esc(p.year)}</span>
                <span class="art-tile__badges">
                  ${added.has(p.presetId) ? '<span class="badge badge--mine">추가됨</span>' : ''}
                  ${p.note ? '<span class="badge badge--check">선생님 확인</span>' : ''}
                </span>
              </button>
            </li>`,
          )
          .join('')
      : '<li class="placeholder-text">찾는 작품이 없어요.</li>'
  }

  function open(p) {
    current = p
    $('[data-img]').src = p.imageUrl
    $('[data-img]').alt = `${p.titleKo}, ${artistKo(p)}`
    $('[data-title]').textContent = p.titleKo
    $('[data-orig]').textContent = p.title
    const note = $('[data-note]')
    note.hidden = !p.note
    note.textContent = p.note ? `선생님 확인: ${p.note}` : ''
    $('[data-meta]').innerHTML = [
      ['작가', p.artist],
      ['연도', p.year],
      ['소장처', p.collection],
      ['시대', (p.tags?.era ?? []).join(', ')],
      ['라이선스', p.license],
      ['출처', `<a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">위키미디어 공용 파일 보기 ↗</a>`],
    ]
      .map(([k, v], i) => `<div><dt>${k}</dt><dd>${i === 5 ? v : esc(v ?? '')}</dd></div>`)
      .join('')
    $('[data-credit]').textContent = p.credit
    const addBtn = $('[data-add]')
    addBtn.disabled = false
    addBtn.textContent = added.has(p.presetId) ? '추가됨 · 고치러 가기' : '우리 작품 목록에 추가'
    dialog.showModal()
    addBtn.focus()
  }

  async function add() {
    const p = current
    if (!p) return
    const existing = added.get(p.presetId)
    if (existing) {
      dialog.close()
      return onAdded(existing)
    }
    const btn = $('[data-add]')
    btn.disabled = true
    btn.textContent = '추가하는 중…'
    const data = {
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
    try {
      const id = await createArtwork(data, ctx.user.uid)
      const artwork = { id, ...data, ownerUid: ctx.user.uid }
      added.set(p.presetId, artwork)
      ctx.notify(`「${p.titleKo}」을(를) 우리 작품 목록에 추가했어요. 카드 영역·루미 메모·소개 글을 채워 주세요.`)
      dialog.close()
      onAdded(artwork)
    } catch (err) {
      console.error(err)
      btn.disabled = false
      btn.textContent = '우리 작품 목록에 추가'
      ctx.notify('추가하지 못했어요. 인터넷 연결과 교사 가입 상태를 확인해 주세요.')
    }
  }

  host.addEventListener('click', (e) => {
    const region = e.target.closest('[data-region]')
    if (region) {
      filter.region = region.dataset.region
      host.querySelectorAll('[data-region]').forEach((b) => b.setAttribute('aria-pressed', String(b === region)))
      return drawGrid()
    }
    const tile = e.target.closest('[data-preset]')
    if (tile) return open(presets.find((p) => p.presetId === tile.dataset.preset))
    if (e.target.closest('[data-add]')) return add()
    if (e.target.closest('[data-close]')) dialog.close()
  })
  // 창 바깥(배경)을 누르면 닫기
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close()
  })
  $('#pf-era').addEventListener('change', (e) => ((filter.era = e.target.value), drawGrid()))
  $('#pf-artist').addEventListener('change', (e) => ((filter.artist = e.target.value), drawGrid()))
  $('#pf-text').addEventListener('input', (e) => ((filter.text = e.target.value), drawGrid()))

  drawGrid()
}
