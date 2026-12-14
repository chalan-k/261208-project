// 학생 화면
// - 홈: 이어 하기 / 새 감상 시작 / 우리 반 갤러리 / 나의 갤러리
// - 감상 활동(① 고르기 ~ ⑦ 갤러리): 세션 status에 따라 단계 화면을 바꿔 끼움. 각 단계는 src/student/*.js의 mount(ctx)
// - 세션은 Firestore sessions/{id} (docs/데이터구조.md)
//   · 학생 입력(표시·확대 횟수·첫 감상·완성 감상 등)은 입력을 멈추고 1초 뒤 자동 저장 (끊기면 이 기기에 보관했다가 다시 저장)
//   · 하던 감상은 여러 개(최대 5개, 그림마다 하나) — [다른 그림 고르기]로 저장하고 ① 고르기로, 같은 그림을 다시 고르면 이어서
//     상태: status = 하는 중(looking~writingFinal = 지금 단계) / done / dropped (src/lib/sessionState.js)
//   · 루미 대화(chat, turnCount, readyToWrite, flagged)는 서버 함수만 씀 → 여기서는 onSnapshot으로 읽기만
import '../styles/base.css'
import '../styles/student.css'
import '../styles/theme.css' // 화이트 큐브 미술관 모양 (마지막에 불러와 덮어씀)

import * as store from '../lib/store.js'
import { applyPatch } from '../lib/patch.js'
import { createAutosave } from '../lib/autosave.js'
import { sizedImage } from '../lib/image.js'
import { sessionMarks } from '../lib/marks.js'
import { pickFrame } from '../lib/frame.js'
import { displayTitle } from '../lib/artwork.js'
import { createZoomViewer } from '../components/zoomViewer.js'
import { focusOf, isAutoFocus } from '../lib/crop.js'
import { setStep } from '../components/stepper.js'
import { initTopbar } from '../components/topbar.js'
import { confirmBox } from '../components/confirmBox.js'
import { MAX_DOING, STEP_OF_STATUS as STATUS_STEP, inClassArtworks, sawIntro } from '../lib/sessionState.js'

import * as choose from '../student/choose.js'
import * as look from '../student/look.js'
import * as chat from '../student/chat.js'
import * as writeFirst from '../student/writeFirst.js'
import * as readIntro from '../student/readIntro.js'
import * as writeFinal from '../student/writeFinal.js'
import * as done from '../student/done.js'

const STEP_OF_STATUS = { looking: 2, chatting: 3, writingFirst: 4, reading: 5, writingFinal: 6, done: 7 }
const STEP_MODULES = { 1: choose, 2: look, 3: chat, 4: writeFirst, 5: readIntro, 6: writeFinal, 7: done }
const STEP_NAMES = ['', '고르기', '자세히 보기', '루미와 이야기', '첫 감상', '소개 글', '감상 완성', '갤러리']
const TIMING_KEY = {
  looking: 'lookingAt',
  chatting: 'chattingAt',
  writingFirst: 'writingFirstAt',
  reading: 'readingAt',
  writingFinal: 'writingFinalAt',
  done: 'doneAt',
}
const { CHOOSING_KEY } = choose // ① 고르기를 시작한 시각 (세션이 생기기 전)
const OFFLINE_MSG = '인터넷이 잠깐 끊겼어요. 다시 연결되면 눌러 볼까요?'

const el = {
  shell: document.querySelector('.app-shell'),
  home: document.querySelector('#home'),
  workspace: document.querySelector('.workspace'),
  art: document.querySelector('#art'),
  activity: document.querySelector('#activity'),
  stepper: document.querySelector('.stepper'),
  saveStatus: document.querySelector('#save-status'),
  goHome: document.querySelector('#go-home'),
  switchArt: document.querySelector('#switch-art'),
  toast: document.querySelector('#toast'),
}

const SAVE_TEXT = {
  dirty: '',
  saving: '저장 중…',
  saved: '저장됨 ✓',
  offline: '인터넷 끊김 · 이 기기에 보관 중',
  error: '저장 다시 시도 중…',
}

let ctx
let cleanup = null
let viewer = null
let viewerArtworkId = null
let toastTimer = null
let currentStep = null // 화면에 그려진 단계 (null = 홈)
let unwatch = null

