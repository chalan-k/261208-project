// 나의 갤러리 (내 포트폴리오, 기능명세 4-8) — 예전 "나의 감상 돌아보기"
// 1) 맨 위 "○○의 갤러리" + 마친 감상 n점 + [오늘] [전체] (기본 전체), 하는 중 감상이 있으면 "하는 중 n개 · [이어서 하기]"
//    마친 감상(done)을 액자 같은 카드 격자로 (src/components/portfolio.js): 그림(표시 얇게) / 제목 / 감상 첫 줄 / 날짜 / 공개 상태
//    카드 아래 [✏️ 감상 고치기] [갤러리에 올리기 / 갤러리에서 내리기], ⭐ 가장 마음에 드는 감상(favorite, 하나만)
//    카드를 누르면 크게 보기(가운데 창): 큰 그림 + 표시·메모, 첫 감상, 최종 글, 루미 대화(접기) + 같은 버튼
//    고치기: 같은 창에서 최종 글과 표시 메모를 글 칸으로 → [저장] = store.editEssay (처음 완성본은 그대로, 결정사항 8)
//    ?open=세션ID 로 들어오면 그 감상을 바로 크게 봄 (우리 반 갤러리의 "나의 갤러리에서 고치기")
// 2) 나의 성장(격자 아래): 성장 그래프 회차별 표시 수 · 근거 문장 수 · 미술 용어 수 (완성 감상 기준, 작은 그래프 3개, 친구와 비교 없음)
//    + "처음보다 근거 문장이 ○개 늘었어요" (늘었을 때만)
// 3) 내가 쓴 미술 낱말 모음 (여러 번 쓸수록 크게)
// 4) 발표 모드: 별표한 감상을 화면 가득
import '../styles/base.css'
import '../styles/records.css'
import '../styles/theme.css' // 화이트 큐브 미술관 모양 (마지막에 불러와 덮어씀)
import * as store from '../lib/store.js'
import { esc, paragraphs, insertAtCursor } from '../lib/dom.js'
import { sizedImage } from '../lib/image.js'
import { computeMetrics, metricMarkCount } from '../lib/metrics.js'
import { sessionMarks } from '../lib/marks.js'
import { bindMarkedImages } from '../components/markLayer.js'
import { displayTitle } from '../lib/artwork.js'
import { initTopbar } from '../components/topbar.js'
import { createDayToggle, emptyTodayHtml, withDayDividers, moreButtonHtml } from '../components/dayToggle.js'
import { portfolioCardHtml, portfolioDetailHtml } from '../components/portfolio.js'
import { confirmBox } from '../components/confirmBox.js'

const PICKED_KEY = 'gcn:picked' // 우리 반 갤러리에서 담은 표현 (gallery.js와 같은 열쇠)
const readPicked = () => {
  try {
    return JSON.parse(sessionStorage.getItem(PICKED_KEY)) || []
  } catch {
    return []
  }
}

const $ = (sel) => document.querySelector(sel)

const state = { student: null, sessions: [], artworks: new Map(), gallery: new Map() /* 세션 ID → 갤러리 문서 */ }

let toastTimer = null
function notify(message) {
  const t = $('#toast')
  t.textContent = message
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (t.hidden = true), 3000)
}

const ms = (ts) => ts?.toMillis?.() ?? (typeof ts === 'number' ? ts : 0)
const startedAt = (s) => ms(s.timing?.startedAt) || ms(s.updatedAt)
function dateLabel(s) {
  const d = new Date(startedAt(s))
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}
const doneSessions = () => state.sessions.filter((s) => s.status === 'done').sort((a, b) => startedAt(a) - startedAt(b))

/** 완성 감상 지표 (예전 기록에 metrics가 없으면 지금 계산, 예전 이름 pinCount → markCount) */
function finalMetrics(s) {
  const m = s.metrics?.final ?? computeMetrics(s.finalEssay ?? '', sessionMarks(s))
  return { ...m, markCount: metricMarkCount(m) }
}

