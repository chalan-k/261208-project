// [반 설정] 탭 (기능명세 5-2) — 넓은 화면은 왼쪽 2/3 · 오른쪽 1/3, 900px보다 좁으면 내 반 → 설정 → 반 정리 순서로 쌓임
// - 왼쪽: 선택한 반의 설정 (classSettings.js: 작품 고르기 화면 · 갤러리 · 루미 대화 횟수 · 저장 막대)
// - 오른쪽: 내 반 → 새 반 만들기 → 반 정리
//   · 내 반: 지금 반은 이름·학년·반 코드(크게, 복사)·학생 수(실제 학생 수를 셈), 반이 여러 개면 목록 → 누르면 그 반 설정이 왼쪽에 열림
//   · + 새 반 만들기: 접혀 있다가 누르면 펼쳐짐. 반 코드·반 이름·학년 수준 + 학생 번호([1]번부터 [25]명, 또는 "번호가 띄엄띄엄이에요" → 1-20, 51-55, 60)
//     [반 만들기] → 반(Firestore) + 학생(PIN 1234, 서버 createStudents { numbers })이 한 번에 → "○○반을 만들었어요. 학생 n명 (1~25번)" [학생 보기] [로그인 카드 인쇄]
//   · 반 정리 (다른 성격의 칸: --zone-bg 바탕 + 점선 테두리, "조심해서 쓰는 설정"): "반 정리 · 지금 반 이름"
//     [보관하기](목록에서 숨김, 되살릴 수 있음) [반 삭제](벽돌색 --danger, 확인 창 → 서버 teacher deleteClass, deleteClassDialog.js)
//     맨 아래 "보관한 반 (n)" (보관한 반이 있을 때만) → [되살리기] [반 삭제]
// 학생에게 보여 줄 작품은 [작품] 탭에서
import { esc } from '../lib/dom.js'
import { callApi } from '../lib/api.js'
import { createClass, setClassArchived, countStudents } from '../lib/store.js'
import { parseNumberList, rangeNumbers, spans } from '../lib/numberList.js'
import { renderClassSettings } from './classSettings.js'
import { openDeleteClassDialog } from './deleteClassDialog.js'
import { openPrintCards } from './studentsTab.js'
import { confirmBox } from '../components/confirmBox.js'

// 학생이 헷갈리는 글자(0/O, 1/I/L)를 뺀 영문 대문자+숫자
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_RE = /^[A-Z0-9]{4,8}$/

// 휴지통 선 아이콘 (16px, 글자색)
const TRASH_ICON = `<svg class="cs-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.6 6.5v4.5M9.4 6.5v4.5"/></svg>`

export function newClassCode(length = 6) {
  const values = crypto.getRandomValues(new Uint32Array(length))
  let code = Array.from(values, (v) => CODE_CHARS[v % CODE_CHARS.length]).join('')
  // 숫자와 영문이 섞이게
  if (!/[0-9]/.test(code)) code = code.slice(0, -1) + '7'
  if (!/[A-Z]/.test(code)) code = 'K' + code.slice(1)
  return code
}