function notify(message) {
  el.toast.textContent = message
  el.toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.toast.hidden = true), 4000)
}

// 이미 마친 감상이면 [오늘]/[전체] 기준 시각(recordAt)은 그대로
const autosave = createAutosave((id, patch) => store.updateSession(id, patch, { keepRecordAt: ctx?.session?.id === id && ctx.session.status === 'done' }), {
  delay: 1000, // 입력을 멈추고 1초 뒤
  onState: (state) => {
    el.saveStatus.textContent = SAVE_TEXT[state] ?? ''
    el.saveStatus.dataset.state = state
  },
})

const isOffline = () => navigator.onLine === false
const stepOf = (session) => (session ? (STEP_OF_STATUS[session.status] ?? 2) : 1)

/** 입력 저장: 화면의 세션에 바로 반영하고, 2초 뒤 저장 */
function save(patch) {
  if (!ctx.session) return
  applyPatch(ctx.session, patch)
  autosave.queue(patch)
}

/** 서버에서 온 문서 위에 아직 저장 안 된 내 입력을 덮어서 화면용 세션으로 */
function withUnsaved(data) {
  return applyPatch(data, structuredClone(autosave.unsaved()))
}

async function reloadSession() {
  const fresh = await store.getSession(ctx.session.id)
  if (fresh) ctx.session = withUnsaved(fresh)
  return ctx.session
}

/** 세션을 열기: 자동 저장 대상 바꾸기 + 보관해 둔 입력 되살리기 + onSnapshot 지켜보기 */
async function openSession(session) {
  unwatch?.()
  unwatch = null
  await autosave.setTarget(session?.id ?? null)
  ctx.session = session
  if (!session) return
  const restored = autosave.restore()
  if (Object.keys(restored).length) {
    applyPatch(ctx.session, structuredClone(restored))
    notify('저장하지 못했던 내용을 되살렸어요.')
  }
  unwatch = store.watchSession(session.id, (data) => {
    if (ctx.session?.id !== data.id) return
    ctx.session = withUnsaved(data)
    // 서버 함수가 단계를 바꿨으면(예: 루미 대화 시작) 새 단계로, 아니면 지금 단계에 알림
    if (currentStep && stepOf(ctx.session) !== currentStep) renderActivity()
    else ctx.onSessionUpdate?.(ctx.session)
  })
}