// ══ 1) 내 감상 목록: [오늘]/[전체] (기본 전체), 기준 시각 recordAt 최신순, 30개씩 [더 보기] ══
// 성장 그래프·낱말·별표는 내 감상 전체(state.sessions)로 계산
const page = { items: [], cursor: null, hasMore: false, loading: false }
let toggle = null

async function loadList(reset = true) {
  if (page.loading) return
  page.loading = true
  if (!reset) $('#list-more').innerHTML = moreButtonHtml(true)
  try {
    const res = await store.pageMySessions(state.student.uid, { today: toggle.value === 'today', after: reset ? null : page.cursor })
    page.items = reset ? res.items : [...page.items, ...res.items]
    page.cursor = res.cursor
    page.hasMore = res.hasMore
    const ids = [...new Set(page.items.map((s) => s.artworkId))].filter((id) => id && !state.artworks.has(id))
    const found = await Promise.all(ids.map((id) => store.getArtwork(id).catch(() => null)))
    found.forEach((a, i) => a && state.artworks.set(ids[i], a))
  } finally {
    page.loading = false
  }
  renderList()
}

async function refreshCounts() {
  try {
    const counts = await store.countMySessions(state.student.uid)
    toggle.setCounts(counts)
    $('#pf-count').textContent = `마친 감상 ${counts.all}점`
  } catch (err) {
    console.error(err)
  }
}

function cardHtml(item) {
  const s = state.sessions.find((x) => x.id === item.id) ?? item // 별표·고친 글은 전체 목록과 같게
  const star = `<button type="button" class="star" data-star="${esc(s.id)}" aria-pressed="${!!s.favorite}"
    aria-label="${s.favorite ? '가장 마음에 드는 감상 (다시 누르면 취소)' : '가장 마음에 드는 감상으로 고르기'}">${s.favorite ? '⭐' : '☆'}</button>`
  return portfolioCardHtml(s, { artwork: state.artworks.get(s.artworkId), galleryDoc: state.gallery.get(s.id), star })
}

function renderList() {
  const today = toggle.value === 'today'
  let html
  if (!page.items.length) {
    html = today ? `<li class="records-msg pf-grid__msg">${emptyTodayHtml()}</li>` : '<li class="records-msg pf-grid__msg">아직 마친 감상이 없어요. 처음 화면에서 [새 감상 시작]을 눌러 보세요.</li>'
  } else if (today) {
    html = page.items.map(cardHtml).join('')
  } else {
    html = withDayDividers(page.items, {
      timeOf: (s) => s.recordAt ?? s.updatedAt,
      itemHtml: cardHtml,
      dividerHtml: (label) => `<li class="day-divider">${esc(label)}</li>`,
    }).html
  }
  $('#list').innerHTML = html
  $('#list-more').innerHTML = page.hasMore ? moreButtonHtml() : ''
  bindMarkedImages($('#list'))
  $('#present').disabled = !state.sessions.some((s) => s.favorite && s.status === 'done')
}

$('#list-more').addEventListener('click', (e) => e.target.closest('[data-more]') && loadList(false))

/** 세션 한 개를 새로 받아 화면 목록에 반영 */
async function refreshSession(id) {
  const fresh = await store.getSession(id)
  if (!fresh) return
  for (const list of [state.sessions, page.items]) {
    const i = list.findIndex((x) => x.id === id)
    if (i >= 0) list[i] = fresh
  }
  return fresh
}

