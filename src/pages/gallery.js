// 우리 반 갤러리 (기능명세 4-7, 데이터구조 gallery)
// - 학생: 같은 반 친구들의 완성 감상 (숨긴 글 제외), 작품별 필터, 이름은 반 설정(별명/번호/표시 안 함)
//   3차시: 친구 감상의 근거 표현을 길게 누르거나(터치) 선택하거나(마우스) Enter로 담아서 → "내 감상 고쳐 쓰기"
//   고친 글은 sessions.revisions에 쌓고 finalEssay는 그대로, 갤러리 글은 최신 고친 글로
// - 교사: 같은 화면을 보기만 (?class=반코드, 수업 중 화면에 띄우기용)
// - 갤러리가 닫혀 있으면 학생에게 "선생님이 갤러리를 열면 볼 수 있어요"
import '../styles/base.css'
import '../styles/gallery.css'
import { isFirebaseConfigured } from '../lib/firebase.js'
import { waitForUser, getStudentClaims } from '../lib/auth.js'
import { initTopbar } from '../components/topbar.js'
import * as store from '../lib/store.js'
import { esc, insertAtCursor } from '../lib/dom.js'
import { galleryCardHtml, displayName } from '../components/galleryCard.js'
import { bindMarkedImages } from '../components/markLayer.js'
import { createDayToggle, emptyTodayHtml, withDayDividers, moreButtonHtml } from '../components/dayToggle.js'
import { displayTitle } from '../lib/artwork.js'

const $ = (sel) => document.querySelector(sel)
const PICKED_KEY = 'gcn:picked'
const MAX_PICKED = 5
const LONG_PRESS_MS = 550

const state = {
  mode: null, // 'student' | 'teacher'
  student: null,
  cls: null,
  items: [],
  artworks: new Map(),
  mySessions: [], // 완성한 내 감상 (고쳐 쓰기 대상)
  filter: 'all',
}

let toastTimer = null
function notify(message) {
  const t = $('#toast')
  t.textContent = message
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (t.hidden = true), 3500)
}

function showMessage(text) {
  $('#msg').textContent = text || ''
  $('#msg').hidden = !text
}

// ══ 담은 표현 ══
const readPicked = () => {
  try {
    return JSON.parse(sessionStorage.getItem(PICKED_KEY)) || []
  } catch {
    return []
  }
}
const writePicked = (list) => sessionStorage.setItem(PICKED_KEY, JSON.stringify(list))

function pick(text, from, artworkId) {
  const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 120)
  if (clean.length < 2) return
  const list = readPicked()
  if (list.some((p) => p.text === clean)) return notify('이미 담은 표현이에요.')
  if (list.length >= MAX_PICKED) return notify(`표현은 ${MAX_PICKED}개까지 담을 수 있어요. 하나를 빼고 담아 주세요.`)
  list.push({ text: clean, from, artworkId })
  writePicked(list)
  renderTray()
  notify(`표현을 담았어요: "${clean.slice(0, 30)}${clean.length > 30 ? '…' : ''}"`)
}

function renderTray() {
  const list = readPicked()
  $('#tray-list').innerHTML = list.length
    ? list
        .map(
          (p, i) => `<span class="picked">
            <span class="picked__text">"${esc(p.text)}"</span> <span class="picked__from">${esc(p.from)}</span>
            <button type="button" class="picked__remove" data-unpick="${i}" aria-label="담은 표현 빼기: ${esc(p.text)}">×</button>
          </span>`,
        )
        .join('')
    : '<p class="tray__hint">💡 친구 감상에서 마음에 드는 <b>근거 표현</b>을 길게 누르거나 선택해서 담아 보세요.</p>'
  const btn = $('#open-revise')
  btn.disabled = !state.mySessions.length
  btn.title = state.mySessions.length ? '' : '감상을 완성하면 고쳐 쓸 수 있어요'
}

$('#tray-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unpick]')
  if (!b) return
  const list = readPicked()
  list.splice(+b.dataset.unpick, 1)
  writePicked(list)
  renderTray()
})

// ── 담는 방법 1: 문장을 길게 누르기 (터치·마우스)
let press = null
$('#grid').addEventListener('pointerdown', (e) => {
  const sent = e.target.closest('.sent[data-sent]')
  if (!sent || state.mode !== 'student') return
  const start = { x: e.clientX, y: e.clientY }
  press = {
    start,
    timer: setTimeout(() => {
      press = null
      sent.classList.add('is-picked')
      setTimeout(() => sent.classList.remove('is-picked'), 600)
      const card = sent.closest('.g-card')
      pick(sent.dataset.sent, card.querySelector('.g-card__essay').dataset.from, card.dataset.artwork)
      window.getSelection()?.removeAllRanges()
    }, LONG_PRESS_MS),
  }
})
const cancelPress = () => {
  if (press) clearTimeout(press.timer)
  press = null
}
$('#grid').addEventListener('pointermove', (e) => {
  if (press && Math.hypot(e.clientX - press.start.x, e.clientY - press.start.y) > 10) cancelPress()
})
$('#grid').addEventListener('pointerup', cancelPress)
$('#grid').addEventListener('pointercancel', cancelPress)
// 길게 누를 때 뜨는 기본 메뉴 막기 (담을 수 있는 문장에서만)
$('#grid').addEventListener('contextmenu', (e) => {
  if (e.target.closest('.sent[data-sent]')) e.preventDefault()
})

