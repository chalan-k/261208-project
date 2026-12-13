// [학생] 탭: 학생 만들기(번호 묶음) → 로그인 카드 인쇄, 학생 목록과 관리 (기능명세 5-3)
// - 번호 묶음 여러 줄: [시작 번호] 번부터 [인원] 명 (예: 1번부터 10명, 51번부터 10명), [+ 묶음 추가], 줄마다 [×]
//   미리보기 "만들 번호: 1~10, 51~60 (모두 20명)". 이미 있는 번호·묶음끼리 겹침·1~99 밖이면 올리브색 굵은 글씨로 알리고 [만들기]를 막음
//   이미 만든 반에도 같은 방법으로 더 추가(기존 학생은 그대로). 서버(teacher.mjs createStudents)도 한 번 더 검사
// 처음 비밀번호는 모두 1234 → 그대로 들어올 수 있고, 학생이 [내 정보]에서 바꿈. 비밀번호 칸 "1234 (아직 안 바꿈) / 학생이 바꿈" (students.pinChanged)
// 모든 작업은 서버 /api/teacher action "bulk" { classCode, numbers, op } (한 명이면 번호 하나)
// - 줄마다: 상태 칸 오른쪽에 [1234로 되돌리기] [잠김 풀기] [들어오기 막기 / 막기 풀기]
// - 표 위에 늘: [전체 잠김 풀기] [전체 비밀번호 1234로 되돌리기] + 잠김·막힘 차이 안내
// - 체크박스로 고르면 도구 막대 "○명 선택됨 …"
// 잠김 = 학생이 비밀번호를 5번 틀려 5분 동안 저절로 막힘 (students.locked + lockedUntil, 서버만 씀)
// 막힘 = 선생님이 일부러 막아 둠 (students.active = false)
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { listStudents } from '../lib/store.js'

export const PRINT_KEY = 'gcn:printCards'
const MIN_NO = 1
const MAX_NO = 99 // 학생 번호 1~99 (netlify/lib/pin.mjs MAX_NUMBER)

/** [1,2,3,5,51,52] → "1~3, 5, 51~52" */
function spans(numbers, sep = ', ') {
  const out = []
  for (let i = 0; i < numbers.length; i++) {
    let j = i
    while (j + 1 < numbers.length && numbers[j + 1] === numbers[j] + 1) j++
    out.push(i === j ? `${numbers[i]}` : `${numbers[i]}~${numbers[j]}`)
    i = j
  }
  return out.join(sep)
}
const LONG_PRESS_MS = 500

/** 번호를 인쇄 화면으로 넘기기 (카드에는 "처음 비밀번호: 1234"가 찍힘) */
function openPrintCards(cls, cards) {
  sessionStorage.setItem(
    PRINT_KEY,
    JSON.stringify({ classCode: cls.classCode, className: cls.name, url: `${location.origin}/`, cards }),
  )
  location.href = '/print-cards.html'
}

// pinChanged: false = 아직 1234, true = 학생이 바꿈, 값 없음 = 예전 방식(무작위 비밀번호로 만든 학생, 1234 아님)
function pinText(s) {
  if (s.pinChanged === false) return '<span class="st-pin st-pin--default">1234 (아직 안 바꿈)</span>'
  if (s.pinChanged === true) return '<span class="st-pin">학생이 바꿈</span>'
  return '<span class="st-pin" title="예전 방식으로 만든 학생이라 처음 비밀번호가 1234가 아니에요. 잊어버렸으면 [1234로 되돌리기]를 눌러 주세요.">1234 아님 (예전 방식)</span>'
}

/** 잠김이면 남은 분(1 이상), 아니면 0 */
export function lockedMinutes(s, now = Date.now()) {
  if (s.locked !== true) return 0
  const until = s.lockedUntil?.toMillis?.()
  if (until == null) return 5
  return until > now ? Math.max(1, Math.ceil((until - now) / 60000)) : 0
}
export const isLocked = (s, now) => lockedMinutes(s, now) > 0

function statusText(s) {
  const out = []
  if (s.active === false) out.push('<span class="st-status st-status--blocked">막힘 <span class="st-status__why">(선생님이 막음)</span></span>')
  const min = lockedMinutes(s)
  if (min) out.push(`<span class="st-status st-status--locked">잠김 <span class="st-status__why">(비밀번호 5번 틀림, ${min}분 뒤 자동으로 풀림)</span></span>`)
  return out.join('') || '<span class="st-status">사용 중</span>'
}

