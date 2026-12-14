// 교사 화면
// 1) 로그인 확인 → 안 됐으면 구글 로그인 화면
// 2) teachers/{uid} 문서가 없으면 교사 가입 코드 화면 → /api/teacher {action:"register"}
// 3) 있으면 반 고르기 + 탭 화면
import '../styles/base.css'
import '../styles/gallery.css' // 갤러리 관리 탭의 카드
import '../styles/teacher.css'
import '../styles/theme.css' // 화이트 큐브 미술관 모양 (마지막에 불러와 덮어씀)
import { isFirebaseConfigured } from '../lib/firebase.js'
import { signInWithGoogle, signOutUser, waitForUser, getStudentClaims, authErrorMessage } from '../lib/auth.js'
import { callApi } from '../lib/api.js'
import { esc } from '../lib/dom.js'
import { getTeacher, listMyClasses } from '../lib/store.js'
import { initTopbar } from '../components/topbar.js'
import * as classTab from '../teacher/classTab.js'
import * as studentsTab from '../teacher/studentsTab.js'
import * as artworksTab from '../teacher/artworksTab.js'
import * as galleryTab from '../teacher/galleryTab.js'
import * as monitorTab from '../teacher/monitorTab.js'
import * as exportTab from '../teacher/exportTab.js'

const $ = (sel) => document.querySelector(sel)
const VIEWS = ['loading', 'login', 'register', 'error', 'dashboard']
const TAB_KEY = 'gcn:teacherTab'
const CLASS_KEY = 'gcn:teacherClass'

// 탭마다 화면을 그리는 모듈 (아직 없는 탭은 자리만)
const TAB_RENDERERS = {
  'tab-class': (ctx) => classTab.render($('#panel-class'), ctx),
  'tab-students': (ctx) => studentsTab.render($('#panel-students'), ctx),
  'tab-gallery': (ctx) => galleryTab.render($('#panel-gallery'), ctx),
  'tab-monitor': (ctx) => monitorTab.render($('#panel-monitor'), ctx),
  'tab-export': (ctx) => exportTab.render($('#panel-export'), ctx),
  // 작품 탭: 반을 바꾸면 그 반 기준으로 다시 그림 (열린 편집 서랍은 먼저 닫음)
  'tab-artworks': (ctx, reason) => artworksTab.render($('#panel-artworks'), ctx, reason),
}

const ctx = {
  user: null,
  classes: [],
  archivedClasses: [],
  currentClass: null,
  notify,
  reloadClasses,
  // 저장하지 않은 변경이 있는 화면이 등록: 탭·반을 바꾸기 전에 물어봄 (true면 나가도 됨)
  leaveGuard: null,
  setLeaveGuard(fn) {
    ctx.leaveGuard = fn
  },
  /** 다른 탭으로 (예: [반 설정]의 "[작품] 탭에서 골라요 →") */
  openTab: (id) => goTab(id),
}

/** 저장하지 않은 변경이 있으면 묻고, 나가도 되면 true */
async function canLeave() {
  if (!ctx.leaveGuard) return true
  const ok = await ctx.leaveGuard()
  if (ok) ctx.leaveGuard = null
  return ok
}

async function goTab(id) {
  if (id === currentTabId()) return
  if (!(await canLeave())) return
  selectTab(id)
}

let toastTimer = null
function notify(message) {
  const toast = $('#toast')
  toast.textContent = message
  toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.hidden = true), 5000)
}

function show(view) {
  for (const v of VIEWS) $(`#view-${v}`).hidden = v !== view
}

function setMessage(el, message) {
  el.textContent = message || ''
  el.hidden = !message
}

// 위 막대: 로고 → 첫 탭(로그인 유지), 오른쪽 위 "○○ 선생님 | 로그아웃"
const topbarReady = initTopbar({
  who: null, // 로그인 확인(load) 뒤에 showUser가 채움
  onLogo: (who) => {
    if (!who) return (location.href = '/')
    if (!$('#view-dashboard').hidden) {
      goTab(tabs[0].id)
      window.scrollTo({ top: 0 })
    }
  },
  beforeLogout: () => monitorTab.stop(),
})

function showUser(user) {
  topbarReady.then((bar) =>
    bar.refresh(user ? { role: 'teacher', uid: user.uid, name: user.displayName || user.email || '' } : null),
  )
}

function showError(text) {
  $('#error-text').textContent = text
  show('error')
}

