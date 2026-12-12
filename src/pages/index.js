// 첫 화면
// - 선생님 로그인 → 구글 로그인 → teacher.html
// - 학생 입장 → 반 코드 → 번호(1~40) → 비밀번호 4자리 → /api/student-login → 맞춤 토큰 로그인
//   → (처음 비밀번호 1234로 들어왔으면) 나만의 비밀번호 만들기 → /api/student-pin   ※ 건너뛸 수 없음
//   → (별명이 없으면) 별명 정하기 → student.html
// - 다른 화면에서 "아직 1234"인 학생을 /?pin=1 로 돌려보내면 바로 비밀번호 만들기 화면을 보여 줌
import '../styles/base.css'
import '../styles/home.css'
import '../styles/theme.css' // 화이트 큐브 미술관 모양 (마지막에 불러와 덮어씀)
import { isFirebaseConfigured } from '../lib/firebase.js'
import { signInWithGoogle, signInStudent, signOutUser, authErrorMessage } from '../lib/auth.js'
import { callApi } from '../lib/api.js'
import { setNickname, getCurrentStudent, getClass } from '../lib/store.js'
import { clearLocalDrafts } from '../lib/autosave.js'
import { whoAmI, goHomeOf } from '../components/topbar.js'

const $ = (sel) => document.querySelector(sel)
const homeError = $('#home-error')

function showHomeError(message) {
  homeError.textContent = message || ''
  homeError.hidden = !message
}

function setError(el, message) {
  el.textContent = message || ''
  el.hidden = !message
}

// ── 선생님 로그인
const teacherBtn = $('#teacher-login')
const teacherLabel = teacherBtn.textContent
teacherBtn.addEventListener('click', async () => {
  showHomeError('')
  if (!isFirebaseConfigured) return showHomeError('Firebase 설정값이 없어요. .env.local을 확인해 주세요.')
  teacherBtn.disabled = true
  teacherBtn.textContent = '로그인하는 중…'
  try {
    await signInWithGoogle()
    location.href = '/teacher.html'
  } catch (err) {
    console.error(err)
    const message = authErrorMessage(err)
    if (message) showHomeError(message)
    teacherBtn.disabled = false
    teacherBtn.textContent = teacherLabel
  }
})

// ══ 숫자 키패드 (비밀번호 입력, 나만의 비밀번호 만들기가 함께 씀) ══
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back']
function createKeypad(view, { onComplete }) {
  const pad = view.querySelector('[data-keypad]')
  const dots = view.querySelector('.pin-dots')
  pad.setAttribute('role', 'group')
  pad.setAttribute('aria-label', '숫자 키패드')
  pad.innerHTML = KEYS.map((k) =>
    k === 'clear'
      ? '<button type="button" class="key key--muted" data-key="clear">처음부터</button>'
      : k === 'back'
        ? '<button type="button" class="key key--muted" data-key="back" aria-label="한 자리 지우기">⌫</button>'
        : `<button type="button" class="key" data-key="${k}">${k}</button>`,
  ).join('')

  let value = ''
  let busy = false
  const render = () => {
    dots.innerHTML = Array.from({ length: 4 }, (_, i) => `<span class="dot ${i < value.length ? 'is-filled' : ''}"></span>`).join('')
    dots.setAttribute('aria-label', `${value.length}자리 입력함`)
  }
  function press(key) {
    if (busy) return
    if (key === 'clear') value = ''
    else if (key === 'back') value = value.slice(0, -1)
    else if (/^\d$/.test(key) && value.length < 4) value += key
    render()
    if (value.length === 4) onComplete(value)
  }
  pad.addEventListener('click', (e) => {
    const key = e.target.closest('[data-key]')?.dataset.key
    if (key) press(key)
  })
  render()
  return {
    press,
    reset() {
      value = ''
      render()
    },
    setBusy(on) {
      busy = on
      pad.classList.toggle('is-busy', on)
    },
    focus: () => pad.querySelector('.key')?.focus(),
  }
}

// ── 학생 입장
const entry = { classCode: '', number: null, uid: null, needsNickname: false }
const FLOW = ['class', 'number', 'pin']
const NO_BACK = ['newpin', 'nickname'] // 로그인한 뒤의 화면: 뒤로 갈 수 없음
let current = 'class'

const pinView = $('[data-view="pin"]')
const newPinView = $('[data-view="newpin"]')
const loginPad = createKeypad(pinView, { onComplete: login })
const newPad = createKeypad(newPinView, { onComplete: onNewPinEntered })
const padOf = { pin: loginPad, newpin: newPad }