// ── 담는 방법 2: 키보드 (문장에 초점 → Enter 또는 스페이스)
$('#grid').addEventListener('keydown', (e) => {
  const sent = e.target.closest('.sent[data-sent]')
  if (!sent || (e.key !== 'Enter' && e.key !== ' ')) return
  e.preventDefault()
  const card = sent.closest('.g-card')
  pick(sent.dataset.sent, card.querySelector('.g-card__essay').dataset.from, card.dataset.artwork)
})

// ── 담는 방법 3: 글자를 선택(드래그)하면 뜨는 버튼
const floatBtn = $('#pick-float')
let selected = null
function updateFloat() {
  const sel = window.getSelection()
  const text = sel?.toString().trim()
  const node = sel?.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null
  const essay = node && (node.nodeType === 1 ? node : node.parentElement)?.closest('.g-card:not(.is-mine) .g-card__essay')
  if (state.mode !== 'student' || !text || text.length < 2 || !essay) {
    floatBtn.hidden = true
    selected = null
    return
  }
  const rect = sel.getRangeAt(0).getBoundingClientRect()
  selected = { text, from: essay.dataset.from, artworkId: essay.closest('.g-card').dataset.artwork }
  floatBtn.hidden = false
  floatBtn.style.left = `${Math.min(window.innerWidth - 220, Math.max(8, rect.left))}px`
  floatBtn.style.top = `${Math.max(8, rect.top - 60)}px`
}
document.addEventListener('selectionchange', () => setTimeout(updateFloat, 0))
floatBtn.addEventListener('pointerdown', (e) => e.preventDefault()) // 누르는 순간 선택이 풀리지 않게
floatBtn.addEventListener('click', () => {
  if (selected) pick(selected.text, selected.from, selected.artworkId)
  window.getSelection()?.removeAllRanges()
  floatBtn.hidden = true
})

// ══ 갤러리 목록 ══
function renderFilter() {
  const ids = [...new Set(state.items.map((i) => i.artworkId))]
  const box = $('#filter')
  box.hidden = ids.length < 2
  box.innerHTML =
    `<button type="button" class="chip" data-filter="all" aria-pressed="${state.filter === 'all'}">모든 작품</button>` +
    ids
      .map((id, n) => {
        const a = state.artworks.get(id)
        const label = a && canSeeTitle(id) ? displayTitle(a) : `그림 ${n + 1}`
        return `<button type="button" class="chip" data-filter="${esc(id)}" aria-pressed="${state.filter === id}">${esc(label)}</button>`
      })
      .join('')
}

$('#filter').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]')
  if (!b) return
  state.filter = b.dataset.filter
  renderFilter()
  renderGrid()
})

// 학생은 자기가 감상을 마친 작품만 제목을 봄 (아직 감상하지 않은 작품의 정보를 미리 알지 않게)
const canSeeTitle = (artworkId) =>
  state.mode === 'teacher' || state.mySessions.some((s) => s.artworkId === artworkId)

function renderGrid() {
  const list = state.items.filter((i) => state.filter === 'all' || i.artworkId === state.filter)
  const nameDisplay = state.cls.gallery?.nameDisplay ?? 'nickname'
  const cardHtml = (item) => {
      const mine = state.mode === 'student' && item.studentUid === state.student.uid
      return galleryCardHtml(item, {
        artwork: state.artworks.get(item.artworkId),
        name: mine ? state.student.nickname || `${item.number}번` : displayName(item, nameDisplay),
        showTitle: canSeeTitle(item.artworkId),
        mine,
        pickable: state.mode === 'student',
        actions: mine ? `<button type="button" class="btn btn--small" data-revise="${esc(item.id)}">✏️ 내 감상 고쳐 쓰기</button>` : '',
      })
  }
  const today = toggle.value === 'today'
  // [전체]: 날짜가 바뀌는 곳마다 구분 줄 (기준 시각 recordAt = 감상을 마친 시각)
  $('#grid').innerHTML = today
    ? list.map(cardHtml).join('')
    : withDayDividers(list, {
        timeOf: (item) => item.recordAt ?? item.createdAt,
        itemHtml: cardHtml,
        dividerHtml: (label) => `<p class="day-divider g-divider">${esc(label)}</p>`,
      }).html
  $('#grid-more').innerHTML = page.hasMore ? moreButtonHtml() : ''
  bindMarkedImages($('#grid'))
  const msg = $('#msg')
  if (state.items.length) showMessage('')
  else if (today) {
    msg.innerHTML = emptyTodayHtml()
    msg.hidden = false
  } else showMessage('아직 갤러리에 올라온 감상이 없어요.')
}