/** 반 바꾸기: 위의 "우리 반 ▼"와 같은 길로 (저장하지 않은 변경이 있으면 먼저 물어봄) */
function switchClass(code) {
  const select = document.querySelector('#class-select')
  if (!select || select.value === code) return
  select.value = code
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

/** "601" → "601반", "4학년 2반" → "4학년 2반" */
const classLabel = (name) => (/반$/.test(name) ? name : `${name}반`)

export function render(panel, ctx) {
  const { classes } = ctx
  const archived = ctx.archivedClasses ?? []
  const cur = ctx.currentClass
  const created = ctx.justCreated // 방금 만든 반 (한 번만 보여 줌)
  ctx.justCreated = null
  let newOpen = !classes.length && !created // 반이 하나도 없으면 처음부터 펼쳐 둠
  const showZone = !!cur || archived.length > 0

  panel.innerHTML = `
    <h2>반 설정</h2>
    <div class="cs-layout">
      <div class="cs-main" data-settings></div>

      <aside class="cs-side" aria-label="반 관리">
        <section class="cs-box" aria-labelledby="cs-my-title">
          <h3 class="cs-box__title" id="cs-my-title">내 반 <span class="cs-box__count">${classes.length ? `${classes.length}개` : ''}</span></h3>
          ${
            cur
              ? `<div class="cs-current">
                   <p class="cs-current__name">${esc(cur.name)}</p>
                   <p class="cs-current__meta">${esc(cur.gradeLevel)}학년 · 학생 <span data-student-count="${esc(cur.classCode)}">${esc(cur.studentCount ?? 0)}</span>명</p>
                   <p class="cs-current__label">반 코드 <span class="cs-desc">(학생이 들어올 때 넣어요)</span></p>
                   <div class="cs-code">
                     <span class="cs-code__value mono" data-code>${esc(cur.classCode)}</span>
                     <button type="button" class="nbtn nbtn--small" data-copy>복사</button>
                   </div>
                 </div>`
              : '<p class="cs-desc">아직 만든 반이 없어요. 아래에서 반을 만들어 주세요.</p>'
          }
          ${
            classes.length > 1
              ? `<ul class="cs-classes" aria-label="다른 반 고르기">
                   ${classes
                     .map(
                       (c) => `<li><button type="button" class="cs-class" data-class="${esc(c.classCode)}" aria-current="${c.classCode === cur?.classCode}">
                         <span class="cs-class__name">${esc(c.name)}</span>
                         <span class="cs-class__meta">${esc(c.gradeLevel)}학년 · <span class="mono">${esc(c.classCode)}</span> · <span data-student-count="${esc(c.classCode)}">${esc(c.studentCount ?? 0)}</span>명</span>
                       </button></li>`,
                     )
                     .join('')}
                 </ul>`
              : ''
          }
        </section>

        <section class="cs-box">
          ${
            created
              ? `<div class="cs-made" role="status">
                   <p class="cs-made__title">${esc(classLabel(created.name))}을 만들었어요.</p>
                   <p class="cs-made__meta">${
                     created.error
                       ? `<span class="cs-made__warn">학생은 만들지 못했어요: ${esc(created.error)} [학생] 탭의 [+ 학생 추가]로 넣어 주세요.</span>`
                       : `학생 ${created.numbers.length}명 (${esc(spans(created.numbers))}번) · 처음 비밀번호 1234`
                   }</p>
                   <div class="cs-made__actions">
                     <button type="button" class="nbtn nbtn--dark nbtn--small" data-go-students>학생 보기</button>
                     ${created.error ? '' : '<button type="button" class="nbtn nbtn--small" data-print-made>로그인 카드 인쇄</button>'}
                   </div>
                 </div>`
              : ''
          }
          <button type="button" class="cs-new-toggle" data-new-toggle aria-expanded="${newOpen}" aria-controls="cs-new-form">
            <span aria-hidden="true">${newOpen ? '−' : '+'}</span> 새 반 만들기
          </button>
          <form class="cs-new" id="cs-new-form" novalidate ${newOpen ? '' : 'hidden'}>
            <div class="cs-field">
              <label for="nc-code">반 코드</label>
              <div class="cs-inline">
                <input id="nc-code" class="mono cs-input cs-input--code" type="text" maxlength="8" autocomplete="off"
                       autocapitalize="characters" spellcheck="false" value="${newClassCode()}" />
                <button type="button" class="nbtn nbtn--small" data-regen>다른 코드</button>
              </div>
              <p class="cs-desc">헷갈리는 글자(0, O, 1, I, L)는 뺐어요. <b>만든 뒤에는 바꿀 수 없어요.</b></p>
            </div>
            <div class="cs-field">
              <label for="nc-name">반 이름</label>
              <input id="nc-name" class="cs-input" type="text" maxlength="20" placeholder="예: 4학년 2반" />
            </div>
            <fieldset class="cs-field">
              <legend>학년 수준</legend>
              <div class="seg" role="radiogroup" aria-label="학년 수준">
                ${[3, 4, 5, 6]
                  .map((g) => `<label class="seg__item"><input type="radio" name="grade" value="${g}" ${g === 4 ? 'checked' : ''}><span>${g}학년</span></label>`)
                  .join('')}
              </div>
              <p class="cs-desc">루미 말투와 소개 글 수준이 정해져요 (3~4학년용 / 5~6학년용).</p>
            </fieldset>
            <div class="cs-field" data-num-simple>
              <span class="cs-label" id="nc-num-label">학생 번호</span>
              <div class="cs-inline cs-num" role="group" aria-labelledby="nc-num-label">
                <input id="nc-start" class="cs-input cs-input--num mono" type="number" inputmode="numeric" min="1" max="99" value="1" aria-label="시작 번호" />
                <span>번부터</span>
                <input id="nc-count" class="cs-input cs-input--num mono" type="number" inputmode="numeric" min="1" max="99" value="25" aria-label="인원" />
                <span>명</span>
                <span class="cs-desc cs-num__span" data-num-span aria-live="polite"></span>
              </div>
              <button type="button" class="cs-link" data-num-free>번호가 띄엄띄엄이에요</button>
            </div>
            <div class="cs-field" data-num-free-box hidden>
              <label for="nc-list">번호 직접 쓰기</label>
              <input id="nc-list" class="cs-input mono" type="text" autocomplete="off" placeholder="1-20, 51-55, 60" />
              <p class="cs-desc">쉼표로 나누고, 붙은 번호는 1-20처럼 빼기표로 써요.</p>
              <button type="button" class="cs-link" data-num-simple-back>간단히 쓰기</button>
            </div>
            <p class="cs-num-preview" data-num-preview aria-live="polite"></p>
            <p class="cs-num-problem" data-num-problem role="alert" hidden></p>
            <p class="form-error" data-error role="alert" hidden></p>
            <button type="submit" class="nbtn nbtn--dark" data-make-class>반 만들기</button>
          </form>
        </section>
      </aside>

      ${
        showZone
          ? `<section class="cs-zone" aria-labelledby="cs-zone-title">
               <p class="cs-zone__kicker">조심해서 쓰는 설정</p>
               <h3 class="cs-zone__title" id="cs-zone-title">반 정리${cur ? ` <span class="cs-zone__which">· ${esc(cur.name)}</span>` : ''}</h3>
               ${
                 cur
                   ? `${cur.deleting ? '<p class="cs-zone__warn">반 삭제가 끝나지 않았어요. [반 삭제]를 다시 누르면 남은 것을 이어서 지워요. 그동안 학생은 들어올 수 없어요.</p>' : ''}
                      <div class="cs-zone__item">
                        <button type="button" class="nbtn cs-zone__btn" data-archive="${esc(cur.classCode)}">보관하기</button>
                        <p class="cs-zone__desc">학년이 끝난 반을 목록에서 숨겨요. 언제든 되살릴 수 있어요.</p>
                      </div>
                      <div class="cs-zone__item">
                        <button type="button" class="nbtn cs-zone__btn cs-danger" data-delete="${esc(cur.classCode)}">${TRASH_ICON}반 삭제</button>
                        <p class="cs-zone__desc">반과 학생, 감상 기록을 모두 지워요. 되돌릴 수 없어요.</p>
                      </div>`
                   : ''
               }
               ${
                 archived.length
                   ? `<div class="cs-archived">
                        <button type="button" class="cs-archived__toggle" data-archived-toggle aria-expanded="false" aria-controls="cs-archived-list">
                          <span aria-hidden="true">▸</span> 보관한 반 (${archived.length})
                        </button>
                        <ul class="cs-archived__list" id="cs-archived-list" hidden>
                          ${archived
                            .map(
                              (c) => `<li class="cs-archived__item">
                                <span class="cs-class__name">${esc(c.name)}</span>
                                <span class="cs-class__meta">${esc(c.gradeLevel)}학년 · <span class="mono">${esc(c.classCode)}</span> · ${esc(c.studentCount ?? 0)}명</span>
                                <span class="cs-archived__actions">
                                  <button type="button" class="nbtn nbtn--small" data-unarchive="${esc(c.classCode)}">되살리기</button>
                                  <button type="button" class="nbtn nbtn--small cs-danger" data-delete="${esc(c.classCode)}">${TRASH_ICON}반 삭제</button>
                                </span>
                              </li>`,
                            )
                            .join('')}
                        </ul>
                      </div>`
                   : ''
               }
             </section>`
          : ''
      }
    </div>`

  const form = panel.querySelector('#cs-new-form')
  const toggleBtn = panel.querySelector('[data-new-toggle]')
  const codeInput = panel.querySelector('#nc-code')
  const nameInput = panel.querySelector('#nc-name')
  const error = panel.querySelector('[data-error]')
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

  function setNewOpen(open) {
    newOpen = open
    form.hidden = !open
    toggleBtn.setAttribute('aria-expanded', String(open))
    toggleBtn.querySelector('span').textContent = open ? '−' : '+'
    if (open) nameInput.focus()
  }
  toggleBtn.addEventListener('click', () => setNewOpen(!newOpen))

  // 방금 만든 반: [학생 보기] [로그인 카드 인쇄]
  panel.querySelector('[data-go-students]')?.addEventListener('click', () => ctx.openTab('tab-students'))
  panel.querySelector('[data-print-made]')?.addEventListener('click', () =>
    openPrintCards({ classCode: created.classCode, name: created.name }, created.numbers.map((number) => ({ number, pin: '1234' }))),
  )

  panel.querySelector('[data-copy]')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(cur.classCode)
      ctx.notify(`반 코드 ${cur.classCode}를 복사했어요.`)
    } catch {
      // 복사가 막힌 브라우저: 글자를 골라 둠
      const range = document.createRange()
      range.selectNodeContents(panel.querySelector('[data-code]'))
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      ctx.notify('복사가 막혀 있어요. 골라 둔 반 코드를 Ctrl+C로 복사해 주세요.')
    }
  })
  panel.querySelectorAll('[data-class]').forEach((b) => b.addEventListener('click', () => switchClass(b.dataset.class)))

  // 내 반 "학생 n명": 저장된 숫자 대신 실제 학생 수
  for (const el of panel.querySelectorAll('[data-student-count]')) {
    countStudents(el.dataset.studentCount)
      .then((n) => (el.textContent = n))
      .catch((err) => console.error(err))
  }

  // ── 반 정리: 보관하기 · 되살리기 · 반 삭제
  const findClass = (code) => [...classes, ...archived].find((c) => c.classCode === code)
  panel.querySelector('[data-archived-toggle]')?.addEventListener('click', (e) => {
    const btn = e.currentTarget
    const list = panel.querySelector('#cs-archived-list')
    list.hidden = !list.hidden
    btn.setAttribute('aria-expanded', String(!list.hidden))
    btn.querySelector('span').textContent = list.hidden ? '▸' : '▾'
  })
  panel.querySelectorAll('[data-archive]').forEach((b) =>
    b.addEventListener('click', async () => {
      const c = findClass(b.dataset.archive)
      const ok = await confirmBox({
        title: `「${c.name}」 반을 보관할까요?`,
        message: '목록에서 숨기고, 그동안 학생은 들어올 수 없어요. 기록은 지우지 않아요. [반 설정]의 "보관한 반"에서 언제든 되살릴 수 있어요.',
        ok: '보관하기',
      })
      if (!ok) return
      b.disabled = true
      try {
        await setClassArchived(c.classCode, true)
        ctx.notify(`「${c.name}」 반을 보관했어요.`)
        ctx.setLeaveGuard?.(null)
        await ctx.reloadClasses(null)
      } catch (err) {
        console.error(err)
        ctx.notify('보관하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
        b.disabled = false
      }
    }),
  )
  panel.querySelectorAll('[data-unarchive]').forEach((b) =>
    b.addEventListener('click', async () => {
      const c = findClass(b.dataset.unarchive)
      b.disabled = true
      try {
        await setClassArchived(c.classCode, false)
        ctx.notify(`「${c.name}」 반을 되살렸어요.`)
        ctx.setLeaveGuard?.(null)
        await ctx.reloadClasses(c.classCode)
      } catch (err) {
        console.error(err)
        ctx.notify('되살리지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.')
        b.disabled = false
      }
    }),
  )
  panel.querySelectorAll('[data-delete]').forEach((b) =>
    b.addEventListener('click', async () => {
      const c = findClass(b.dataset.delete)
      const result = await openDeleteClassDialog(c, ctx)
      if (!result) return
      ctx.notify(`${c.name}을(를) 삭제했어요`)
      ctx.setLeaveGuard?.(null)
      await ctx.reloadClasses(null, { first: true }) // 남은 첫 반 (없으면 [새 반 만들기]가 펼쳐짐)
    }),
  )

  // ── 새 반 만들기: 학생 번호 (간단히: 시작 번호 + 인원 / 띄엄띄엄: 직접 쓰기)
  const simpleBox = form.querySelector('[data-num-simple]')
  const freeBox = form.querySelector('[data-num-free-box]')
  const startInput = form.querySelector('#nc-start')
  const countInput = form.querySelector('#nc-count')
  const listInput = form.querySelector('#nc-list')
  const numSpan = form.querySelector('[data-num-span]')
  const preview = form.querySelector('[data-num-preview]')
  const problem = form.querySelector('[data-num-problem]')
  const makeBtn = form.querySelector('[data-make-class]')
  let freeMode = false

  /** 지금 넣은 학생 번호 { numbers, problems } — 잘못 쓴 곳은 올리브색 굵은 글씨, [반 만들기] 막기 */
  function readNumbers() {
    const r = freeMode ? parseNumberList(listInput.value) : rangeNumbers(startInput.value, countInput.value)
    numSpan.textContent = !freeMode && r.numbers.length ? `${spans(r.numbers)}번` : ''
    preview.textContent = freeMode && r.numbers.length && !r.problems.length ? `만들 번호: ${spans(r.numbers)} (모두 ${r.numbers.length}명)` : ''
    problem.innerHTML = r.problems.map((p) => `<span>${esc(p)}</span>`).join('')
    problem.hidden = !r.problems.length
    makeBtn.disabled = r.problems.length > 0
    return r
  }
  function setFreeMode(on) {
    freeMode = on
    simpleBox.hidden = on
    freeBox.hidden = !on
    if (on && !listInput.value.trim()) {
      const r = rangeNumbers(startInput.value, countInput.value)
      listInput.value = r.numbers.length ? spans(r.numbers, ', ').replace(/~/g, '-') : ''
    }
    readNumbers()
    ;(on ? listInput : startInput).focus()
  }
  form.querySelector('[data-num-free]').addEventListener('click', () => setFreeMode(true))
  form.querySelector('[data-num-simple-back]').addEventListener('click', () => setFreeMode(false))
  for (const input of [startInput, countInput, listInput]) input.addEventListener('input', readNumbers)
  readNumbers()

  codeInput.addEventListener('input', () => {
    codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  })
  panel.querySelector('[data-regen]').addEventListener('click', () => {
    codeInput.value = newClassCode()
    showError('')
  })

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    showError('')
    const classCode = codeInput.value.trim().toUpperCase()
    const name = nameInput.value.trim()
    const gradeLevel = Number(form.querySelector('input[name="grade"]:checked')?.value)
    const { numbers, problems } = readNumbers()

    if (!CODE_RE.test(classCode)) return showError('반 코드는 영문 대문자와 숫자 4~8자로 해 주세요.'), codeInput.focus()
    if (!name) return showError('반 이름을 넣어 주세요.'), nameInput.focus()
    if (![3, 4, 5, 6].includes(gradeLevel)) return showError('학년 수준을 골라 주세요.')
    if (problems.length || !numbers.length) return (freeMode ? listInput : startInput).focus()
    if (ctx.classes.some((c) => c.classCode === classCode)) return showError('이미 내 반에 있는 코드예요. [다른 코드]를 눌러 주세요.')

    makeBtn.disabled = true
    makeBtn.textContent = '만드는 중…'
    try {
      await createClass({ classCode, name, gradeLevel, teacherUid: ctx.user.uid })
    } catch (err) {
      console.error(err)
      showError(
        err?.code === 'permission-denied'
          ? '이 반 코드는 쓸 수 없어요(이미 다른 반이 쓰고 있을 수 있어요). [다른 코드]를 눌러 다시 해 주세요.'
          : '반을 만들지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.',
      )
      makeBtn.disabled = false
      makeBtn.textContent = '반 만들기'
      return
    }
    // 반은 만들어졌으니, 학생 만들기가 실패해도 새 반으로 넘어가고 안내만
    let studentError = null
    try {
      await callApi('teacher', { action: 'createStudents', classCode, numbers })
    } catch (err) {
      console.error(err)
      studentError = err.message
    }
    ctx.justCreated = { classCode, name, numbers, error: studentError }
    ctx.notify(studentError ? `「${name}」 반을 만들었어요. 학생은 만들지 못했어요.` : `${classLabel(name)}을 만들었어요. 학생 ${numbers.length}명 (${spans(numbers)}번)`)
    ctx.setLeaveGuard?.(null) // 새 반으로 바로 넘어감
    await ctx.reloadClasses(classCode) // 새 반이 선택되고 화면을 다시 그림(새 반 만들기는 접히고 결과가 보임)
  })

  // 왼쪽: 지금 고른 반의 설정
  renderClassSettings(panel.querySelector('[data-settings]'), ctx)
}
