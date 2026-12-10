// 첫 화면
// - 선생님 로그인 → 구글 로그인 → teacher.html
// - 학생 입장 → 반 코드 → 번호(1~40) → PIN 4자리 → /api/student-login → 맞춤 토큰 로그인
//   → 별명이 없으면 별명 정하기 → student.html
import '../styles/base.css'
import '../styles/home.css'
import { isFirebaseConfigured } from '../lib/firebase.js'
import { signInWithGoogle, signInStudent, signOutUser, authErrorMessage } from '../lib/auth.js'
import { callApi } from '../lib/api.js'
import { setNickname } from '../lib/store.js'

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

// ── 학생 입장
const entry = { classCode: '', number: null, pin: '', uid: null }
const FLOW = ['class', 'number', 'pin']
let current = 'class'

function showEntryView(view) {
  current = view
  $('#view-home').hidden = true
  $('#view-entry').hidden = false
  document.querySelectorAll('[data-view]').forEach((s) => (s.hidden = s.dataset.view !== view))
  // 단계 표시 (별명 단계에서는 숨김)
  const idx = FLOW.indexOf(view)
  $('.entry__steps').hidden = idx < 0
  document.querySelectorAll('.entry__steps li').forEach((li, i) => {
    li.classList.toggle('is-done', i < idx)
    if (i === idx) li.setAttribute('aria-current', 'step')
    else li.removeAttribute('aria-current')
  })
  $('#entry-back').hidden = view === 'nickname'
  const focusTarget = { class: '#class-code', number: '.number-grid button', pin: '.keypad .key', nickname: '#nickname' }[view]
  document.querySelector(focusTarget)?.focus()
}

function showHome() {
  $('#view-entry').hidden = true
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
  entry.pin = ''
  $('[data-who]').textContent = `${entry.classCode} · ${entry.number}번`
  setError($('#pin-error'), '')
  renderPin()
  showEntryView('pin')
})

// ③ PIN 키패드
let busy = false
function renderPin() {
  $('.pin-dots').innerHTML = Array.from(
    { length: 4 },
    (_, i) => `<span class="dot ${i < entry.pin.length ? 'is-filled' : ''}"></span>`,
  ).join('')
  $('.pin-dots').setAttribute('aria-label', `${entry.pin.length}자리 입력함`)
}

function pressKey(key) {
  if (busy) return
  if (key === 'clear') entry.pin = ''
  else if (key === 'back') entry.pin = entry.pin.slice(0, -1)
  else if (/^\d$/.test(key) && entry.pin.length < 4) entry.pin += key
  setError($('#pin-error'), '')
  renderPin()
  if (entry.pin.length === 4) login()
}

$('.keypad').addEventListener('click', (e) => {
  const key = e.target.closest('[data-key]')?.dataset.key
  if (key) pressKey(key)
})
// 키보드 숫자도 받기
document.addEventListener('keydown', (e) => {
  if (current !== 'pin' || $('#view-entry').hidden) return
  if (/^\d$/.test(e.key)) pressKey(e.key)
  else if (e.key === 'Backspace') pressKey('back')
})

async function login() {
  busy = true
  $('.keypad').classList.add('is-busy')
  try {
    // 다른 사람이 쓰던 로그인이 남아 있으면 먼저 정리 (공용 크롬북)
    await signOutUser().catch(() => {})
    const { token, needsNickname } = await callApi('student-login', {
      classCode: entry.classCode,
      number: entry.number,
      pin: entry.pin,
    })
    const user = await signInStudent(token)
    entry.uid = user.uid
    if (needsNickname) showEntryView('nickname')
    else location.href = '/student.html'
  } catch (err) {
    console.error(err)
    entry.pin = ''
    renderPin()
    setError($('#pin-error'), err.message || '반 코드, 번호, 비밀번호를 다시 확인해 주세요.')
  } finally {
    busy = false
    $('.keypad').classList.remove('is-busy')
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