// ══ [오늘]/[전체] (기본 오늘), 30개씩 [더 보기] ══
const page = { cursor: null, hasMore: false, loading: false }
let toggle = null

$('#msg').addEventListener('click', (e) => e.target.closest('[data-show-all]') && toggle.set('all'))
$('#grid-more').addEventListener('click', (e) => e.target.closest('[data-more]') && loadGallery(false))

async function refreshCounts() {
  try {
    toggle.setCounts(await store.countGallery(state.cls.classCode))
  } catch (err) {
    console.error(err)
  }
}

$('#grid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-revise]')
  if (b) openRevise(b.dataset.revise)
})

async function loadGallery(reset = true) {
  toggle ??= createDayToggle($('#day-bar'), { key: 'gallery', defaultValue: 'today', onChange: () => loadGallery() })
  if (page.loading) return
  page.loading = true
  if (!reset) $('#grid-more').innerHTML = moreButtonHtml(true)
  try {
    const res = await store.pageGallery(state.cls.classCode, { today: toggle.value === 'today', after: reset ? null : page.cursor })
    state.items = reset ? res.items : [...state.items, ...res.items]
    page.cursor = res.cursor
    page.hasMore = res.hasMore
  } finally {
    page.loading = false
  }
  if (reset) refreshCounts()
  const ids = [...new Set(state.items.map((i) => i.artworkId))].filter((id) => !state.artworks.has(id))
  const found = await Promise.all(ids.map((id) => store.getArtwork(id).catch(() => null)))
  found.forEach((a, i) => a && state.artworks.set(ids[i], a))
  renderFilter()
  renderGrid()
}

// ══ 내 감상 고쳐 쓰기 ══
const dialog = $('#revise')
let reviseDirty = false

function sessionLabel(s) {
  const a = state.artworks.get(s.artworkId)
  const d = s.timing?.doneAt?.toDate?.() ?? s.updatedAt?.toDate?.()
  return `${a ? `「${displayTitle(a)}」` : '그림'}${d ? ` · ${d.getMonth() + 1}월 ${d.getDate()}일` : ''}${s.revisions?.length ? ` · 고친 글 ${s.revisions.length}개` : ''}`
}

function fillRevise(sessionId) {
  const s = state.mySessions.find((x) => x.id === sessionId) ?? state.mySessions[0]
  $('#revise-session').value = s.id
  $('#revise-text').value = store.latestEssay(s)
  reviseDirty = false
}

async function openRevise(sessionId) {
  if (!state.mySessions.length) return notify('감상을 완성하면 고쳐 쓸 수 있어요.')
  // 제목을 보여 주려고 내 감상의 작품도 불러 둠
  await Promise.all(
    state.mySessions
      .filter((s) => !state.artworks.has(s.artworkId))
      .map(async (s) => {
        const a = await store.getArtwork(s.artworkId).catch(() => null)
        if (a) state.artworks.set(s.artworkId, a)
      }),
  )
  const picked = readPicked()
  // 어느 감상을 고칠지: 누른 카드 → 담은 표현의 작품과 같은 내 감상 → 가장 최근
  const target =
    sessionId ??
    state.mySessions.find((s) => picked.some((p) => p.artworkId === s.artworkId))?.id ??
    state.mySessions[0].id

  $('#revise-session').innerHTML = state.mySessions
    .map((s) => `<option value="${esc(s.id)}">${esc(sessionLabel(s))}</option>`)
    .join('')
  $('#revise-picked').innerHTML = picked.length
    ? `<p class="field__label">담은 표현 <span class="sub">(누르면 글에 넣어요)</span></p>
       <div class="chips">${picked.map((p) => `<button type="button" class="chip" data-put="${esc(p.text)}">"${esc(p.text)}"</button>`).join('')}</div>`
    : '<p class="help">갤러리에서 친구의 표현을 담아 오면 여기에 보여요.</p>'
  $('#revise-note').value = picked.length ? `친구 감상에서 '${picked[0].text.slice(0, 40)}'를 보고 고침` : ''
  $('#revise-error').hidden = true
  fillRevise(target)
  dialog.showModal()
  $('#revise-text').focus()
}

