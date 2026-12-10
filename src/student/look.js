// ② 자세히 보기: 확대·이동 + 단서 핀 꽂기
// 메모가 있는 핀이 3개 이상이면 "루미와 이야기하기" 버튼이 눌러짐
import { esc } from '../lib/dom.js'
import { now } from '../lib/store.js'
import { lumiStart } from '../lib/lumi.js'

const MIN_PINS = 3
const MAX_PINS = 12

export function mount(ctx) {
  const { viewer, activity } = ctx
  let pins = structuredClone(ctx.session.pins ?? [])
  let editingId = null
  let pinMode = false

  viewer.setPinsEditable(true)
  viewer.setPins(pins)
  viewer.toolsLeft.innerHTML = `
    <button type="button" class="btn tool-btn tool-btn--pin" data-pinmode aria-pressed="false">📍 핀 꽂기</button>`
  const modeBtn = viewer.toolsLeft.querySelector('[data-pinmode]')

  activity.innerHTML = `
    <h2 tabindex="-1">② 자세히 보기</h2>
    <p class="activity__lead">그림을 크게 보면서, 눈에 띄는 곳에 단서 핀을 꽂아 보세요.</p>
    <ol class="howto">
      <li><b>＋</b> 버튼이나 두 손가락으로 크게 봐요.</li>
      <li><b>📍 핀 꽂기</b>를 누르고 그림을 콕 눌러요.</li>
      <li>무엇이 보이는지 짧게 적어요.</li>
    </ol>
    <form class="pin-editor" hidden>
      <label for="pin-memo" class="pin-editor__label"></label>
      <input id="pin-memo" type="text" maxlength="40" autocomplete="off" placeholder="예: 웃고 있는 아이">
      <div class="row">
        <button type="submit" class="btn btn--primary">저장</button>
        <button type="button" class="btn btn--ghost" data-delete>핀 지우기</button>
      </div>
    </form>
    <p class="pin-progress" aria-live="polite"></p>
    <ul class="pin-list" aria-label="내가 꽂은 핀"></ul>
    <div class="activity__actions">
      <button type="button" class="btn btn--primary btn--block" data-next disabled>루미와 이야기하기 →</button>
    </div>`

  const editor = activity.querySelector('.pin-editor')
  const editorLabel = activity.querySelector('.pin-editor__label')
  const memoInput = activity.querySelector('#pin-memo')
  const progress = activity.querySelector('.pin-progress')
  const list = activity.querySelector('.pin-list')
  const nextBtn = activity.querySelector('[data-next]')

  const memoCount = () => pins.filter((p) => p.memo.trim()).length
  const indexOf = (id) => pins.findIndex((p) => p.id === id)

  function persist() {
    ctx.save({ pins: structuredClone(pins) })
    viewer.setPins(pins)
    renderList()
  }

  function renderList() {
    list.innerHTML = pins
      .map(
        (p, i) => `
        <li>
          <button type="button" class="pin-item ${p.id === editingId ? 'is-selected' : ''}" data-edit="${esc(p.id)}">
            <span class="pin-item__num">${i + 1}</span>
            <span class="pin-item__memo">${p.memo.trim() ? esc(p.memo) : '<em>메모를 적어 주세요</em>'}</span>
          </button>
        </li>`,
      )
      .join('')
    const n = memoCount()
    progress.innerHTML =
      n >= MIN_PINS
        ? `메모를 적은 핀 <b>${n}</b>개 · 이제 루미와 이야기할 수 있어요!`
        : `메모를 적은 핀 <b>${n}</b>개 · ${MIN_PINS - n}개 더 꽂으면 루미와 이야기할 수 있어요.`
    nextBtn.disabled = n < MIN_PINS
  }

  function openEditor(id) {
    editingId = id
    editor.hidden = false
    editorLabel.textContent = `핀 ${indexOf(id) + 1}: 무엇이 보여요?`
    memoInput.value = pins[indexOf(id)].memo
    viewer.setSelectedPin(id)
    renderList()
    memoInput.focus()
  }

  // 편집을 끝낼 때 메모가 비어 있으면 핀을 지움
  function closeEditor() {
    if (!editingId) return
    const i = indexOf(editingId)
    if (i >= 0) {
      pins[i].memo = pins[i].memo.trim()
      if (!pins[i].memo) pins.splice(i, 1)
    }
    editingId = null
    editor.hidden = true
    viewer.setSelectedPin(null)
    persist()
  }

  function setPinMode(on) {
    pinMode = on
    viewer.setPinMode(on)
    modeBtn.setAttribute('aria-pressed', String(on))
    modeBtn.textContent = on ? '📍 핀 꽂는 중' : '📍 핀 꽂기'
  }

  ctx.onPlace = ({ x, y }) => {
    closeEditor()
    if (pins.length >= MAX_PINS) {
      ctx.notify(`핀은 ${MAX_PINS}개까지 꽂을 수 있어요.`)
      return
    }
    const pin = { id: `p${now().toString(36)}`, x, y, memo: '', at: now() }
    pins.push(pin)
    persist()
    openEditor(pin.id)
  }

  ctx.onPinTap = (id) => {
    if (editingId === id) return memoInput.focus()
    closeEditor()
    if (indexOf(id) >= 0) openEditor(id)
  }

  modeBtn.addEventListener('click', () => setPinMode(!pinMode))

  memoInput.addEventListener('input', () => {
    const i = indexOf(editingId)
    if (i < 0) return
    pins[i].memo = memoInput.value
    persist()
  })

  editor.addEventListener('submit', (e) => {
    e.preventDefault()
    closeEditor()
  })

  activity.addEventListener('click', async (e) => {
    if (e.target.closest('[data-delete]')) {
      const i = indexOf(editingId)
      if (i >= 0) pins.splice(i, 1)
      editingId = null
      editor.hidden = true
      viewer.setSelectedPin(null)
      persist()
      return
    }
    const item = e.target.closest('[data-edit]')
    if (item) {
      ctx.onPinTap(item.dataset.edit)
      return
    }
    if (e.target.closest('[data-next]') && !nextBtn.disabled) {
      closeEditor()
      nextBtn.disabled = true
      try {
        await ctx.flush()
        await lumiStart(ctx.session.id, 'first') // 서버가 status를 chatting으로 바꿈
        await ctx.syncStep() // (onSnapshot이 먼저 알려 주면 이미 넘어가 있음)
      } catch (err) {
        console.error(err)
        ctx.notify(err.status && err.status !== 0 ? err.message : '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
        nextBtn.disabled = false
      }
    }
  })

  renderList()

  return () => {
    closeEditor()
    setPinMode(false)
    viewer.toolsLeft.innerHTML = ''
    viewer.setPinsEditable(false)
  }
}
