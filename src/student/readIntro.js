// ⑤ 작품 설명 읽기
// - 맨 위 글 한 덩어리(화가 소개 + 작품 한 줄 + 다시 보게 하는 질문)
// - 질문 버튼 3~6개: 누르면 답이 펼쳐지고 다시 누르면 접힘 (src/components/descriptionView.js)
// - 어려운 낱말은 점선 밑줄, 누르면 말풍선
// - 맨 아래 "작품 정보와 출처": 화가, 제목, 연도, 소장처, 이미지 출처(credit), 라이선스, 출처 링크 (늘 보임)
// - 학생 학년(3~4 / 5~6)에 맞는 설명 (artworks.description, 없으면 예전 소개 글). 검수 단계는 없음
// - 끝까지 내려야 다음 버튼이 눌러짐, 읽은 시간(introReadMs) 기록 (다른 탭에 있던 시간은 빼고)
import { esc } from '../lib/dom.js'
import { displayTitle, creditLine } from '../lib/artwork.js'
import { descriptionFor } from '../lib/description.js'
import { descriptionHtml, bindDescription } from '../components/descriptionView.js'

/** 학생 학년에 맞는 설명 (없으면 null) */
export function introFor(artwork, gradeLevel) {
  return descriptionFor(artwork, gradeLevel)
}

export function mount(ctx) {
  const { activity, artwork, session } = ctx
  const desc = introFor(artwork, session.gradeLevel ?? 4)
  const row = (label, value) => (value ? `<div><dt>${label}</dt><dd>${value}</dd></div>` : '')

  activity.classList.add('activity--read')
  activity.innerHTML = `
    <div class="read-scroll" tabindex="0" aria-label="작품 설명">
      <h2 tabindex="-1">⑤ 작품 설명</h2>
      <p class="art-title">「${esc(displayTitle(artwork))}」</p>
      ${desc ? descriptionHtml(desc) : `<p class="intro-pending">선생님이 작품 설명을 준비 중이에요.</p>`}
      <section class="art-info" aria-labelledby="art-info-title">
        <h3 id="art-info-title">작품 정보와 출처</h3>
        <dl class="art-meta">
          ${row('화가', esc(artwork.artist))}
          ${row('제목', esc(displayTitle(artwork)) + (artwork.titleOriginal ? ` <span class="muted">(${esc(artwork.titleOriginal)})</span>` : ''))}
          ${row('연도', esc(artwork.year))}
          ${row('소장처', esc(artwork.collection))}
          ${row('이미지 출처', esc(creditLine(artwork)))}
          ${row('라이선스', esc(artwork.license))}
          ${row('출처 링크', artwork.sourceUrl ? `<a href="${esc(artwork.sourceUrl)}" target="_blank" rel="noopener noreferrer">원본 보기 ↗</a>` : '')}
        </dl>
      </section>
      <p class="read-end" data-end>— 끝까지 읽었어요 —</p>
    </div>
    <div class="activity__actions">
      <p class="hint" data-hint aria-live="polite">작품 설명을 끝까지 읽으면 버튼이 눌러져요.</p>
      <button type="button" class="btn btn--primary btn--block" data-next disabled>감상 더해 쓰기 →</button>
    </div>`

  const unbind = desc ? bindDescription(activity, desc) : () => {}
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
    unbind()
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