$('#open-revise').addEventListener('click', () => openRevise(null))
$('#revise-picked').addEventListener('click', (e) => {
  const b = e.target.closest('[data-put]')
  if (b) insertAtCursor($('#revise-text'), b.dataset.put)
})
$('#revise-text').addEventListener('input', () => (reviseDirty = true))
$('#revise-session').addEventListener('change', (e) => {
  if (reviseDirty && !confirm('고치던 글이 지워져요. 다른 감상으로 바꿀까요?')) {
    e.target.value = $('#revise-session').dataset.current
    return
  }
  fillRevise(e.target.value)
})
$('#revise-session').addEventListener('focus', (e) => (e.target.dataset.current = e.target.value))
$('#revise-cancel').addEventListener('click', () => {
  if (reviseDirty && !confirm('고친 글을 저장하지 않고 닫을까요?')) return
  dialog.close()
})

$('#revise-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const error = $('#revise-error')
  const sessionId = $('#revise-session').value
  const s = state.mySessions.find((x) => x.id === sessionId)
  const text = $('#revise-text').value.trim()
  const note = $('#revise-note').value.trim()
  const fail = (msg) => {
    error.textContent = msg
    error.hidden = false
  }
  if (text.length < 10) return fail('고친 글을 조금 더 써 주세요. (10자 이상)')
  if (text === store.latestEssay(s).trim()) return fail('아직 고친 곳이 없어요. 담은 표현을 넣거나 글을 고쳐 보세요.')
  const btn = $('#revise-save')
  btn.disabled = true
  try {
    const { inGallery } = await store.addRevision(sessionId, { text, note })
    // 화면의 내 감상 목록도 최신으로
    s.revisions = [...(s.revisions ?? []), { text, note, at: Date.now() }]
    writePicked([])
    reviseDirty = false
    dialog.close()
    renderTray()
    notify(inGallery ? '고친 글을 저장했어요. 갤러리 글도 바뀌었어요.' : '고친 글을 저장했어요.')
    await loadGallery()
  } catch (err) {
    console.error(err)
    fail('저장하지 못했어요. 인터넷이 잠깐 끊겼을 수 있어요. 다시 눌러 볼까요?')
  } finally {
    btn.disabled = false
  }
})

// ══ 시작 ══
async function init() {
  if (!isFirebaseConfigured) return showMessage('Firebase 설정이 없어요.')
  // 로고 → 학생은 홈, 교사는 교사 화면 첫 탭 / 오른쪽 위 "누구 | 끝내기·로그아웃"
  initTopbar().catch((err) => console.error(err))
  const user = await waitForUser()
  const claims = await store.getCurrentStudent().catch(() => null)

  if (claims) {
    // ── 학생 (아직 처음 비밀번호 1234면 새 비밀번호부터)
    if (claims.pinChanged === false) return location.replace('/?pin=1')
    state.mode = 'student'
    state.student = claims
    $('#back').hidden = false
    state.cls = await store.getClass(claims.classCode)
    if (!state.cls) return showMessage('반 정보를 찾을 수 없어요. 선생님께 알려 주세요.')
    $('#class-name').textContent = state.cls.name ?? ''
    if (!state.cls.gallery?.open) return showMessage('선생님이 갤러리를 열면 볼 수 있어요.')
    state.mySessions = (await store.listMySessions(claims.uid)).filter((s) => s.status === 'done')
    $('#tray').hidden = false
    renderTray()
    await loadGallery()
    return
  }

  if (user && !(await getStudentClaims(user)) && (await store.getTeacher(user.uid))) {
    // ── 교사: ?class=반코드 (없으면 교사 화면에서 마지막으로 고른 반)
    state.mode = 'teacher'
    const code = new URLSearchParams(location.search).get('class') || sessionStorage.getItem('gcn:teacherClass')
    $('#back').hidden = false
    $('#back').textContent = '← 선생님 화면'
    $('#back').href = '/teacher.html'
    if (!code) return showMessage('선생님 화면에서 반을 고른 뒤 다시 열어 주세요.')
    state.cls = await store.getClass(code)
    if (!state.cls || state.cls.teacherUid !== user.uid) return showMessage('내 반이 아니에요.')
    $('#class-name').textContent = `${state.cls.name ?? ''} (${code})${state.cls.gallery?.open ? '' : ' · 학생에게는 아직 닫혀 있어요'}`
    await loadGallery()
    return
  }

  location.replace('/') // 로그인하지 않았으면 첫 화면으로
}

init().catch((err) => {
  console.error(err)
  showMessage(
    err?.code === 'permission-denied'
      ? '갤러리를 볼 수 없어요. 선생님이 갤러리를 열었는지 확인해 주세요.'
      : '갤러리를 불러오지 못했어요. 새로 고침을 눌러 볼까요?',
  )
})