function formatTime(ts) {
  const d = ts?.toDate?.()
  if (!d) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "3번, 7번, 12번" (많으면 앞 12명만 쓰고 "…") */
export function numberList(numbers) {
  const shown = numbers.slice(0, 12).map((n) => `${n}번`).join(', ')
  return numbers.length > 12 ? `${shown} …` : shown
}

// 작업마다 버튼 이름, 한 줄 설명(마우스를 올리거나 길게 누르면), 확인 문구와 결과
export const OPS = {
  resetPin: {
    label: '1234로 되돌리기',
    tip: '비밀번호를 잊은 학생의 비밀번호를 1234로 되돌려요. 학생은 1234로 들어와 [내 정보]에서 다시 바꿀 수 있어요.',
    ok: '되돌리기',
    ask: (who) => `${who}의 비밀번호를 1234로 되돌릴까요?`,
    result: '학생은 1234로 들어올 수 있어요. 잠김도 함께 풀려요.',
    done: '비밀번호를 1234로 되돌렸어요',
  },
  unlock: {
    label: '잠김 풀기',
    tip: '비밀번호를 여러 번 틀려 잠긴 학생을 바로 풀어 줘요. 5분이 지나면 저절로도 풀려요.',
    ok: '잠김 풀기',
    ask: (who) => `${who}의 잠김을 풀까요?`,
    result: '비밀번호를 여러 번 틀려 잠긴 학생도 바로 다시 들어올 수 있어요.',
    done: '잠김을 풀었어요',
  },
  disable: {
    label: '들어오기 막기',
    tip: '전학 간 학생처럼 더 이상 쓰지 않는 번호를 막아요. 기록은 지워지지 않아요.',
    ok: '들어오기 막기',
    ask: (who) => `${who}${/학생$/.test(who) ? '이' : '이(가)'} 들어오지 못하게 막을까요?`,
    result: '이 학생들은 들어올 수 없게 돼요. 감상 기록은 지워지지 않고, [막기 풀기]로 되돌릴 수 있어요.',
    done: '들어오지 못하게 막았어요',
    danger: true,
  },
  enable: {
    label: '막기 풀기',
    tip: '선생님이 막아 둔 번호를 다시 들어올 수 있게 해요.',
    ok: '막기 풀기',
    ask: (who) => `${who}의 막기를 풀까요?`,
    result: '이 학생들은 다시 들어올 수 있게 돼요.',
    done: '막기를 풀었어요',
  },
}

// 표 위 "전체" 버튼
const ALL_OPS = {
  unlock: { label: '전체 잠김 풀기', ask: (n) => `우리 반 학생 ${n}명 모두의 잠김을 풀까요?`, ok: '모두 풀기' },
  resetPin: {
    label: '전체 비밀번호 1234로 되돌리기',
    ask: (n) => `우리 반 학생 ${n}명 모두의 비밀번호를 1234로 되돌릴까요?`,
    result: '학생들은 1234로 들어올 수 있어요.',
    ok: '모두 되돌리기',
  },
}

export async function render(panel, ctx) {
  const cls = ctx.currentClass
  if (!cls) {
    panel.innerHTML = `<h2>학생</h2><p class="placeholder-text">먼저 [반 설정]에서 반을 만들어 주세요.</p>`
    return
  }

  panel.innerHTML = `
    <h2>학생 <span class="sub">${esc(cls.name)} · <span class="mono">${esc(cls.classCode)}</span></span></h2>

    <section class="section">
      <h3>학생 만들기</h3>
      <form id="make-students" class="range-form" novalidate>
        <ol class="range-list" data-ranges aria-label="번호 묶음"></ol>
        <button type="button" class="btn btn--small" data-add-range>+ 묶음 추가</button>
        <p class="range-preview" data-preview aria-live="polite"></p>
        <p class="range-problem" data-problem role="alert" hidden></p>
        <div class="row-form">
          <button type="submit" class="btn btn--primary" data-make>학생 만들고 카드 인쇄</button>
          <span class="pin-hint">🔑 처음 비밀번호는 모두 <b>1234</b>예요. 학생은 들어와서 [내 정보]에서 바꿀 수 있어요.</span>
        </div>
      </form>
      <p class="help">번호는 1~99번. 이미 만든 반에도 묶음을 넣어 학생을 더 만들 수 있어요(있는 학생은 그대로). 비밀번호를 잊은 학생은 아래 표에서 [1234로 되돌리기]를 눌러 주세요.
        아직 1234인 동안은 반 코드와 번호를 아는 친구가 대신 들어갈 수 있으니, 학생들에게 [내 정보]에서 바꾸도록 안내해 주세요.</p>
      <p class="form-error" data-error role="alert" hidden></p>
    </section>

    <section class="section">
      <h3>학생 목록 <span class="sub" data-count></span></h3>
      <div class="st-all" data-all-bar hidden>
        <button type="button" class="st-btn" data-all-op="unlock" data-tip="${esc(OPS.unlock.tip)}">${ALL_OPS.unlock.label}</button>
        <button type="button" class="st-btn" data-all-op="resetPin" data-tip="${esc(OPS.resetPin.tip)}">${ALL_OPS.resetPin.label}</button>
        <p class="st-legend">잠김 = 비밀번호를 여러 번 틀려 잠깐 막힘 · 막힘 = 선생님이 막아 둠</p>
      </div>
      <div class="bulk-bar" data-bulk hidden></div>
      <div class="table-wrap" data-list><p class="placeholder-text">불러오는 중이에요…</p></div>
    </section>

    <div class="st-tip" data-tip-box role="tooltip" hidden></div>

    <dialog class="confirm-box" data-confirm aria-labelledby="confirm-q">
      <form method="dialog">
        <p class="confirm-box__q" id="confirm-q" data-q></p>
        <p class="confirm-box__result" data-result></p>
        <div class="confirm-box__actions">
          <button type="submit" class="nbtn" value="cancel">취소</button>
          <button type="submit" class="nbtn nbtn--dark" value="ok" data-ok></button>
        </div>
      </form>
    </dialog>`

  const error = panel.querySelector('[data-error]')
  const listBox = panel.querySelector('[data-list]')
  const allBar = panel.querySelector('[data-all-bar]')
  const bulkBar = panel.querySelector('[data-bulk]')
  const tipBox = panel.querySelector('[data-tip-box]')
  const confirmBox = panel.querySelector('[data-confirm]')
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

  let students = []
  const selected = new Set() // 고른 번호
  let busy = false

  // ── 확인 상자 (화면 안): 누른 버튼에 따라 true/false
  function ask({ question, result = '', ok }) {
    confirmBox.querySelector('[data-q]').textContent = question
    const r = confirmBox.querySelector('[data-result]')
    r.textContent = result
    r.hidden = !result
    const okBtn = confirmBox.querySelector('[data-ok]')
    okBtn.textContent = ok
    confirmBox.returnValue = ''
    confirmBox.showModal()
    okBtn.focus()
    return new Promise((resolve) => {
      confirmBox.addEventListener('close', () => resolve(confirmBox.returnValue === 'ok'), { once: true })
    })
  }

  async function runOp(op, numbers, question) {
    if (busy || !numbers.length) return
    hideTip()
    const o = OPS[op]
    const confirmed = await ask(
      question ?? { question: o.ask(`${numberList(numbers)} (${numbers.length}명)`), result: o.result, ok: o.ok },
    )
    if (!confirmed) return
    busy = true
    renderBars()
    try {
      const { done, skipped } = await callApi('teacher', { action: 'bulk', classCode: cls.classCode, numbers, op })
      ctx.notify(`${done}명 완료 · ${o.done}` + (skipped.length ? ` (없는 번호: ${skipped.join(', ')})` : ''))
      selected.clear()
    } catch (err) {
      console.error(err)
      ctx.notify(err.message || '잠깐 문제가 생겼어요. 다시 해 볼까요?')
    } finally {
      busy = false
    }
    await loadList()
  }

  // ── 표 위: 전체 버튼(늘) + 고른 학생이 있으면 도구 막대
  function renderBars() {
    allBar.hidden = !students.length
    allBar.querySelectorAll('button').forEach((b) => (b.disabled = busy))
    bulkBar.hidden = !selected.size
    if (!selected.size) {
      bulkBar.innerHTML = ''
      return
    }
    const dis = busy ? ' disabled' : ''
    bulkBar.innerHTML = `
      <span class="bulk-bar__count" aria-live="polite"><b>${selected.size}명</b> 선택됨</span>
      ${Object.entries(OPS)
        .map(([op, o]) => `<button type="button" class="st-btn" data-op="${op}" data-tip="${esc(o.tip)}"${dis}>${o.label}</button>`)
        .join('')}
      <span class="bulk-bar__spacer"></span>
      <button type="button" class="st-btn st-btn--plain" data-clear${dis}>선택 해제</button>`
  }

  function syncChecks() {
    for (const box of listBox.querySelectorAll('[data-pick]')) {
      box.checked = selected.has(Number(box.dataset.pick))
      box.closest('tr').classList.toggle('is-picked', box.checked)
    }
    const all = listBox.querySelector('[data-pick-all]')
    if (all) {
      all.checked = selected.size > 0 && selected.size === students.length
      all.indeterminate = selected.size > 0 && selected.size < students.length
    }
    renderBars()
  }

  // 줄마다 버튼 3개: [1234로 되돌리기] [잠김 풀기(잠겼을 때만 진하게)] [들어오기 막기 / 막기 풀기]
  function rowButtons(s) {
    const locked = isLocked(s)
    const blockOp = s.active === false ? 'enable' : 'disable'
    const btn = (op, extra = '') =>
      `<button type="button" class="st-btn" data-row-op="${op}" data-num="${s.number}" data-tip="${esc(OPS[op].tip)}"
               aria-label="${s.number}번 ${OPS[op].label}"${extra}>${OPS[op].label}</button>`
    return `<div class="st-actions">
      ${btn('resetPin')}
      ${btn('unlock', locked ? '' : ' aria-disabled="true"')}
      ${btn(blockOp)}
    </div>`
  }

  async function loadList() {
    try {
      students = await listStudents(cls.classCode)
    } catch (err) {
      console.error(err)
      listBox.innerHTML = `<p class="form-error">학생 목록을 불러오지 못했어요. ${
        err?.code === 'permission-denied' ? 'Firestore 보안 규칙을 최신(docs/firestore.rules)으로 게시했는지 확인해 주세요.' : '다시 시도해 주세요.'
      }</p>`
      allBar.hidden = true
      bulkBar.hidden = true
      return
    }
    for (const n of [...selected]) if (!students.some((s) => s.number === n)) selected.delete(n)
    panel.querySelector('[data-count]').textContent = `(${students.length}명)`
    if (rangesReady) checkRanges()
    if (!students.length) {
      listBox.innerHTML = '<p class="placeholder-text">아직 학생이 없어요. 위에서 번호 묶음을 넣고 만들어 주세요.</p>'
      renderBars()
      return
    }
    listBox.innerHTML = `
      <table class="table students-table">
        <thead><tr>
          <th scope="col" class="pick-cell"><label class="pick"><input type="checkbox" data-pick-all /><span class="visually-hidden">전체 선택</span></label></th>
          <th scope="col">번호</th><th scope="col">별명</th><th scope="col" class="st-time">마지막 입장</th><th scope="col">비밀번호</th><th scope="col">상태</th>
          <th scope="col">관리</th>
        </tr></thead>
        <tbody>
          ${students
            .map(
              (s) => `<tr class="${s.active === false ? 'is-disabled' : ''}${isLocked(s) ? ' is-locked' : ''}">
                <td class="pick-cell"><label class="pick"><input type="checkbox" data-pick="${s.number}" /><span class="visually-hidden">${s.number}번 선택</span></label></td>
                <td class="num-cell">${s.number}</td>
                <td>${s.nickname ? esc(s.nickname) : '<span class="muted">아직 없음</span>'}</td>
                <td class="st-time">${formatTime(s.lastLoginAt)}</td>
                <td>${pinText(s)}</td>
                <td class="st-status-cell">${statusText(s)}</td>
                <td class="st-actions-cell">${rowButtons(s)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
    syncChecks()
  }

  // ── 한 줄 설명: 마우스를 올리거나, 초점이 가거나, 길게 누르면
  let tipFor = null
  let tipTimer = null
  function showTip(btn) {
    const text = btn?.dataset.tip
    if (!text) return
    tipFor = btn
    tipBox.textContent = text
    tipBox.hidden = false
    const r = btn.getBoundingClientRect()
    const w = tipBox.offsetWidth
    const h = tipBox.offsetHeight
    const top = r.top - h - 8 < 4 ? r.bottom + 8 : r.top - h - 8
    tipBox.style.top = `${top}px`
    tipBox.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`
    btn.setAttribute('aria-describedby', 'st-tip-now')
    tipBox.id = 'st-tip-now'
  }
  function hideTip() {
    clearTimeout(tipTimer)
    tipFor?.removeAttribute('aria-describedby')
    tipFor = null
    tipBox.hidden = true
  }
  panel.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return
    const btn = e.target.closest('[data-tip]')
    if (!btn || btn === tipFor) return
    clearTimeout(tipTimer)
    tipTimer = setTimeout(() => showTip(btn), 350)
  })
  panel.addEventListener('pointerout', (e) => {
    const btn = e.target.closest('[data-tip]')
    if (btn && !btn.contains(e.relatedTarget)) hideTip()
  })
  panel.addEventListener('focusin', (e) => {
    const btn = e.target.closest('[data-tip]')
    if (btn && btn.matches(':focus-visible')) showTip(btn)
  })
  panel.addEventListener('focusout', (e) => {
    if (e.target.closest('[data-tip]')) hideTip()
  })
  // 길게 누르기(터치): 설명만 보여 주고 누른 것으로 치지 않음
  let press = null
  let suppressClick = false
  panel.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return
    const btn = e.target.closest('[data-tip]')
    if (!btn) return
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        suppressClick = true
        showTip(btn)
        press = null
      }, LONG_PRESS_MS),
    }
  })
  panel.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
      clearTimeout(press.timer)
      press = null
    }
  })
  const endPress = () => {
    if (press) clearTimeout(press.timer)
    press = null
  }
  panel.addEventListener('pointerup', endPress)
  panel.addEventListener('pointercancel', endPress)
  panel.addEventListener('contextmenu', (e) => {
    if (e.target.closest('[data-tip]')) e.preventDefault() // 길게 누를 때 뜨는 기본 메뉴 대신 설명
  })
  const onScroll = () => {
    if (!panel.isConnected) return window.removeEventListener('scroll', onScroll, true)
    if (!tipBox.hidden) hideTip()
  }
  window.addEventListener('scroll', onScroll, true)

  // ── 누르기 (줄 버튼, 전체 버튼, 도구 막대)
  panel.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('button')
      if (!btn) return
      if (suppressClick && btn.dataset.tip) {
        suppressClick = false
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      suppressClick = false
      if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return

      if (btn.dataset.rowOp) {
        const n = Number(btn.dataset.num)
        const o = OPS[btn.dataset.rowOp]
        // 한 명일 때는 '이 학생들은' → '이 학생은'
        return runOp(btn.dataset.rowOp, [n], { question: o.ask(`${n}번 학생`), result: o.result.replace('이 학생들은', '이 학생은'), ok: o.ok })
      }
      if (btn.dataset.allOp) {
        const op = btn.dataset.allOp
        const a = ALL_OPS[op]
        return runOp(
          op,
          students.map((s) => s.number),
          { question: a.ask(students.length), result: a.result ?? OPS[op].result, ok: a.ok },
        )
      }
      if (btn.dataset.op) return runOp(btn.dataset.op, [...selected].sort((x, y) => x - y))
      if (btn.hasAttribute('data-clear')) {
        selected.clear()
        syncChecks()
      }
    },
    true,
  )

  // ── 체크박스
  listBox.addEventListener('change', (e) => {
    if (e.target.matches('[data-pick-all]')) {
      if (e.target.checked) students.forEach((s) => selected.add(s.number))
      else selected.clear()
    } else if (e.target.matches('[data-pick]')) {
      const n = Number(e.target.dataset.pick)
      if (e.target.checked) selected.add(n)
      else selected.delete(n)
    } else return
    syncChecks()
  })

  // ══ 학생 만들기: 번호 묶음 ══
  const form = panel.querySelector('#make-students')
  const rangeList = form.querySelector('[data-ranges]')
  const preview = form.querySelector('[data-preview]')
  const problem = form.querySelector('[data-problem]')
  const makeBtn = form.querySelector('[data-make]')
  let rangesReady = false

  function rangeRowHtml(start, count) {
    return `<li class="range-row">
      <input type="number" inputmode="numeric" min="${MIN_NO}" max="${MAX_NO}" data-start value="${esc(start)}" />
      <span>번부터</span>
      <input type="number" inputmode="numeric" min="1" max="${MAX_NO}" data-howmany value="${esc(count)}" />
      <span>명</span>
      <button type="button" class="range-row__x" data-remove-range>×</button>
    </li>`
  }

  /** 줄마다 이름표(스크린 리더)와 [×] (한 줄뿐이면 [×] 숨김) */
  function relabelRows() {
    const rows = [...rangeList.children]
    rows.forEach((row, i) => {
      row.querySelector('[data-start]').setAttribute('aria-label', `${i + 1}번째 묶음 시작 번호`)
      row.querySelector('[data-howmany]').setAttribute('aria-label', `${i + 1}번째 묶음 인원`)
      const x = row.querySelector('[data-remove-range]')
      x.setAttribute('aria-label', `${i + 1}번째 묶음 지우기`)
      x.hidden = rows.length === 1
    })
  }

  function addRange(start, count) {
    rangeList.insertAdjacentHTML('beforeend', rangeRowHtml(start, count))
    relabelRows()
    checkRanges()
  }

  /** 지금 줄들을 읽어 { numbers, problems } (problems가 있으면 [만들기] 막음) */
  function readRanges() {
    const problems = []
    const ranges = []
    const owner = new Map() // 번호 → 몇 번째 묶음
    ;[...rangeList.children].forEach((row, i) => {
      const startText = row.querySelector('[data-start]').value.trim()
      const countText = row.querySelector('[data-howmany]').value.trim()
      const start = Number(startText)
      const count = Number(countText)
      if (!startText || !countText || !Number.isInteger(start) || !Number.isInteger(count) || count < 1) {
        problems.push(`${i + 1}번째 묶음의 시작 번호와 인원을 넣어 주세요.`)
        return
      }
      const end = start + count - 1
      if (start < MIN_NO || end > MAX_NO) {
        problems.push(`${start}번부터 ${count}명이면 ${end}번까지라 번호 범위(1~${MAX_NO}번)를 넘어요.`)
        return
      }
      ranges.push({ start, count })
      for (let n = start; n <= end; n++) {
        if (owner.has(n)) problems.push(`${n}번이 ${owner.get(n) + 1}번째·${i + 1}번째 묶음에 함께 들어 있어요.`)
        else owner.set(n, i)
      }
    })
    const numbers = [...owner.keys()].sort((a, b) => a - b)
    const have = new Set(students.map((s) => s.number))
    const taken = numbers.filter((n) => have.has(n))
    if (taken.length) problems.push(`${spans(taken)}번은 이미 있어요.`)
    return { ranges, numbers, problems: [...new Set(problems)] }
  }

  function checkRanges() {
    const { numbers, problems } = readRanges()
    preview.innerHTML = numbers.length
      ? `만들 번호: <b class="mono">${esc(spans(numbers, ', '))}</b> (모두 ${numbers.length}명)`
      : '만들 번호가 없어요.'
    problem.innerHTML = problems.slice(0, 4).map((p) => `<span>${esc(p)}</span>`).join('')
    problem.hidden = !problems.length
    makeBtn.disabled = !rangesReady || busy || !numbers.length || problems.length > 0
    return { numbers, problems }
  }

  /** 처음 줄: 학생이 없으면 1번부터 (반 인원 또는 25)명, 있으면 마지막 번호 다음부터 1명 */
  function initRanges() {
    if (rangesReady) return checkRanges()
    rangesReady = true
    const max = students.reduce((m, s) => Math.max(m, s.number), 0)
    if (!students.length) addRange(1, Math.min(MAX_NO, cls.studentCount || 25))
    else addRange(Math.min(MAX_NO, max + 1), 1)
  }

  form.addEventListener('input', checkRanges)
  form.querySelector('[data-add-range]').addEventListener('click', () => {
    const { numbers } = readRanges()
    const last = Math.max(0, ...numbers, ...students.map((s) => s.number))
    addRange(Math.min(MAX_NO, last + 1), 1)
    rangeList.lastElementChild.querySelector('[data-start]').focus()
  })
  rangeList.addEventListener('click', (e) => {
    const x = e.target.closest('[data-remove-range]')
    if (!x || rangeList.children.length === 1) return
    const row = x.closest('.range-row')
    const next = row.nextElementSibling ?? row.previousElementSibling
    row.remove()
    relabelRows()
    checkRanges()
    next?.querySelector('[data-start]')?.focus()
  })

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    showError('')
    const { ranges, problems } = readRanges()
    if (problems.length || !ranges.length) return checkRanges()
    makeBtn.disabled = true
    try {
      const { created } = await callApi('teacher', { action: 'createStudents', classCode: cls.classCode, ranges })
      openPrintCards(cls, created)
      return
    } catch (err) {
      console.error(err)
      showError(err.message)
      await loadList() // 그 사이 다른 곳에서 만든 번호가 있으면 다시 검사
    }
    checkRanges()
  })

  await loadList()
  initRanges()
}