// ── 갤러리 올리기 / 내리기
async function postSession(id) {
  const s = state.sessions.find((x) => x.id === id)
  if (!s) return
  const ok = await confirmBox({ title: '우리 반 친구들이 볼 수 있어요. 올릴까요?', ok: '올리기', cancel: '아니요' })
  if (!ok) return
  try {
    await store.postToGallery(s, state.student)
    state.gallery.set(id, await store.getMyGalleryDoc(id))
    notify('우리 반 갤러리에 올렸어요.')
  } catch (err) {
    console.error(err)
    notify(err?.code === 'permission-denied' ? '갤러리가 닫혀 있거나 올릴 수 없는 글이에요.' : '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
  }
  rerender(id)
}
async function unpostSession(id) {
  try {
    await store.unpostFromGallery(id)
    state.gallery.delete(id)
    notify('나만 보기로 바꿨어요.')
  } catch (err) {
    console.error(err)
    notify('인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
  }
  rerender(id)
}

function rerender(id) {
  renderList()
  if (dialog.open && openId === id) renderDetail()
  ;(dialog.open ? dialog : document).querySelector(`[data-session="${CSS.escape(id)}"] [data-open], [data-edit="${CSS.escape(id)}"]`)?.focus()
}

// ── 크게 보기 + 감상 고치기
const dialog = $('#pf-dialog')
let openId = null
let editing = false
let saving = false

function renderDetail() {
  const s = state.sessions.find((x) => x.id === openId)
  if (!s) return dialog.close()
  $('#pf-body').innerHTML = portfolioDetailHtml(s, {
    artwork: state.artworks.get(s.artworkId),
    galleryDoc: state.gallery.get(s.id),
    editing,
    picked: readPicked(),
  })
  bindMarkedImages($('#pf-body'))
}

function openDetail(id, { edit = false } = {}) {
  if (!state.sessions.some((x) => x.id === id)) return
  openId = id
  editing = edit
  renderDetail()
  if (!dialog.open) dialog.showModal()
  ;(edit ? $('#pf-body [data-essay]') : $('#pf-close'))?.focus()
}

async function closeDetail() {
  if (editing && isDirty() && !(await confirmBox({ title: '고친 글을 저장하지 않고 닫을까요?', ok: '닫기', cancel: '계속 고치기' }))) return
  editing = false
  dialog.close()
}
function isDirty() {
  const s = state.sessions.find((x) => x.id === openId)
  const text = $('#pf-body [data-essay]')?.value ?? ''
  const notesChanged = [...document.querySelectorAll('#pf-body [data-note]')].some((i) => i.value !== (s?.marks?.find((m) => m.id === i.dataset.note)?.note ?? ''))
  return text.trim() !== store.latestEssay(s).trim() || notesChanged
}

async function saveEdit() {
  if (saving) return
  const s = state.sessions.find((x) => x.id === openId)
  const text = $('#pf-body [data-essay]').value.trim()
  const error = $('#pf-body [data-edit-error]')
  if (text.length < 10) {
    error.textContent = '감상 글을 조금 더 써 주세요. (10자 이상)'
    error.hidden = false
    return
  }
  const notes = Object.fromEntries([...document.querySelectorAll('#pf-body [data-note]')].map((i) => [i.dataset.note, i.value]))
  const picked = readPicked()
  const usedPicked = picked.filter((p) => text.includes(p.text))
  saving = true
  $('#pf-body [data-save-edit]').disabled = true
  try {
    const r = await store.editEssay(s.id, {
      text,
      notes,
      note: usedPicked.length ? `친구 감상에서 '${usedPicked[0].text.slice(0, 40)}'를 보고 고침` : '',
    })
    if (r.unchanged) {
      notify('고친 곳이 없어요.')
    } else {
      await refreshSession(s.id)
      if (state.gallery.has(s.id)) state.gallery.set(s.id, await store.getMyGalleryDoc(s.id))
      if (usedPicked.length) sessionStorage.setItem(PICKED_KEY, JSON.stringify(picked.filter((p) => !usedPicked.includes(p))))
      notify(r.inGallery ? '고쳤어요. 우리 반 갤러리 글도 바뀌었어요.' : '고쳤어요.')
    }
    editing = false
    renderDetail()
    renderList()
    renderGrowth()
    renderTerms()
  } catch (err) {
    console.error(err)
    error.textContent = '저장하지 못했어요. 인터넷이 잠깐 끊겼을 수 있어요. 다시 눌러 볼까요?'
    error.hidden = false
    $('#pf-body [data-save-edit]').disabled = false
  } finally {
    saving = false
  }
}

$('#pf-close').addEventListener('click', closeDetail)
dialog.addEventListener('cancel', (e) => {
  e.preventDefault() // Esc도 고치는 중이면 한 번 묻기
  closeDetail()
})
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) return closeDetail() // 바깥(어두운 곳)을 누르면 닫기
  const put = e.target.closest('[data-put]')
  if (put) return insertAtCursor($('#pf-body [data-essay]'), put.dataset.put)
  if (e.target.closest('[data-edit]')) {
    editing = true
    renderDetail()
    return $('#pf-body [data-essay]')?.focus()
  }
  if (e.target.closest('[data-cancel-edit]')) {
    editing = false
    return renderDetail()
  }
  if (e.target.closest('[data-save-edit]')) return saveEdit()
  const post = e.target.closest('[data-post]')
  if (post) return postSession(post.dataset.post)
  const unpost = e.target.closest('[data-unpost]')
  if (unpost) return unpostSession(unpost.dataset.unpost)
})

