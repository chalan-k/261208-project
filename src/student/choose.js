// ① 작품 고르기
// - 보여 줄 작품은 반 설정(고른 작품만 / 내 작품 전체 / 무작위)에 따라 학생 화면이 정함 (src/lib/showArtworks.js)
// - 카드: 교사가 정한 부분(cardCrop)만 보이는 카드 → 누르면 뒤집혀 전체 그림. 한 번에 8장까지
//   보여 줄 작품이 8점보다 많으면 학생 ID + 오늘 날짜 시드로 8장 → [다른 카드 8장 보기]로 다음 8장
// - 목록: 8점보다 많거나 반 설정이 "카드 + 전체 목록"이면 [전체 목록에서 고르기]
// - 제목·작가는 숨김 ("작품 1, 작품 2…")
// - sessions.chooseMethod: "card"(모든 작품이 카드로 나온 경우) / "random_card"(무작위로 뽑힌 카드에서) / "list"
import { now } from '../lib/store.js'
import { sizedImage } from '../lib/image.js'
import { fitCrop, normalizeCrop } from '../lib/crop.js'
import { pickCards, MAX_CARDS } from '../lib/showArtworks.js'

export const CHOOSING_KEY = 'gcn:startedAt'

const SMALL = 960 // 카드·미리보기용 그림 너비 (카드는 일부분을 크게 보여 주므로 큰 그림)
const THUMB = 500 // 전체 목록 썸네일

