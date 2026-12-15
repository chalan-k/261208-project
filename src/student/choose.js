// ① 작품 고르기
// - 보여 줄 작품은 반 설정(고른 작품만 / 내 작품 전체 / 무작위)에 따라 학생 화면이 정함 (src/lib/showArtworks.js)
// - 카드: 교사가 정한 포커스(focus, 예전 cardCrop)가 다 보이는 카드 → 누르면 뒤집혀 전체 그림. 한 번에 8장까지
//   보여 줄 작품이 8점보다 많으면 학생 ID + 오늘 날짜 시드로 8장 → [다른 카드 8장 보기]로 다음 8장
// - 목록: 8점보다 많거나 반 설정이 "카드 + 전체 목록"이면 [전체 목록에서 고르기]
// - 제목·작가는 숨김 ("작품 1, 작품 2…")
// - sessions.chooseMethod: "card"(모든 작품이 카드로 나온 경우) / "random_card"(무작위로 뽑힌 카드에서) / "list"
// - 맨 위 "하던 감상" 줄: 하는 중인 내 감상(최대 5개) — 썸네일 + 제목(소개 글을 본 뒤에만) + 단계 + 마지막 저장 시각
//   오늘 카드에 안 나온 그림도 여기서 이어서 할 수 있음. 교사가 우리 반 작품에서 뺀 그림은 회색 "선생님이 내린 그림이에요"(열 수 없음)
// - 하던 감상이 있는 그림의 카드에는 "이어서 하기" 띠. 고르면 [이어서 하기](기본) / [처음부터 다시 하기]
import { now, getArtwork } from '../lib/store.js'
import { esc } from '../lib/dom.js'
import { displayTitle } from '../lib/artwork.js'
import { choiceBox } from '../components/confirmBox.js'
import { stepLabel, sawIntro, inClassArtworks } from '../lib/sessionState.js'
import { seoulDayKey, toMs } from '../lib/seoulDay.js'
import { sizedImage, artImgAttrs, localThumb } from '../lib/image.js'
import { fitCrop, focusOf } from '../lib/crop.js'
import { pickCards, MAX_CARDS } from '../lib/showArtworks.js'

export const CHOOSING_KEY = 'gcn:startedAt'

const SMALL = 960 // 카드·미리보기용 그림 너비 (카드는 일부분을 크게 보여 주므로 큰 그림)
const THUMB = 500 // 전체 목록 썸네일

const TIME = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false })
const DATE = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' })
/** "오늘 13:05" / "12월 11일 13:05" (한국 시간) */
function savedAt(ts) {
  const t = toMs(ts)
  if (!t) return ''
  const day = seoulDayKey(t) === seoulDayKey(Date.now()) ? '오늘' : DATE.format(new Date(t))
  return `${day} ${TIME.format(new Date(t))}`
}