/** 다음 단계로: status와 단계 시작 시각 저장 */
async function advance(status, extra = {}) {
  if (isOffline()) return notify(OFFLINE_MSG)
  try {
    await autosave.flush()
    await store.updateSession(ctx.session.id, { status, [`timing.${TIMING_KEY[status]}`]: store.stamp(), ...extra })
    applyPatch(ctx.session, { status, ...extra })
    if (stepOf(ctx.session) !== currentStep) await renderActivity()
  } catch (err) {
    console.error(err)
    notify('인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
  }
}

/** 서버가 바꾼 단계까지 화면을 맞춤 (예: 루미 대화 시작 후) */
async function syncStep() {
  await reloadSession()
  if (stepOf(ctx.session) !== currentStep) await renderActivity()
}

/** 하던 감상 이어서 하기 */
async function resumeSession(session) {
  sessionStorage.removeItem(CHOOSING_KEY)
  await openSession(session)
  await renderActivity()
}

/** 하던 감상을 처음부터 다시: 한 번 더 묻고 → 예전 세션은 dropped(지우지 않음) → 새 세션 */
async function restartSession(old) {
  const ok = await confirmBox({ title: '쓰던 내용이 지워져요. 처음부터 할까요?', ok: '처음부터 하기', cancel: '아니요' })
  if (!ok) return false
  if (isOffline()) {
    notify(OFFLINE_MSG)
    return false
  }
  try {
    await store.updateSession(old.id, { status: 'dropped' }, { keepRecordAt: true })
  } catch (err) {
    console.error(err)
    notify('인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
    return false
  }
  await startSession(old.artworkId, old.chooseMethod ?? 'card', { fresh: true })
  return true
}

/** ① 작품을 고르면 세션 만들기 (같은 그림에 하던 감상이 있으면 그걸 이어서, 하던 감상은 5개까지) */
async function startSession(artworkId, chooseMethod, { fresh = false } = {}) {
  if (isOffline()) return notify(OFFLINE_MSG)
  const { student, cls } = ctx
  if (!fresh) {
    let doing = []
    try {
      doing = await store.listDoingSessions(student.uid)
    } catch (err) {
      console.error(err)
      return notify('인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
    }
    const same = doing.find((x) => x.artworkId === artworkId)
    if (same) return resumeSession(same) // 같은 그림에 하던 감상은 하나만
    if (doing.length >= MAX_DOING) return notify(`하던 감상이 ${MAX_DOING}개 있어요. 하나를 마치거나 처음부터 다시 해 주세요.`)
  }
  const startedAt = Number(sessionStorage.getItem(CHOOSING_KEY)) || store.now()
  try {
    const id = await store.createSession({
      classCode: student.classCode,
      studentUid: student.uid,
      number: student.number,
      gradeLevel: cls.gradeLevel, // 시작할 때 반 설정에서 복사
      artworkId,
      chooseMethod,
      status: 'looking',
      marks: [],
      zoomCount: 0,
      firstEssay: '',
      finalEssay: '',
      addedSentences: [],
      importedFromChat: 0, // ④에서 불러온 루미 대화 문장 수 (연구 기록)
      importedFromMarks: 0, // ④에서 불러온 표시 메모 수
      importedFirst: false, // ⑥에서 첫 감상을 불러왔는지
      revisions: [],
      favorite: false,
      timing: { startedAt: store.fromMillis(startedAt), lookingAt: store.stamp() },
      introReadMs: 0,
    })
    sessionStorage.removeItem(CHOOSING_KEY)
    await openSession(await store.getSession(id))
    await renderActivity()
  } catch (err) {
    console.error(err)
    notify('인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
  }
}

/** 새 감상: ① 고르기부터 */
async function newSession() {
  await autosave.flush()
  await openSession(null)
  sessionStorage.setItem(CHOOSING_KEY, String(store.now()))
  await renderActivity()
}

// ══ 그림 보기 ══
function destroyViewer() {
  viewer?.destroy()
  viewer = null
  viewerArtworkId = null
}

async function ensureViewer() {
  if (viewer && viewerArtworkId === ctx.session.artworkId) return
  destroyViewer()
  el.art.innerHTML = ''
  ctx.artwork = await store.getArtwork(ctx.session.artworkId)
  if (!ctx.artwork) throw new Error('작품을 찾을 수 없어요. 선생님께 알려 주세요.')
  viewer = createZoomViewer(el.art, {
    src: ctx.artwork.imageUrl,
    fallbackSrc: sizedImage(ctx.artwork.imageUrl, 1280),
    alt: '내가 고른 그림', // 첫 감상 전에는 제목을 알리지 않음
    onZoomIn: () => save({ zoomCount: (ctx.session.zoomCount ?? 0) + 1 }),
    onDraw: (points) => ctx.onDraw?.(points),
    onMarkTap: (id) => ctx.onMarkTap?.(id),
  })
  viewerArtworkId = ctx.session.artworkId
}

function clearStep() {
  cleanup?.()
  cleanup = null
  ctx.onDraw = null
  ctx.onMarkTap = null
  ctx.onSessionUpdate = null
}

// ══ 감상 활동 화면 ══
let rendering = Promise.resolve()
function renderActivity() {
  rendering = rendering.then(doRenderActivity).catch(showFatal)
  return rendering
}

async function doRenderActivity() {
  const step = stepOf(ctx.session)
  // 같은 단계가 이미 그려져 있으면 그대로 (내 저장이 onSnapshot으로 먼저 돌아와 두 번 불린 경우)
  if (step === currentStep && !el.workspace.hidden) return
  clearStep()
  showView('activity')
  setStep(el.stepper, step)

  if (step === 1) {
    destroyViewer()
    el.art.classList.add('panel--cards')
  } else {
    el.art.classList.remove('panel--cards')
    await ensureViewer()
    viewer.setMarksEditable(false)
    viewer.setMarks(sessionMarks(ctx.session, viewer.aspect()))
    // 액자: ② 자세히 보기, ④ 첫 감상, ⑥ 감상 더해 쓰기에만. 이름표의 제목은 소개 글을 본 뒤(⑤ 이후)에만
    const a = ctx.artwork
    const plate = sawIntro(ctx.session)
      ? { title: displayTitle(a), who: [a.artist, a.year].filter(Boolean).join(' · ') }
      : { title: '이 그림의 이름은?', who: '소개 글에서 알 수 있어요' }
    // ② 자세히 보기 처음 화면: 교사가 정한 포커스를 확대해서 시작 (자동이면 전체)
    viewer.setStartRegion(step === 2 && !isAutoFocus(a) ? focusOf(a) : null)
    viewer.setFrame([2, 4, 6].includes(step) ? pickFrame(a) : null, plate)
  }
  ctx.viewer = viewer

  // 활동 영역은 단계마다 새 요소로 바꿔 이전 단계의 이벤트가 남지 않게
  const fresh = el.activity.cloneNode(false)
  fresh.className = 'panel activity'
  el.activity.replaceWith(fresh)
  el.activity = fresh
  ctx.activity = fresh

  const changed = currentStep !== null && currentStep !== step
  currentStep = step
  // [다른 그림 고르기]: ② ~ ⑥ 단계에서 (① 고르기·⑦ 마침에는 없음)
  el.switchArt.hidden = !(step >= 2 && step <= 6)
  setBusy(false)
  cleanup = STEP_MODULES[step].mount(ctx) ?? null

  // 단계가 바뀌면 제목으로 초점 이동 (화면 읽기 프로그램·키보드 사용자)
  if (changed) el.activity.querySelector('h2')?.focus()
}

// ══ [다른 그림 고르기] ══
// 쓰던 것을 바로 저장 → 안내 2초 → ① 고르기. 지우는 일이 없어서 확인 창은 띄우지 않음
// 루미 답을 받는 중(busy)에는 잠깐 못 누름
let busyCount = 0
function setBusy(on) {
  busyCount = on === false ? 0 : Math.max(0, busyCount + (on ? 1 : -1))
  el.switchArt.disabled = busyCount > 0 || switching
  el.switchArt.title = busyCount > 0 ? '루미의 답을 받는 중이에요. 잠깐만 기다려 주세요.' : ''
}
let switching = false
el.switchArt.addEventListener('click', async () => {
  if (!ctx?.session || busyCount > 0 || switching) return
  switching = true
  el.switchArt.disabled = true
  try {
    await autosave.flush()
    notify('쓰던 건 저장했어요. 나중에 이 그림을 다시 고르면 이어서 할 수 있어요.')
    await new Promise((r) => setTimeout(r, 2000))
    await newSession()
  } finally {
    switching = false
    setBusy(false)
  }
})

// ══ 홈 화면 ══
function showView(view) {
  const home = view === 'home'
  el.shell.classList.toggle('is-home', home)
  document.body.classList.toggle('museum-bg', home) // 미술관 액자 배경은 홈(학생 메뉴)에만 (theme.css .museum-bg)
  document.body.classList.toggle('museum-bg--edge', home) // 학생 메뉴는 양옆에만 액자 + 옅게 (로그인 화면과 다름)
  el.home.hidden = !home
  el.stepper.hidden = home
  el.workspace.hidden = home
  el.goHome.hidden = home
  if (home) el.switchArt.hidden = true
}

async function renderHome() {
  clearStep()
  destroyViewer()
  currentStep = null
  showView('home')

  const { student, cls } = ctx
  el.home.querySelector('[data-nick]').textContent = student.nickname || `${student.number}번`
  const info = el.home.querySelector('[data-continue-info]')
  const note = el.home.querySelector('[data-note]')
  const continueBtn = el.home.querySelector('[data-act="continue"]')
  el.home.querySelector('[data-act="new"]').disabled = false // 다 불러왔으니 누를 수 있게
  const galleryLink = el.home.querySelector('[data-act="gallery"]')
  note.hidden = true
  info.textContent = '확인하는 중이에요…'
  continueBtn.disabled = true

  galleryLink.classList.toggle('is-disabled', !cls.gallery?.open)
  galleryLink.setAttribute('aria-disabled', String(!cls.gallery?.open))
  el.home.querySelector('[data-gallery-info]').textContent = cls.gallery?.open ? '친구들의 감상 보기' : '아직 닫혀 있어요'

  let doing = []
  try {
    doing = await store.listDoingSessions(student.uid)
  } catch (err) {
    console.error(err)
  }
  // [이어 하기] = 교사가 내리지 않은 그림 가운데 가장 최근에 하던 감상
  ctx.openSession = null
  for (const d of doing) {
    const a = ctx.artworks.find((x) => x.id === d.artworkId) ?? (await store.getArtwork(d.artworkId).catch(() => null))
    if (inClassArtworks(cls, a)) {
      ctx.openSession = d
      break
    }
  }
  const open = ctx.openSession
  continueBtn.disabled = !open
  info.textContent = open
    ? `${doing.length > 1 ? `하던 감상 ${doing.length}개 · 가장 최근 것: ` : ''}${STATUS_STEP[open.status] ?? 2}단계 「${STEP_NAMES[STATUS_STEP[open.status] ?? 2]}」부터`
    : '끝나지 않은 감상이 없어요'
  el.home.querySelector('h1').focus()
}

el.home.addEventListener('click', async (e) => {
  const act = e.target.closest('[data-act]')
  if (!act) return
  // 아직 불러오는 중이면 (인터넷이 느릴 때) 누른 것을 무시
  if (!ctx) {
    if (act.tagName === 'A') e.preventDefault()
    return
  }
  const note = el.home.querySelector('[data-note]')
  const say = (msg) => {
    note.textContent = msg
    note.hidden = false
  }

  if (act.dataset.act === 'continue' && ctx.openSession) {
    await openSession(ctx.openSession)
    await renderActivity()
  } else if (act.dataset.act === 'new') {
    // 하던 감상이 있어도 다른 그림을 새로 시작할 수 있음 (5개 제한은 그림을 고를 때)
    if (!ctx.artworks.length && !ctx.openSession) return say('선생님이 오늘 볼 그림을 준비하고 있어요. 잠시 뒤에 다시 들어와 주세요.')
    await newSession()
  } else if (act.dataset.act === 'gallery' && !ctx.cls.gallery?.open) {
    e.preventDefault()
    say('우리 반 갤러리는 선생님이 열면 볼 수 있어요.')
  }
})

// ══ 시작 ══
function showFatal(err) {
  console.error(err)
  const known = /선생님께 알려 주세요/.test(err?.message ?? '')
  const box = el.home.hidden ? el.activity : el.home
  box.textContent = known ? err.message : '화면을 불러오지 못했어요. 새로 고침을 눌러 볼까요?'
}

async function init() {
  // 로그인 안 했으면 첫 화면
  const student = await store.requireReadyStudent()
  if (!student) return
  const cls = await store.getClass(student.classCode)
  if (!cls) throw new Error('반 정보를 찾을 수 없어요. 선생님께 알려 주세요.')
  // 보관한 반·지우는 중인 반 (로그인은 서버가 막지만, 이미 들어와 있던 경우)
  if (cls.archived === true || cls.deleting === true) throw new Error('이 반은 지금 쓰지 않아요. 선생님께 물어보세요.')
  // 보여 줄 작품 (반 설정: 고른 작품만 / 내 작품 전체 / 무작위 — 규칙은 src/lib/showArtworks.js)
  const { artworks, mode: showMode, sampled: showSampled } = await store.listShowArtworks(cls, student.uid)

  ctx = {
    student,
    cls,
    artworks,
    showMode,
    showSampled,
    session: null,
    openSession: null,
    artwork: null,
    art: el.art,
    activity: el.activity,
    viewer: null,
    save,
    flush: autosave.flush,
    reloadSession,
    syncStep,
    advance,
    startSession,
    resumeSession,
    restartSession,
    listDoing: () => store.listDoingSessions(ctx.student.uid),
    newSession,
    setBusy,
    goHome: async () => {
      await autosave.flush()
      await openSession(null)
      await renderHome()
    },
    notify,
    onDraw: null,
    onMarkTap: null,
    onSessionUpdate: null,
  }
  // 위 막대: 로고 → 홈(활동 중이면 저장 + 확인), 오른쪽 위 "3번 별명 | [내 정보] [끝내기]"
  const barReady = initTopbar({ who: { role: 'student', ...student }, onLogo: leaveToHome, beforeLogout: saveBeforeLogout })
  initPinBand(student, barReady)
  await renderHome()
}

// 홈 맨 위 안내 띠: PIN이 아직 1234면 "바꾸면 더 안전해요 [지금 바꾸기] [닫기]"
// [닫기]는 그날(브라우저 세션 동안) 다시 보이지 않음 (sessionStorage). PIN을 바꾸면('pin-changed') 바로 숨김
const PIN_BAND_KEY = 'gcn:pinBandClosed'
function initPinBand(student, barReady) {
  const band = document.querySelector('[data-pin-band]')
  if (!band) return
  let closed = false
  try {
    closed = sessionStorage.getItem(PIN_BAND_KEY) === '1'
  } catch {}
  band.hidden = student.pinChanged !== false || closed
  band.querySelector('[data-pin-now]').addEventListener('click', async () => (await barReady).openMyInfo({ pin: true }))
  band.querySelector('[data-pin-close]').addEventListener('click', () => {
    band.hidden = true
    try {
      sessionStorage.setItem(PIN_BAND_KEY, '1')
    } catch {}
    el.home.querySelector('h1')?.focus()
  })
  window.addEventListener('pin-changed', () => (band.hidden = true))
  // [내 정보]에서 별명을 바꾸면 홈 인사도 새 별명으로
  window.addEventListener('nickname-changed', (e) => {
    ctx.student.nickname = e.detail
    const nick = el.home.querySelector('[data-nick]')
    if (nick) nick.textContent = e.detail
  })
}

// 로고·[처음 화면]: 감상 활동 중이면 쓰던 글을 먼저 저장하고 확인 상자 → 홈
let leaving = false
async function leaveToHome() {
  if (!ctx || leaving) return
  if (!el.home.hidden) return // 이미 홈
  leaving = true
  try {
    await autosave.flush()
    // ① 고르기(아직 감상을 시작하지 않음)는 바로 홈으로
    if (ctx.session) {
      const ok = await confirmBox({
        title: '홈으로 갈까요?',
        message: autosave.hasUnsaved()
          ? '인터넷이 끊겨서 쓰던 감상 일부를 이 기기에 보관해 두었어요. 다시 연결되면 저장되고, [이어 하기]로 돌아올 수 있어요.'
          : '쓰던 감상은 저장되어 있어서 [이어 하기]로 돌아올 수 있어요.',
        ok: '홈으로',
      })
      if (!ok) return
    }
    await ctx.goHome()
  } finally {
    leaving = false
  }
}

el.goHome.addEventListener('click', leaveToHome)

// 끝내기 전: 쓰던 글 저장. 인터넷이 끊겨 저장하지 못했으면 한 번 더 묻기
// (로그아웃하면 공용 크롬북이므로 이 기기의 임시 저장 글도 지움 → 서버에 저장된 것만 남음)
async function saveBeforeLogout() {
  await autosave.flush()
  if (autosave.hasUnsaved()) {
    const ok = await confirmBox({
      title: '아직 저장하지 못한 글이 있어요',
      message: '인터넷이 끊겨서 쓰던 글 일부가 저장되지 않았어요. 지금 끝내면 그 부분은 사라져요. 인터넷이 다시 연결된 뒤에 끝내는 게 좋아요.',
      ok: '그래도 끝내기',
      cancel: '기다리기',
    })
    if (!ok) return false
  }
  unwatch?.()
  autosave.stop()
  return true
}

// 창을 닫거나 다른 탭으로 가면 바로 저장 (못 하면 이 기기에 보관돼 있음)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') autosave.flush()
})
window.addEventListener('pagehide', () => autosave.flush())
window.addEventListener('offline', () => notify('인터넷이 끊겼어요. 쓰는 내용은 이 기기에 보관해 둘게요.'))
window.addEventListener('online', () => notify('인터넷이 다시 연결됐어요.'))

init().catch(showFatal)
