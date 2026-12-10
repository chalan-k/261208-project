// 로그인 카드 인쇄: A4 한 장에 10장(2×5)
// 교사 화면이 sessionStorage에 넘긴 { classCode, className, url, cards:[{number}] }를 씀
import '../styles/base.css'
import '../styles/print.css'
import { esc } from '../lib/dom.js'

const PRINT_KEY = 'gcn:printCards' // src/teacher/studentsTab.js와 같은 값
const PER_PAGE = 10

const sheets = document.querySelector('#sheets')
const summary = document.querySelector('#summary')

function readData() {
  try {
    return JSON.parse(sessionStorage.getItem(PRINT_KEY))
  } catch {
    return null
  }
}

// 처음 비밀번호는 모두 1234 (학생이 처음 들어올 때 새로 만듦) → 카드에는 PIN 대신 이 안내
const FIRST_PIN = '1234'

function card({ classCode, url }, { number }) {
  return `
    <article class="login-card">
      <header class="login-card__head">
        <img src="/lumi.svg" alt="" width="28" height="28">
        <span>그림친구 감상노트</span>
      </header>
      <dl class="login-card__info">
        <div><dt>반 코드</dt><dd class="big mono">${esc(classCode)}</dd></div>
        <div><dt>번호</dt><dd class="big">${esc(number)}</dd></div>
        <div><dt>처음 비밀번호</dt><dd class="big mono">${FIRST_PIN}</dd></div>
      </dl>
      <p class="login-card__tip">처음 들어가면 나만의 비밀번호를 새로 만들어요.</p>
      <p class="login-card__url">접속 주소: <span class="mono">${esc(url)}</span></p>
      <p class="login-card__name">이름: <span class="blank"></span></p>
    </article>`
}

function render() {
  const data = readData()
  const cards = data?.cards ?? []
  document.querySelector('#print').disabled = !cards.length
  document.querySelector('#clear').hidden = !cards.length
  document.querySelector('#warn').hidden = !cards.length

  if (!cards.length) {
    summary.textContent = '인쇄할 카드가 없어요. 선생님 화면 > [학생] 탭에서 학생을 만들거나 PIN을 다시 만들어 주세요.'
    sheets.innerHTML = ''
    return
  }

  const pages = Math.ceil(cards.length / PER_PAGE)
  summary.textContent = `${data.className} (${data.classCode}) · 카드 ${cards.length}장 · A4 ${pages}장`
  const sorted = [...cards].sort((a, b) => a.number - b.number)
  sheets.innerHTML = Array.from({ length: pages }, (_, p) => {
    const slice = sorted.slice(p * PER_PAGE, (p + 1) * PER_PAGE)
    return `<section class="sheet" aria-label="${p + 1}쪽">${slice.map((c) => card(data, c)).join('')}</section>`
  }).join('')
}

document.querySelector('#print').addEventListener('click', () => window.print())

document.querySelector('#clear').addEventListener('click', () => {
  if (!confirm('인쇄할 카드 목록을 지울까요?')) return
  sessionStorage.removeItem(PRINT_KEY)
  render()
})

render()