$('#list').addEventListener('click', async (e) => {
  if (e.target.closest('[data-show-all]')) return toggle.set('all')
  const open = e.target.closest('[data-open]')
  if (open) return openDetail(open.dataset.open)
  const edit = e.target.closest('[data-edit]')
  if (edit) return openDetail(edit.dataset.edit, { edit: true })
  const post = e.target.closest('[data-post]')
  if (post) return postSession(post.dataset.post)
  const unpost = e.target.closest('[data-unpost]')
  if (unpost) return unpostSession(unpost.dataset.unpost)
  const b = e.target.closest('[data-star]')
  if (!b) return
  const s = state.sessions.find((x) => x.id === b.dataset.star)
  const on = !s.favorite
  b.disabled = true
  try {
    await store.setFavorite(state.sessions, s.id, on)
    state.sessions.forEach((x) => (x.favorite = x.id === s.id ? on : on ? false : x.favorite))
    renderList()
    notify(on ? '⭐ 가장 마음에 드는 감상으로 골랐어요.' : '별표를 뺐어요.')
    $(`[data-star="${CSS.escape(s.id)}"]`)?.focus()
  } catch (err) {
    console.error(err)
    notify('인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
    b.disabled = false
  }
})

// ══ 2) 성장 그래프 (작은 그래프 3개, 각 한 색) ══
// 세로 막대: 굵기 24px 이하, 위쪽 끝만 4px 둥글게, 바닥은 각지게. 값은 마지막 회차에만 적고 나머지는 올리면/초점 두면 보임
function columnChartSvg(title, values) {
  const W = 360
  const H = 210
  const left = 30
  const right = 12
  const top = 26
  const bottom = 34
  const plotW = W - left - right
  const plotH = H - top - bottom
  const maxVal = Math.max(1, ...values.map((v) => v.value))
  const step = maxVal <= 5 ? 1 : Math.ceil(maxVal / 5)
  const yMax = Math.ceil(maxVal / step) * step
  const y = (v) => top + plotH - (v / yMax) * plotH
  const slot = plotW / values.length
  const colW = Math.min(24, slot * 0.6)
  const labelEvery = Math.ceil(values.length / 8) // 회차가 많으면 x축 글자는 건너뛰며

  const ticks = []
  for (let v = 0; v <= yMax; v += step) {
    ticks.push(`<line class="col-chart__grid" x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" />
      <text class="col-chart__tick" x="${left - 6}" y="${y(v)}" text-anchor="end" dominant-baseline="central">${v}</text>`)
  }

  const cols = values
    .map((d, i) => {
      const cx = left + slot * i + slot / 2
      const x0 = cx - colW / 2
      const h = Math.max(0, (d.value / yMax) * plotH)
      const base = top + plotH
      const r = Math.min(4, colW / 2, h)
      const path = h
        ? `M${x0},${base} V${base - h + r} Q${x0},${base - h} ${x0 + r},${base - h} H${x0 + colW - r} Q${x0 + colW},${base - h} ${x0 + colW},${base - h + r} V${base} Z`
        : ''
      const last = i === values.length - 1
      return `<g class="col" tabindex="0" role="listitem" aria-label="${esc(d.label)}: ${d.value}개" data-tip="${esc(d.label)} · ${d.value}개">
        <rect class="col__hit" x="${left + slot * i}" y="${top}" width="${slot}" height="${plotH}" />
        ${path ? `<path class="col__mark" d="${path}" />` : `<line class="col__zero" x1="${x0}" x2="${x0 + colW}" y1="${base - 1}" y2="${base - 1}" />`}
        ${last ? `<text class="col__value" x="${cx}" y="${base - h - 8}" text-anchor="middle">${d.value}</text>` : ''}
        ${i % labelEvery === 0 || last ? `<text class="col-chart__x" x="${cx}" y="${H - 12}" text-anchor="middle">${esc(d.short)}</text>` : ''}
      </g>`
    })
    .join('')

  return `<figure class="mini-chart">
    <figcaption class="mini-chart__title">${esc(title)}</figcaption>
    <div class="chart">
      <svg viewBox="0 0 ${W} ${H}" width="100%" role="list" aria-label="${esc(title)} 회차별 개수">
        ${ticks.join('')}
        <line class="col-chart__base" x1="${left}" x2="${W - right}" y1="${top + plotH}" y2="${top + plotH}" />
        ${cols}
      </svg>
      <div class="chart-tip" role="tooltip" hidden></div>
    </div>
  </figure>`
}

const SERIES = [
  { key: 'markCount', title: '🔍 표시 수', word: '표시', subj: '표시가' },
  { key: 'evidenceSentences', title: '💬 근거 문장 수', word: '근거 문장', subj: '근거 문장이' },
  { key: 'artTermCount', title: '🎨 미술 낱말 수', word: '미술 낱말', subj: '미술 낱말이' },
]

function renderGrowth() {
  const done = doneSessions()
  $('#growth').hidden = !done.length
  if (!done.length) return
  const rows = done.map((s, i) => ({ s, m: finalMetrics(s), label: `${i + 1}회 (${dateLabel(s)})`, short: `${i + 1}회` }))

  $('#charts').innerHTML = SERIES.map((ser) =>
    columnChartSvg(ser.title, rows.map((r) => ({ label: r.label, short: r.short, value: r.m[ser.key] ?? 0 }))),
  ).join('')

  // 한 줄 응원: 처음보다 늘었을 때만 (줄었으면 말하지 않음)
  const first = rows[0].m
  const last = rows.at(-1).m
  const ups = rows.length > 1
    ? SERIES.map((ser) => ({ ser, diff: (last[ser.key] ?? 0) - (first[ser.key] ?? 0) })).filter((x) => x.diff > 0)
    : []
  const cheer = $('#cheer')
  const evidenceUp = ups.find((x) => x.ser.key === 'evidenceSentences')
  const main = evidenceUp ?? ups[0]
  cheer.hidden = !main
  if (main) {
    const others = ups.filter((x) => x !== main).map((x) => `${x.ser.word}도 ${x.diff}개`)
    cheer.textContent = `🎉 처음보다 ${main.ser.subj} ${main.diff}개 늘었어요!${others.length ? ` ${others.join(', ')} 늘었어요.` : ''}`
  }

  $('#growth-table').innerHTML = `<table class="table">
    <thead><tr><th scope="col">회차</th>${SERIES.map((s) => `<th scope="col">${esc(s.word)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td>${SERIES.map((s) => `<td class="num">${r.m[s.key] ?? 0}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`
}

// 막대에 올리거나 초점을 두면 값 표시
function showTip(col) {
  if (!col) return
  const chart = col.closest('.chart')
  const tip = chart.querySelector('.chart-tip')
  const box = chart.getBoundingClientRect()
  const mark = (col.querySelector('.col__mark') ?? col.querySelector('.col__hit')).getBoundingClientRect()
  tip.textContent = col.dataset.tip
  tip.hidden = false
  tip.style.left = `${Math.min(box.width - 120, Math.max(0, mark.left - box.left + mark.width / 2 - 50))}px`
  tip.style.top = `${Math.max(0, mark.top - box.top - 38)}px`
}
const hideTips = () => document.querySelectorAll('.chart-tip').forEach((t) => (t.hidden = true))
$('#charts').addEventListener('pointerover', (e) => showTip(e.target.closest('.col')))
$('#charts').addEventListener('pointerout', (e) => !e.relatedTarget?.closest?.('.col') && hideTips())
$('#charts').addEventListener('focusin', (e) => showTip(e.target.closest('.col')))
$('#charts').addEventListener('focusout', hideTips)

// ══ 3) 내가 쓴 미술 낱말 ══
function renderTerms() {
  const count = new Map()
  for (const s of doneSessions()) {
    for (const t of finalMetrics(s).artTerms ?? []) count.set(t, (count.get(t) ?? 0) + 1)
  }
  $('#terms').hidden = !count.size
  if (!count.size) return
  const max = Math.max(...count.values())
  // 가나다순으로 늘어놓고 크기만 다르게 (자주 쓴 낱말일수록 크게)
  $('#cloud').innerHTML = [...count.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'ko'))
    .map(([t, n]) => {
      const level = max === 1 ? 1 : 1 + Math.round(((n - 1) / (max - 1)) * 4) // 1~5
      return `<li class="word word--${level}" title="${n}번 감상에서 썼어요">${esc(t)}<span class="visually-hidden"> (${n}번)</span></li>`
    })
    .join('')
}

// ══ 4) 발표 모드 ══
const view = $('#present-view')
function openPresent() {
  const s = state.sessions.find((x) => x.favorite && x.status === 'done')
  if (!s) return
  const a = state.artworks.get(s.artworkId)
  $('#present-img').src = a ? sizedImage(a.imageUrl, 1920) : ''
  $('#present-img').alt = a ? `${displayTitle(a)}, ${a.artist}` : ''
  $('#present-caption').textContent = a ? `「${displayTitle(a)}」 ${a.artist}${a.year ? ` · ${a.year}` : ''}` : ''
  $('#present-essay').innerHTML = paragraphs(store.latestEssay(s))
  $('#present-by').textContent = `— ${state.student.nickname || `${state.student.number}번`}`
  view.hidden = false
  view.requestFullscreen?.().catch(() => {}) // 전체 화면이 안 되는 기기에서도 화면 가득 보이게
  $('#present-close').focus()
}
function closePresent() {
  view.hidden = true
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  $('#present').focus()
}
$('#present').addEventListener('click', openPresent)
$('#present-close').addEventListener('click', closePresent)
document.addEventListener('keydown', (e) => e.key === 'Escape' && !view.hidden && closePresent())
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && !view.hidden) closePresent()
})