function showEntryView(view) {
  current = view
  $('#view-home').hidden = true
  $('#view-resume').hidden = true
  $('#view-entry').hidden = false
  document.querySelectorAll('[data-view]').forEach((s) => (s.hidden = s.dataset.view !== view))
  // 단계 표시 (로그인한 뒤의 화면에서는 숨김)
  const idx = FLOW.indexOf(view)
  $('.entry__steps').hidden = idx < 0
  document.querySelectorAll('.entry__steps li').forEach((li, i) => {
    li.classList.toggle('is-done', i < idx)
    if (i === idx) li.setAttribute('aria-current', 'step')
    else li.removeAttribute('aria-current')
  })
  $('#entry-back').hidden = NO_BACK.includes(view)
  if (padOf[view]) padOf[view].focus()
  else document.querySelector({ class: '#class-code', number: '.number-grid button', nickname: '#nickname' }[view])?.focus()
}

function showHome() {
  $('#view-entry').hidden = true
  $('#view-resume').hidden = true
  $('#view-home').hidden = false
  $('#student-start').focus()
}

$('#student-start').addEventListener('click', () => {
  showHomeError('')
  if (!isFirebaseConfigured) return showHomeError('Firebase 설정값이 없어요. 선생님께 알려 주세요.')
  showEntryView('class')
})

$('#entry-back').addEventListener('click', () => {
  const idx = FLOW.indexOf(current)
  if (idx <= 0) showHome()
  else showEntryView(FLOW[idx - 1])
})

// 키보드 숫자도 받기 (지금 보이는 키패드로)
document.addEventListener('keydown', (e) => {
  const pad = padOf[current]
  if (!pad || $('#view-entry').hidden) return
  if (/^\d$/.test(e.key)) pad.press(e.key)
  else if (e.key === 'Backspace') pad.press('back')
})

// ① 반 코드: 입력하는 대로 대문자로
const codeInput = $('#class-code')
codeInput.addEventListener('input', () => {
  const pos = codeInput.selectionStart
  codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  codeInput.setSelectionRange(pos, pos)
})
$('#class-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const code = codeInput.value.trim().toUpperCase()
  if (!/^[A-Z0-9]{4,8}$/.test(code)) {
    codeInput.focus()
    codeInput.classList.add('is-invalid')
    return
  }
  codeInput.classList.remove('is-invalid')
  entry.classCode = code
  showEntryView('number')
})

// ② 번호 1~40
$('.number-grid').innerHTML = Array.from(
  { length: 40 },
  (_, i) => `<button type="button" class="num" data-num="${i + 1}">${i + 1}</button>`,
).join('')
$('.number-grid').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-num]')
  if (!btn) return
  entry.number = Number(btn.dataset.num)
  $('[data-who]').textContent = `${entry.classCode} · ${entry.number}번`
  setError($('#pin-error'), '')
  loginPad.reset()
  showEntryView('pin')
})

// ③ 비밀번호로 입장
async function login(pin) {
  loginPad.setBusy(true)
  try {
    // 다른 사람이 쓰던 로그인이 남아 있으면 먼저 정리 (공용 크롬북)
    await signOutUser().catch(() => {})
    const { token, needsPinChange, needsNickname } = await callApi('student-login', {
      classCode: entry.classCode,
      number: entry.number,
      pin,
    })
    const user = await signInStudent(token)
    entry.uid = user.uid
    entry.needsNickname = needsNickname
    if (needsPinChange) startNewPin()
    else afterPin()
  } catch (err) {
    console.error(err)
    loginPad.reset()
    setError($('#pin-error'), err.message || '반 코드, 번호, 비밀번호를 다시 확인해 주세요.')
  } finally {
    loginPad.setBusy(false)
  }
}

function afterPin() {
  if (entry.needsNickname) showEntryView('nickname')
  else location.href = '/student.html'
}

// ③-2 나만의 비밀번호 만들기: 두 번 눌러 같은지 확인
let firstNewPin = null
function weakPinReason(pin) {
  // 서버(netlify/lib/pin.mjs)와 같은 검사. 최종 확인은 서버가 함
  if (/^(\d)\1{3}$/.test(pin)) return '같은 숫자 4개는 쓸 수 없어요. 다른 숫자를 섞어 주세요.'
  if (pin === '1234' || pin === '4321') return '1234나 4321은 너무 쉬워요. 다른 숫자로 만들어 주세요.'
  return null
}

