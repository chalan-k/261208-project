// ② 자세히 보기: 확대·이동 + 그림 위에 "표시" 그리기 (손가락·펜·마우스로 둘러 그림)
// - 도구: [✋ 움직이기] [✏️ 표시 그리기] [↶ 되돌리기] / [+] [−] [처음 크기]
// - 다 그리면 바로 메모 상자: "표시 1: 무엇이 보여요?"
// - 메모를 적은 표시가 3개 이상이면 "루미와 이야기하기" 버튼이 눌러짐
// - 저장: sessions.marks (src/lib/marks.js, docs/데이터구조.md). 예전 pins만 있는 세션은 표시로 바꿔서 이어 씀
import { esc } from '../lib/dom.js'
import { now } from '../lib/store.js'
import { lumiStart } from '../lib/lumi.js'
import { buildMark, sessionMarks, noteMarks, MIN_MARKS, MAX_MARKS, NOTE_MAX } from '../lib/marks.js'

const UNDO_MAX = 20

export function mount(ctx) {
  const { viewer, activity } = ctx
  let marks = structuredClone(sessionMarks(ctx.session, viewer.aspect()))
  let editingId = null
  let mode = 'move'
  const history = [] // 되돌리기: 표시를 더하거나 지우기 전 모습

  viewer.setMarksEditable(true)
  viewer.setMarks(marks)
  viewer.toolsLeft.innerHTML = `
    <button type="button" class="btn tool-btn tool-btn--text" data-mode="move" aria-pressed="true">✋ 움직이기</button>
    <button type="button" class="btn tool-btn tool-btn--text" data-mode="draw" aria-pressed="false">✏️ 표시 그리기</button>
    <button type="button" class="btn tool-btn tool-btn--text" data-undo disabled>↶ 되돌리기</button>`
  const undoBtn = viewer.toolsLeft.querySelector('[data-undo]')

  activity.innerHTML = `
    <h2 tabindex="-1">② 자세히 보기</h2>
    <p class="activity__lead">그림을 크게 보면서, 눈에 띄는 곳을 손가락이나 펜으로 동그랗게 둘러 표시해 보세요.</p>
    <ol class="howto">
      <li><b>+</b> 버튼이나 두 손가락으로 크게 봐요.</li>
      <li><b>✏️ 표시 그리기</b>를 누르고, 보고 싶은 곳을 빙 둘러 그려요.</li>
      <li>무엇이 보이는지 짧게 적어요.</li>
    </ol>
    <form class="mark-editor" hidden>
      <label for="mark-note" class="mark-editor__label"></label>
      <input id="mark-note" type="text" maxlength="${NOTE_MAX}" autocomplete="off" placeholder="예: 웃고 있는 아이">
      <div class="row">
        <button type="submit" class="btn btn--primary">저장</button>
        <button type="button" class="btn btn--ghost" data-delete>표시 지우기</button>
      </div>
    </form>
    <p class="mark-progress" aria-live="polite"></p>
    <ul class="mark-list" aria-label="내가 한 표시"></ul>
    <div class="activity__actions">
      <button type="button" class="btn btn--primary btn--block" data-next disabled>루미와 이야기하기 →</button>
    </div>`

  const editor = activity.querySelector('.mark-editor')
  const editorLabel = activity.querySelector('.mark-editor__label')
  const noteInput = activity.querySelector('#mark-note')
  const progress = activity.querySelector('.mark-progress')
  const list = activity.querySelector('.mark-list')
  const nextBtn = activity.querySelector('[data-next]')

  const indexOf = (id) => marks.findIndex((m) => m.id === id)
  const circled = (n) => String.fromCharCode(0x2460 + n - 1) // ① ② ③ …

  function persist() {
    ctx.save({ marks: structuredClone(marks) })
    viewer.setMarks(marks)
    renderList()
  }

  function remember() {
    history.push(structuredClone(marks))
    if (history.length > UNDO_MAX) history.shift()
    undoBtn.disabled = false
  }

  function renderList() {
    list.innerHTML = marks
      .map(
        (m, i) => `
        <li>
          <button type="button" class="mark-item ${m.id === editingId ? 'is-selected' : ''}" data-edit="${esc(m.id)}">
            <span class="mark-item__num" aria-hidden="true">${circled(i + 1)}</span>
            <span class="mark-item__note">${m.note.trim() ? esc(m.note) : '<em>메모를 적어 주세요</em>'}</span>
            <span class="mark-item__place">${esc(m.place)}</span>
          </button>
        </li>`,
      )
      .join('')
    const n = noteMarks(marks).length
    progress.innerHTML =
      n >= MIN_MARKS
        ? `메모를 적은 표시 <b>${n}</b>개 · 이제 루미와 이야기할 수 있어요!`
        : `메모를 적은 표시 <b>${n}</b>개 · ${MIN_MARKS - n}개 더 표시하면 루미와 이야기할 수 있어요.`
    nextBtn.disabled = n < MIN_MARKS
  }

  function openEditor(id, { focus = true } = {}) {
    editingId = id
    editor.hidden = false
    editorLabel.textContent = `표시 ${indexOf(id) + 1}: 무엇이 보여요?`
    noteInput.value = marks[indexOf(id)].note
    viewer.setSelectedMark(id)
    renderList()
    if (focus) noteInput.focus({ preventScroll: true })
    editor.scrollIntoView({ block: 'nearest' })
  }

  function closeEditor() {
    if (!editingId) return
    const i = indexOf(editingId)
    if (i >= 0) marks[i].note = marks[i].note.trim()
    editingId = null
    editor.hidden = true
    viewer.setSelectedMark(null)
    persist()
  }

  function setMode(next) {
    mode = next
    viewer.setMode(next)
    for (const b of viewer.toolsLeft.querySelectorAll('[data-mode]')) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === next))
    }
  }

  function removeMark(id) {
    const i = indexOf(id)
    if (i < 0) return
    remember()
    marks.splice(i, 1) // 번호는 목록 순서라 저절로 다시 매겨짐
    editingId = null
    editor.hidden = true
    viewer.setSelectedMark(null)
    persist()
  }

  // 한 획을 다 그림 (톡 누름 = 점 하나 → 작은 동그라미)
  ctx.onDraw = (points) => {
    closeEditor()
    if (marks.length >= MAX_MARKS) {
      ctx.notify(`표시는 ${MAX_MARKS}개까지 할 수 있어요. 필요 없는 표시를 지우고 다시 그려 보세요.`)
      return
    }
    const mark = buildMark({ id: `m${now().toString(36)}`, points, aspect: viewer.aspect(), createdAt: now() })
    if (!mark) return
    remember()
    marks.push(mark)
    persist()
    // 터치로 그린 뒤 화면 키보드가 바로 올라와 그림을 가리지 않게, 펜·손가락은 상자만 열고 초점은 주지 않음
    openEditor(mark.id, { focus: !matchMedia('(pointer: coarse)').matches })
  }

  ctx.onMarkTap = (id) => {
    if (editingId === id) return noteInput.focus()
    closeEditor()
    if (indexOf(id) >= 0) openEditor(id)
  }

  viewer.toolsLeft.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('[data-mode]')
    if (modeBtn) return setMode(modeBtn.dataset.mode)
    if (e.target.closest('[data-undo]') && history.length) {
      editingId = null
      editor.hidden = true
      viewer.setSelectedMark(null)
      marks = history.pop()
      undoBtn.disabled = !history.length
      persist()
    }
  })

  noteInput.addEventListener('input', () => {
    const i = indexOf(editingId)
    if (i < 0) return
    marks[i].note = noteInput.value.slice(0, NOTE_MAX)
    ctx.save({ marks: structuredClone(marks) })
    viewer.setMarks(marks)
    renderList()
  })

  editor.addEventListener('submit', (e) => {
    e.preventDefault()
    closeEditor()
  })

  activity.addEventListener('click', async (e) => {
    if (e.target.closest('[data-delete]')) {
      removeMark(editingId)
      return
    }
    const item = e.target.closest('[data-edit]')
    if (item) {
      ctx.onMarkTap(item.dataset.edit)
      return
    }
    if (e.target.closest('[data-next]') && !nextBtn.disabled) {
      closeEditor()
      nextBtn.disabled = true
      ctx.setBusy?.(true)
      try {
        await ctx.flush()
        await lumiStart(ctx.session.id, 'first') // 서버가 status를 chatting으로 바꿈
        await ctx.syncStep() // (onSnapshot이 먼저 알려 주면 이미 넘어가 있음)
      } catch (err) {
        console.error(err)
        ctx.notify(err.status && err.status !== 0 ? err.message : '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
        nextBtn.disabled = false
      } finally {
        ctx.setBusy?.(false)
      }
    }
  })

  renderList()

  return () => {
    closeEditor()
    setMode('move')
    viewer.toolsLeft.innerHTML = ''
    viewer.setMarksEditable(false)
  }
}