export function mount(ctx) {
  const { art, activity, cls, artworks } = ctx
  if (!sessionStorage.getItem(CHOOSING_KEY)) sessionStorage.setItem(CHOOSING_KEY, String(now()))

  // ── 하던 감상 (위 줄 + 카드의 "이어서 하기" 띠)
  let doing = [] // [{ session, artwork, removed }]
  const doingByArtwork = () => new Map(doing.filter((d) => !d.removed).map((d) => [d.session.artworkId, d.session]))
  art.innerHTML = '<section class="doing" data-doing aria-labelledby="doing-title" hidden></section><div data-cards></div>'
  const doingBox = art.querySelector('[data-doing]')
  const cardsBox = art.querySelector('[data-cards]')

  async function loadDoing() {
    try {
      const sessions = await ctx.listDoing()
      const known = new Map(artworks.map((a) => [a.id, a]))
      doing = await Promise.all(
        sessions.map(async (session) => {
          const artwork = known.get(session.artworkId) ?? (await getArtwork(session.artworkId).catch(() => null))
          return { session, artwork, removed: !inClassArtworks(cls, artwork) }
        }),
      )
    } catch (err) {
      console.error(err)
      doing = []
    }
    renderDoing()
    applyRibbons()
  }

  function renderDoing() {
    doingBox.hidden = !doing.length
    if (!doing.length) return (doingBox.innerHTML = '')
    doingBox.innerHTML = `
      <h2 class="doing__title" id="doing-title">하던 감상 <span class="sub">${doing.length}개 · 누르면 이어서 할 수 있어요</span></h2>
      <ul class="doing__list">${doing
        .map(({ session: s, artwork: a, removed }) => {
          const idx = artworks.findIndex((x) => x.id === s.artworkId)
          const title = a && sawIntro(s) ? displayTitle(a) : idx >= 0 ? `작품 ${idx + 1}` : '그림'
          return `<li><button type="button" class="doing-item ${removed ? 'is-removed' : ''}" data-doing-id="${esc(s.id)}" ${removed ? 'disabled' : ''}>
            ${a ? `<img class="doing-item__thumb" ${artImgAttrs(a, { remote: sizedImage(a.imageUrl, 250), title })} alt="">` : '<span class="doing-item__thumb"></span>'}
            <span class="doing-item__text">
              <span class="doing-item__name">${esc(title)}</span>
              <span class="doing-item__step">${removed ? '선생님이 내린 그림이에요' : esc(stepLabel(s.status))}</span>
              <span class="doing-item__time">${s.updatedAt ? `마지막 저장 ${esc(savedAt(s.updatedAt))}` : ''}</span>
            </span>
          </button></li>`
        })
        .join('')}</ul>`
  }

  function applyRibbons() {
    const ids = doingByArtwork()
    art.querySelectorAll('[data-cards] [data-id]').forEach((b) => {
      const on = ids.has(b.dataset.id)
      b.classList.toggle('has-doing', on)
      const host = b.querySelector('.card__front') ?? b
      let ribbon = host.querySelector('.card__ribbon')
      if (on && !ribbon) host.insertAdjacentHTML('beforeend', '<span class="card__ribbon">이어서 하기</span>')
      else if (!on && ribbon) ribbon.remove()
    })
  }

  /** 하던 감상이 있는 그림을 골랐을 때: [이어서 하기](기본) / [처음부터 다시 하기] */
  async function askResume(session) {
    const v = await choiceBox({
      title: '하던 감상이 있어요',
      message: `${stepLabel(session.status)}. 이어서 할까요?`,
      choices: [
        { value: 'restart', label: '처음부터 다시 하기' },
        { value: 'continue', label: '이어서 하기', primary: true },
      ],
    })
    if (v === 'continue') return ctx.resumeSession(session)
    if (v === 'restart') return ctx.restartSession(session)
  }

  doingBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-doing-id]')
    if (!b || b.disabled) return
    const d = doing.find((x) => x.session.id === b.dataset.doingId)
    if (d && !d.removed) askResume(d.session)
  })
  loadDoing()

  // 선생님이 아직 공개 작품을 고르지 않았을 때 (하던 감상 줄은 위에 그대로)
  if (!artworks.length) {
    cardsBox.innerHTML = '<p class="placeholder">아직 볼 수 있는 그림이 없어요.</p>'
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
        <img alt="" data-art decoding="async">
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
      if (a && img.complete) fitCrop(img.parentElement, img, focusOf(a))
    })
  }

  function renderCards() {
    const picked = pickCards(artworks.map((a) => a.id), ctx.student.uid, page)
    cardsSampled = picked.sampled
    lead.textContent = many
      ? `카드를 눌러 뒤집어 보세요. 그림이 ${artworks.length}점 있어서 8장씩 보여 줘요.`
      : '카드를 눌러 뒤집어 보세요. 마음에 드는 그림을 골라요.'
    cardsBox.innerHTML = `
      <div class="card-grid">
        ${picked.cards
          .map((id) => byId.get(id))
          .map(
            (a) => `
          <button type="button" class="card" data-id="${a.id}" aria-pressed="false"
                  aria-label="${label(a.id)} 카드. 누르면 뒤집혀요.">
            <span class="card__inner">
              <span class="card__face card__front">
                <img class="card__crop" ${artImgAttrs(a, { remote: sizedImage(a.imageUrl, SMALL), title: label(a.id), lazy: false })} alt="" draggable="false">
                <span class="card__tag">${label(a.id)}</span>
              </span>
              <span class="card__face card__back">
                <img ${artImgAttrs(a, { remote: sizedImage(a.imageUrl, SMALL), title: label(a.id) })} alt="" draggable="false">
                <span class="card__tag">${label(a.id)}</span>
              </span>
            </span>
          </button>`,
          )
          .join('')}
      </div>`
    applyRibbons()
    art.querySelectorAll('.card').forEach((card) => {
      const a = artworks.find((x) => x.id === card.dataset.id)
      const img = card.querySelector('.card__crop')
      const refit = () => fitCrop(img.parentElement, img, focusOf(a))
      img.addEventListener('load', refit)
      if (img.complete) refit()
    })
    ro.observe(art)
  }

  function renderList() {
    lead.textContent = '그림을 눌러 크게 보고 골라요.'
    ro.unobserve(art)
    cardsBox.innerHTML = `
      <ul class="thumb-grid">
        ${artworks
          .map(
            (a, i) => `
          <li>
            <button type="button" class="thumb" data-id="${a.id}" aria-pressed="false">
              <img ${artImgAttrs(a, { remote: sizedImage(a.imageUrl, THUMB), title: `작품 ${i + 1}` })} alt="" draggable="false">
              <span>작품 ${i + 1}</span>
            </button>
          </li>`,
          )
          .join('')}
      </ul>`
    applyRibbons()
  }

  function select(id) {
    selectedId = id
    art.querySelectorAll('[data-cards] [data-id]').forEach((b) => {
      const on = b.dataset.id === id
      b.setAttribute('aria-pressed', String(on))
      b.classList.toggle('is-flipped', on && b.classList.contains('card'))
    })
    pickBtn.disabled = !id
    empty.hidden = !!id
    figure.hidden = !id
    if (id) {
      const a = artworks.find((x) => x.id === id)
      // 다시 쓰는 그림 칸: 지난번 실패 표시를 지우고 우리 사이트 썸네일 → 위키미디어 순서로
      figImg.nextElementSibling?.classList.contains('img-missing') && figImg.nextElementSibling.remove()
      figImg.style.display = ''
      delete figImg.dataset.retried
      const remote = sizedImage(a.imageUrl, SMALL)
      figImg.dataset.title = label(id)
      figImg.dataset.fallback = remote
      figImg.src = localThumb(a) || remote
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
    const btn = e.target.closest('[data-cards] [data-id]')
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
      const resume = doingByArtwork().get(selectedId)
      if (resume) return askResume(resume) // 하던 감상이 있는 그림
      pickBtn.disabled = true
      const method = mode === 'list' ? 'list' : ctx.showSampled || cardsSampled ? 'random_card' : 'card'
      Promise.resolve(ctx.startSession(selectedId, method)).finally(() => {
        if (pickBtn.isConnected) pickBtn.disabled = !selectedId // 5개 제한 등으로 시작하지 않았으면 다시 누를 수 있게
      })
    }
  })

  renderCards()

  return () => {
    ro.disconnect()
    art.removeEventListener('click', onArtClick)
    art.innerHTML = ''
  }
}