async function load() {
  show('loading')
  if (!isFirebaseConfigured) {
    showError('Firebase 설정값이 없어요. .env.local을 확인하고 서버를 다시 시작해 주세요.')
    return
  }
  const user = await waitForUser()
  // 학생으로 로그인된 탭이면 교사 화면을 쓰지 않음
  if (user && (await getStudentClaims(user))) await signOutUser()
  ctx.user = user && !(await getStudentClaims(user)) ? user : null
  showUser(ctx.user)
  if (!ctx.user) {
    show('login')
    return
  }
  try {
    const teacher = await getTeacher(ctx.user.uid)
    if (!teacher) {
      show('register')
      $('#invite-code').focus()
      return
    }
    show('dashboard')
    await reloadClasses(sessionStorage.getItem(CLASS_KEY))
    selectTab(sessionStorage.getItem(TAB_KEY) || 'tab-class', false)
  } catch (err) {
    console.error(err)
    showError(
      err?.code === 'permission-denied'
        ? 'Firestore 보안 규칙에서 막혔어요. Firebase 콘솔 > Firestore Database > 규칙에 docs/firestore.rules를 게시했는지 확인해 주세요.'
        : '인터넷 연결이나 Firestore 설정(데이터베이스를 만들었는지)을 확인해 주세요.',
    )
  }
}

// ── 반 고르기
async function reloadClasses(selectCode, { first = false } = {}) {
  const all = await listMyClasses(ctx.user.uid)
  // 보관한 반은 [반 설정] 아래 "보관한 반 (n)"에만 (위 "우리 반 ▼"·다른 탭에는 없음)
  ctx.classes = all.filter((c) => c.archived !== true)
  ctx.archivedClasses = all.filter((c) => c.archived === true)
  const fallback = first ? ctx.classes[0]?.classCode : ctx.classes.at(-1)?.classCode // 반을 지운 뒤에는 남은 첫 반
  const code = ctx.classes.some((c) => c.classCode === selectCode) ? selectCode : fallback
  const select = $('#class-select')
  select.innerHTML = ctx.classes
    .map((c) => `<option value="${esc(c.classCode)}">${esc(c.name)} (${esc(c.classCode)})</option>`)
    .join('')
  $('#class-bar').hidden = !ctx.classes.length
  setCurrentClass(code)
}

function setCurrentClass(code) {
  ctx.currentClass = ctx.classes.find((c) => c.classCode === code) ?? null
  if (ctx.currentClass) {
    $('#class-select').value = code
    sessionStorage.setItem(CLASS_KEY, code)
  }
  renderTab(currentTabId(), 'class')
}

$('#class-select').addEventListener('change', async (e) => {
  const next = e.target.value
  const prev = ctx.currentClass?.classCode
  if (next === prev) return
  if (!(await canLeave())) {
    e.target.value = prev // 머무르기: 반 선택을 되돌림
    return
  }
  setCurrentClass(next)
})

// ── 로그인 / 로그아웃
$('#google-login').addEventListener('click', async (e) => {
  const btn = e.currentTarget
  setMessage($('#login-error'), '')
  btn.disabled = true
  try {
    await signInWithGoogle()
    await load()
  } catch (err) {
    console.error(err)
    setMessage($('#login-error'), authErrorMessage(err))
  } finally {
    btn.disabled = false
  }
})

$('#retry').addEventListener('click', load)

// ── 교사 가입 코드 → 서버 함수
$('#register-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const input = $('#invite-code')
  const code = input.value.trim()
  const error = $('#register-error')
  if (!code) {
    setMessage(error, '교사 가입 코드를 넣어 주세요.')
    input.focus()
    return
  }
  const btn = e.submitter
  if (btn) btn.disabled = true
  setMessage(error, '')
  try {
    await callApi('teacher', { action: 'register', inviteCode: code })
    notify('가입했어요! 먼저 [반 설정]에서 반을 만들어 주세요.')
    await load()
  } catch (err) {
    console.error(err)
    setMessage(error, err.message)
  } finally {
    if (btn) btn.disabled = false
  }
})

// ── 탭 (화살표·Home·End 키로 이동)
const tabs = [...document.querySelectorAll('[role="tab"]')]
const currentTabId = () => tabs.find((t) => t.getAttribute('aria-selected') === 'true')?.id ?? 'tab-class'

function renderTab(id, reason = 'tab') {
  if (!ctx.user || $('#view-dashboard').hidden) return
  if (id !== 'tab-monitor') monitorTab.stop() // 기록 확인 탭을 떠나면 실시간 구독 멈춤
  TAB_RENDERERS[id]?.(ctx, reason)
}

function selectTab(id, focus = true) {
  const target = tabs.find((t) => t.id === id) ?? tabs[0]
  for (const tab of tabs) {
    const on = tab === target
    tab.setAttribute('aria-selected', String(on))
    tab.tabIndex = on ? 0 : -1
    $(`#${tab.getAttribute('aria-controls')}`).hidden = !on
  }
  sessionStorage.setItem(TAB_KEY, target.id)
  renderTab(target.id)
  if (focus) target.focus()
}

$('.tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]')
  if (tab) goTab(tab.id)
})

$('.tabs').addEventListener('keydown', (e) => {
  const i = tabs.indexOf(document.activeElement)
  if (i < 0) return
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]
  if (next === undefined) return
  e.preventDefault()
  goTab(tabs[(next + tabs.length) % tabs.length].id)
})

load()
