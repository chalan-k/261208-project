// [갤러리 관리] 탭: 반 갤러리 보기, 숨기기 / 다시 보이기 (기능명세 5-6)
import { esc } from '../lib/dom.js'
import { getArtwork, listGallery, setGalleryHidden } from '../lib/store.js'
import { galleryCardHtml, displayName } from '../components/galleryCard.js'
import { bindMarkedImages } from '../components/markLayer.js'

export async function render(panel, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    panel.innerHTML = `<h2>갤러리 관리</h2><p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요.</p>`
    return
  }

  const nameDisplay = cls.gallery?.nameDisplay ?? 'nickname'
  panel.innerHTML = `
    <h2>갤러리 관리 <span class="sub">${esc(cls.name)} · <span class="mono">${esc(cls.classCode)}</span></span></h2>
    <div class="toolbar">
      <span class="badge ${cls.gallery?.open ? '' : 'badge--off'}">${cls.gallery?.open ? '학생에게 열려 있음' : '학생에게 닫혀 있음'}</span>
      <span class="help">열기·닫기, 올리기 방식, 이름 표시는 [반 설정]에서 바꿔요.</span>
      <span class="toolbar__spacer"></span>
      <a class="btn btn--secondary" href="/gallery.html?class=${encodeURIComponent(cls.classCode)}">학생 화면처럼 크게 보기</a>
    </div>
    <p class="help">숨긴 글은 학생 갤러리에 보이지 않아요(글쓴 학생 본인의 기록은 그대로 남아요). 이름은 교사에게만 별명과 번호가 함께 보여요.</p>
    <div data-list><p class="placeholder-text">불러오는 중이에요…</p></div>`

  const box = panel.querySelector('[data-list]')
  let items = []
  const artworks = new Map()

  async function load() {
    try {
      items = await listGallery(cls.classCode, { includeHidden: true })
    } catch (err) {
      console.error(err)
      box.innerHTML = '<p class="form-error">갤러리를 불러오지 못했어요. 인터넷 연결과 Firestore 보안 규칙을 확인해 주세요.</p>'
      return
    }
    const ids = [...new Set(items.map((i) => i.artworkId))].filter((id) => !artworks.has(id))
    const found = await Promise.all(ids.map((id) => getArtwork(id).catch(() => null)))
    found.forEach((a, i) => a && artworks.set(ids[i], a))
    draw()
  }

  function draw() {
    if (!items.length) {
      box.innerHTML = '<p class="placeholder-text">아직 갤러리에 올라온 감상이 없어요.</p>'
      return
    }
    const hiddenCount = items.filter((i) => i.hidden).length
    box.innerHTML = `
      <p class="help">${items.length}개${hiddenCount ? ` · 숨김 ${hiddenCount}개` : ''}</p>
      <div class="g-grid">
        ${items
          .map((item) =>
            galleryCardHtml(item, {
              artwork: artworks.get(item.artworkId),
              name: `${item.number}번 · ${item.nickname || '별명 없음'}  →  학생에게: ${displayName(item, nameDisplay)}`,
              showTitle: true,
              actions: `<button type="button" class="btn btn--small" data-toggle="${esc(item.id)}">${item.hidden ? '다시 보이기' : '숨기기'}</button>`,
            }),
          )
          .join('')}
      </div>`
    bindMarkedImages(box)
  }

  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-toggle]')
    if (!b) return
    const item = items.find((i) => i.id === b.dataset.toggle)
    const next = !item.hidden
    if (next && !confirm(`${item.number}번 학생의 글을 갤러리에서 숨길까요?`)) return
    b.disabled = true
    try {
      await setGalleryHidden(item.id, next)
      item.hidden = next
      ctx.notify(next ? '갤러리에서 숨겼어요.' : '다시 보이게 했어요.')
      draw()
    } catch (err) {
      console.error(err)
      ctx.notify('바꾸지 못했어요. 다시 해 주세요.')
      b.disabled = false
    }
  })

  await load()
}
