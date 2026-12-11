// ⑤ 작품 소개 글 읽기
// - 반 학년 수준(3~4 / 5~6)의 소개 글 + 제목·작가·연도·소장처·라이선스·출처
// - 교사가 검수한 소개 글만 보여 줌
// - 출처 표기(credit)와 출처 링크는 소개 글 검수 여부와 상관없이 늘 보여 줌 (저작권·이용 조건 표시)
// - 제목은 한글 제목(titleKo)
// - 끝까지 내려야 다음 버튼이 눌러짐, 읽은 시간(introReadMs) 기록 (다른 탭에 있던 시간은 빼고)
import { esc, paragraphs } from '../lib/dom.js'
import { displayTitle, creditLine } from '../lib/artwork.js'

export function introFor(artwork, gradeLevel) {
  const key = gradeLevel >= 5 ? 'g56' : 'g34'
  const text = String(artwork.intro?.[key] ?? '').trim()
  // 교사가 "검수 완료"를 표시했고 글이 있을 때만 학생에게 보여 줌
  const reviewed = artwork.intro?.reviewed?.[key] === true && text.length > 0
  return { reviewed, text: reviewed ? text : '' }
}

export function mount(ctx) {
  const { activity, artwork, session } = ctx
  const intro = introFor(artwork, session.gradeLevel ?? 4)

  activity.classList.add('activity--read')
  activity.innerHTML = `
    <div class="read-scroll" tabindex="0" aria-label="작품 소개 글">
      <h2 tabindex="-1">⑤ 작품 소개 글</h2>
      <p class="art-title">「${esc(displayTitle(artwork))}」</p>
      <dl class="art-meta">
        <div><dt>작가</dt><dd>${esc(artwork.artist)}</dd></div>
        ${
          intro.reviewed
            ? `<div><dt>연도</dt><dd>${esc(artwork.year)}</dd></div>
               <div><dt>소장처</dt><dd>${esc(artwork.collection)}</dd></div>
               <div><dt>라이선스</dt><dd>${esc(artwork.license)}</dd></div>`
            : ''
        }
        <div><dt>출처</dt><dd>${
          artwork.sourceUrl ? `<a href="${esc(artwork.sourceUrl)}" target="_blank" rel="noopener noreferrer">원본 보기 ↗</a>` : '—'
        }</dd></div>
      </dl>
      <p class="credit-line"><span class="visually-hidden">출처 표기: </span>${esc(creditLine(artwork))}</p>
      ${
        intro.reviewed
          ? `<div class="intro-text">${paragraphs(intro.text)}</div>`
          : `<p class="intro-pending">선생님이 소개 글을 준비 중이에요.</p>`
      }
      <p class="read-end" data-end>— 끝까지 읽었어요 —</p>
    </div>
    <div class="activity__actions">
      <p class="hint" data-hint aria-live="polite">소개 글을 끝까지 읽으면 버튼이 눌러져요.</p>
      <button type="button" class="btn btn--primary btn--block" data-next disabled>감상 더해 쓰기 →</button>
    </div>`

  const scroller = activity.querySelector('.read-scroll')
  const nextBtn = activity.querySelector('[data-next]')
  const hint = activity.querySelector('[data-hint]')

  // 끝까지 내렸는지
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((en) => en.isIntersecting)) {
        nextBtn.disabled = false
        hint.textContent = ''
        io.disconnect()
      }
    },
    { root: scroller, threshold: 1 },
  )
  io.observe(activity.querySelector('[data-end]'))

  // 읽은 시간: 화면이 보이는 동안만 더함
  let since = document.visibilityState === 'visible' ? Date.now() : null
  function commitTime() {
    if (since == null) return
    const add = Date.now() - since
    since = Date.now()
    ctx.save({ introReadMs: (ctx.session.introReadMs ?? 0) + add })
  }
  function onVisibility() {
    if (document.visibilityState === 'hidden') {
      commitTime()
      since = null
    } else {
      since = Date.now()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)

  nextBtn.addEventListener('click', () => {
    commitTime()
    since = null
    nextBtn.disabled = true
    ctx.advance('writingFinal')
  })

  return () => {
    commitTime()
    io.disconnect()
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
