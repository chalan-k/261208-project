// ⑦ 완성 → 우리 반 갤러리에 올리기
// - 반 갤러리가 열려 있으면 "갤러리에 올릴까요?" (교사 설정이 '자동'이면 바로 올림)
// - 갤러리 화면 자체는 다음 단계(gallery.html)에서 만듦
import { esc, paragraphs } from '../lib/dom.js'
import * as store from '../lib/store.js'
import { addedPart } from './writeFinal.js'
import { displayTitle } from '../lib/artwork.js'

export function mount(ctx) {
  const { activity, session, artwork, cls, student } = ctx
  const first = session.firstEssay ?? ''
  const added = addedPart(first, session.finalEssay)

  activity.innerHTML = `
    <h2 tabindex="-1">⑦ 감상문 완성!</h2>
    <p class="activity__lead">🎉 그림 속 근거를 찾아 쓴 나만의 감상문이에요.</p>
    <p class="art-title art-title--small">「${esc(displayTitle(artwork))}」 ${esc(artwork.artist)}</p>
    <article class="final-essay" aria-label="완성한 감상문">
      <div class="final-essay__first">${paragraphs(first)}</div>
      ${added ? `<div class="final-essay__added">${paragraphs(added)}</div>` : ''}
    </article>
    <div class="gallery-box" aria-live="polite"></div>
    <div class="activity__actions">
      <button type="button" class="btn btn--secondary btn--block" data-home>처음 화면으로</button>
    </div>`

  const box = activity.querySelector('.gallery-box')

  function showPosted() {
    box.innerHTML = `
      <p class="notice notice--ok">🖼️ 우리 반 갤러리에 올렸어요.</p>
      <a class="btn btn--secondary btn--block" href="/gallery.html">우리 반 갤러리 보러 가기</a>`
  }

  async function post() {
    try {
      await store.postToGallery(session, student)
      showPosted()
    } catch (err) {
      console.error(err)
      ctx.notify('인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
    }
  }

  async function renderGalleryBox() {
    if (!cls.gallery?.open) {
      box.innerHTML = ''
      return
    }
    if (await store.isInGallery(session.id)) return showPosted()
    if (cls.gallery.postMode === 'auto') return post()
    box.innerHTML = `
      <div class="ask">
        <p>우리 반 갤러리에 올려서 친구들과 나눌까요?</p>
        <div class="row">
          <button type="button" class="btn btn--primary" data-post>올릴래요</button>
          <button type="button" class="btn btn--ghost" data-skip>안 올릴래요</button>
        </div>
      </div>`
  }

  activity.addEventListener('click', (e) => {
    if (e.target.closest('[data-post]')) post()
    else if (e.target.closest('[data-skip]')) box.innerHTML = `<p class="notice">갤러리에 올리지 않았어요.</p>`
    else if (e.target.closest('[data-home]')) ctx.goHome()
  })

  renderGalleryBox()
}