function startNewPin() {
  firstNewPin = null
  $('[data-newpin-step]').textContent = '새 비밀번호를 눌러 주세요.'
  setError($('#newpin-error'), '')
  newPad.reset()
  showEntryView('newpin')
}

async function onNewPinEntered(pin) {
  const error = $('#newpin-error')
  if (!firstNewPin) {
    const weak = weakPinReason(pin)
    if (weak) {
      setError(error, weak)
      newPad.reset()
      return
    }
    firstNewPin = pin
    setError(error, '')
    $('[data-newpin-step]').textContent = '한 번 더 똑같이 눌러 주세요.'
    newPad.reset()
    return
  }
  if (pin !== firstNewPin) {
    setError(error, '두 번 누른 비밀번호가 달라요. 처음부터 다시 만들어요.')
    firstNewPin = null
    $('[data-newpin-step]').textContent = '새 비밀번호를 눌러 주세요.'
    newPad.reset()
    return
  }
  newPad.setBusy(true)
  $('[data-newpin-step]').textContent = '저장하는 중이에요…'
  try {
    await callApi('student-pin', { newPin: pin })
    afterPin()
  } catch (err) {
    console.error(err)
    setError(error, err.status ? err.message : '인터넷이 잠깐 끊겼어요. 다시 만들어 볼까요?')
    firstNewPin = null
    $('[data-newpin-step]').textContent = '새 비밀번호를 눌러 주세요.'
    newPad.reset()
  } finally {
    newPad.setBusy(false)
  }
}

// ④ 별명
$('#nick-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const input = $('#nickname')
  const nickname = input.value.trim()
  const error = $('#nick-error')
  if (nickname.length < 2 || nickname.length > 8) {
    setError(error, '별명은 2~8자로 써 주세요.')
    input.focus()
    return
  }
  const btn = e.submitter
  if (btn) btn.disabled = true
  try {
    await setNickname(entry.uid, nickname)
    location.href = '/student.html'
  } catch (err) {
    console.error(err)
    setError(error, '인터넷이 잠깐 끊겼어요. 다시 눌러 볼까요?')
    if (btn) btn.disabled = false
  }
})

// ══ 이미 로그인한 상태로 들어왔을 때 (로고·주소창 등) ══
// 로그인 첫 화면 대신 "○○반 ○번으로 들어와 있어요 [계속하기] [다른 사람으로 들어가기]"
async function showResume() {
  const who = await whoAmI()
  if (!who) return
  // 그 사이 학생이 입장 단계를 시작했으면 방해하지 않음
  if (!$('#view-entry').hidden) return
  let text
  if (who.role === 'student') {
    const cls = await getClass(who.classCode).catch(() => null)
    const className = cls?.name ? cls.name : `${who.classCode}반`
    text = `${className} ${who.number}번${who.nickname ? `(${who.nickname})` : ''}으로 들어와 있어요.`
  } else {
    text = `${who.name ? `${who.name} 선생님` : '선생님'}으로 로그인되어 있어요.`
  }
  $('#resume-who').textContent = text
  $('#view-home').hidden = true
  $('#view-resume').hidden = false
  $('#resume-continue').focus()

  $('#resume-continue').onclick = () => {
    if (who.role === 'teacher') return goHomeOf(who)
    // 학생: 아직 1234면 새 비밀번호, 별명이 없으면 별명부터 (student.html도 같은 검사를 함)
    entry.uid = who.uid
    entry.needsNickname = !who.nickname
    if (who.pinChanged === false) return startNewPin()
    afterPin()
  }
  const switchBtn = $('#resume-switch')
  switchBtn.onclick = async () => {
    switchBtn.disabled = true
    // 앞사람 로그인을 정리하고 이 기기의 임시 저장 글도 지움 (공용 크롬북)
    await signOutUser().catch(() => {})
    clearLocalDrafts()
    sessionStorage.clear()
    switchBtn.disabled = false
    showHome()
  }
}

if (isFirebaseConfigured && !new URLSearchParams(location.search).has('pin')) {
  showResume().catch((err) => console.error(err))
}

// 다른 화면이 "아직 비밀번호를 바꾸지 않은 학생"을 돌려보낸 경우 (/?pin=1)
if (isFirebaseConfigured && new URLSearchParams(location.search).has('pin')) {
  history.replaceState(null, '', '/')
  getCurrentStudent()
    .then((student) => {
      if (!student || student.pinChanged !== false) return
      entry.uid = student.uid
      entry.needsNickname = !student.nickname
      startNewPin()
    })
    .catch((err) => console.error(err))
}