// ══ 시작 ══
async function init() {
  const student = await store.requireReadyStudent() // 아직 1234면 새 비밀번호 만들기로
  if (!student) return
  state.student = student
  initTopbar({ who: { role: 'student', ...student } }) // 로고 → 홈, "3번 별명 | 끝내기"
  $('#pf-title').textContent = `${student.nickname || `${student.number}번`}의 갤러리`
  const [sessions, gallery] = await Promise.all([store.listMySessions(student.uid), store.listMyGallery(student.uid).catch(() => new Map())])
  state.sessions = sessions
  state.gallery = gallery
  // 하는 중인 감상은 작은 줄로만
  const doing = sessions.filter((x) => ['looking', 'chatting', 'writingFirst', 'reading', 'writingFinal'].includes(x.status))
  if (doing.length) {
    $('#pf-doing').innerHTML = `하는 중 ${doing.length}개 · <a href="/student.html">이어서 하기</a>`
    $('#pf-doing').hidden = false
  }
  const ids = [...new Set(state.sessions.map((s) => s.artworkId))]
  const found = await Promise.all(ids.map((id) => store.getArtwork(id).catch(() => null)))
  found.forEach((a, i) => a && state.artworks.set(ids[i], a))

  $('#msg').hidden = true
  renderGrowth()
  renderTerms()
  toggle = createDayToggle($('#day-bar'), { key: 'records', defaultValue: 'all', onChange: () => loadList() })
  refreshCounts()
  await loadList()
  // 우리 반 갤러리의 "나의 갤러리에서 고치기" → 그 감상을 바로 크게 보기 (고치기 모드)
  const want = new URLSearchParams(location.search).get('open')
  if (want) openDetail(want, { edit: new URLSearchParams(location.search).has('edit') })
}

init().catch((err) => {
  console.error(err)
  $('#msg').textContent = '기록을 불러오지 못했어요. 새로 고침을 눌러 볼까요?'
})