export function mount(ctx) {
  const { art, activity, cls, artworks } = ctx
  if (!sessionStorage.getItem(CHOOSING_KEY)) sessionStorage.setItem(CHOOSING_KEY, String(now()))

  // 선생님이 아직 공개 작품을 고르지 않았을 때
  if (!artworks.length) {
    art.innerHTML = '<p class="placeholder">아직 볼 수 있는 그림이 없어요.</p>'
    activity.innerHTML = `
      <h2 tabindex="-1">① 작품 고르기</h2>
      <p class="activity__lead">선생님이 오늘 볼 그림을 준비하고 있어요. 잠시 뒤에 다시 들어와 주세요.</p>`
    return () => (art.innerHTML = '')
  }

  const many = artworks.length > MAX_CARDS
  const canList = many || cls.chooseMode === 'card_and_list'
  let mode = 'card'
  let page = 0
  let selectedId = null
  let cardsSampled = false
  const label = (id) => `작품 ${artworks.findIndex((a) => a.id === id) + 1}`
  const byId = new Map(artworks.map((a) => [a.id, a]))

  activity.innerHTML = `
    <h2 tabindex="-1">① 작품 고르기</h2>
    <p class="activity__lead" data-lead></p>
    ${
      canList
        ? `<div class="segmented" role="group" aria-label="고르는 방법">
             <button type="button" class="btn" data-mode="card" aria-pressed="true">카드로 고르기</button>
             <button type="button" class="btn" data-mode="list" aria-pressed="false">전체 목록에서 고르기</button>
           </div>`
        : ''
    }
    ${many ? '<button type="button" class="btn btn--secondary" data-more>↻ 다른 카드 8장 보기</button>' : ''}
    <div class="choose-preview">
      <div class="choose-preview__empty">
        <img src="/lumi.svg" alt="" width="96" height="96">
        <p>어떤 그림이 숨어 있을까?</p>
      </div>
      <figure class="choose-preview__figure" hidden>
        <img alt="">
        <figcaption></figcaption>
      </figure>
    </div>
    <div class="activity__actions">
      <button type="button" class="btn btn--primary btn--block" data-pick disabled>이 작품으로 할래요</button>
    </div>`

  const lead = activity.querySelector('[data-lead]')
  const pickBtn = activity.querySelector('[data-pick]')
  const empty = activity.querySelector('.choose-preview__empty')
  const figure = activity.querySelector('.choose-preview__figure')
  const figImg = figure.querySelector('img')
  const figCap = figure.querySelector('figcaption')

  const ro = new ResizeObserver(() => refitCrops())

  function refitCrops() {
    art.querySelectorAll('.card').forEach((card) => {
      const a = artworks.find((x) => x.id === card.dataset.id)
      const img = card.querySelector('.card__crop')
      if (a && img.complete) fitCrop(img.parentElement, img, normalizeCrop(a.cardCrop))
    })
  }

  function renderCards() {
    const picked = pickCards(artworks.map((a) => a.id), ctx.student.uid, page)
    cardsSampled = picked.sampled
    lead.textContent = many
      ? `카드를 눌러 뒤집어 보세요. 그림이 ${artworks.length}점 있어서 8장씩 보여 줘요.`
      : '카드를 눌러 뒤집어 보세요. 마음에 드는 그림을 골라요.'
    art.innerHTML = `
      <div class="card-grid">
        ${picked.cards
          .map((id) => byId.get(id))
          .map(
            (a) => `
          <button type="button" class="card" data-id="${a.id}" aria-pressed="false"
                  aria-label="${label(a.id)} 카드. 누르면 뒤집혀요.">
            <span class="card__inner">
              <span class="card__face card__front">
                <img class="card__crop" src="${sizedImage(a.imageUrl, SMALL)}" alt="" draggable="false">
                <span class="card__tag">${label(a.id)}</span>
              </span>
              <span class="card__face card__back">
                <img src="${sizedImage(a.imageUrl, SMALL)}" alt="" draggable="false">
                <span class="card__tag">${label(a.id)}</span>
              </span>
            </span>
          </button>`,
          )
          .join('')}
      </div>`
    art.querySelectorAll('.card').forEach((card) => {
      const a = artworks.find((x) => x.id === card.dataset.id)
      const img = card.querySelector('.card__crop')
      const refit = () => fitCrop(img.parentElement, img, normalizeCrop(a.cardCrop))
      img.addEventListener('load', refit)
      img.addEventListener('error', () => card.classList.add('is-broken'))
      if (img.complete) refit()
    })
    ro.observe(art)
  }

  function renderList() {
    lead.textContent = '그림을 눌러 크게 보고 골라요.'
    ro.unobserve(art)
    art.innerHTML = `
      <ul class="thumb-grid">
        ${artworks
          .map(
            (a, i) => `
          <li>
            <button type="button" class="thumb" data-id="${a.id}" aria-pressed="false">
              <img src="${sizedImage(a.imageUrl, THUMB)}" alt="" draggable="false" loading="lazy">
              <span>작품 ${i + 1}</span>
            </button>
          </li>`,
          )
          .join('')}
      </ul>`
  }

  function select(id) {
    selectedId = id
    art.querySelectorAll('[data-id]').forEach((b) => {
      const on = b.dataset.id === id
      b.setAttribute('aria-pressed', String(on))
      b.classList.toggle('is-flipped', on && b.classList.contains('card'))
    })
    pickBtn.disabled = !id
    empty.hidden = !!id
    figure.hidden = !id
    if (id) {
      const a = artworks.find((x) => x.id === id)
      figImg.src = sizedImage(a.imageUrl, SMALL)
      figImg.alt = `${label(id)} 전체 그림`
      figCap.textContent = label(id)
    }
  }

  function setMode(next) {
    mode = next
    activity.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)))
    const more = activity.querySelector('[data-more]')
    if (more) more.hidden = mode !== 'card'
    select(null)
    if (mode === 'card') renderCards()
    else renderList()
  }

  art.addEventListener('click', onArtClick)
  function onArtClick(e) {
    const btn = e.target.closest('[data-id]')
    if (!btn) return
    // 같은 카드를 다시 누르면 다시 뒤집기
    select(btn.dataset.id === selectedId ? null : btn.dataset.id)
  }

  activity.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('[data-mode]')
    if (modeBtn && modeBtn.dataset.mode !== mode) setMode(modeBtn.dataset.mode)
    if (e.target.closest('[data-more]')) {
      page += 1
      select(null)
      renderCards()
      art.querySelector('.card')?.focus()
      return
    }
    if (e.target.closest('[data-pick]') && selectedId) {
      pickBtn.disabled = true
      const method = mode === 'list' ? 'list' : ctx.showSampled || cardsSampled ? 'random_card' : 'card'
      ctx.startSession(selectedId, method)
    }
  })

  renderCards()

  return () => {
    ro.disconnect()
    art.removeEventListener('click', onArtClick)
    art.innerHTML = ''
  }
}
