// [반 설정] 탭 (기능명세 5-2) — 넓은 화면은 왼쪽 2/3 · 오른쪽 1/3, 900px보다 좁으면 오른쪽 칸이 위로
// - 왼쪽: 선택한 반의 설정 (classSettings.js: 작품 고르기 화면 · 갤러리 · 루미 대화 횟수 · 저장 막대)
// - 오른쪽: 반 관리
//   · 내 반: 지금 반은 이름·학년·반 코드(크게, 복사)·학생 수, 반이 여러 개면 목록 → 누르면 그 반 설정이 왼쪽에 열림
//   · + 새 반 만들기: 접혀 있다가 누르면 펼쳐짐. 반을 만들면 자동으로 접히고 새 반이 선택됨
// 학생에게 보여 줄 작품은 [작품] 탭 > 우리 반에 보여 줄 작품
import { esc } from '../lib/dom.js'
import { createClass } from '../lib/store.js'
import { renderClassSettings } from './classSettings.js'

// 학생이 헷갈리는 글자(0/O, 1/I/L)를 뺀 영문 대문자+숫자
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_RE = /^[A-Z0-9]{4,8}$/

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

export function render(panel, ctx) {
  const { classes } = ctx
  const cur = ctx.currentClass
  let newOpen = !classes.length // 반이 하나도 없으면 처음부터 펼쳐 둠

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
                   <p class="cs-current__meta">${esc(cur.gradeLevel)}학년 · 학생 ${esc(cur.studentCount ?? 0)}명</p>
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
                         <span class="cs-class__meta">${esc(c.gradeLevel)}학년 · <span class="mono">${esc(c.classCode)}</span> · ${esc(c.studentCount ?? 0)}명</span>
                       </button></li>`,
                     )
                     .join('')}
                 </ul>`
              : ''
          }
        </section>

        <section class="cs-box">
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
            <p class="form-error" data-error role="alert" hidden></p>
            <button type="submit" class="nbtn nbtn--dark">반 만들기</button>
          </form>
        </section>
      </aside>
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

    if (!CODE_RE.test(classCode)) return showError('반 코드는 영문 대문자와 숫자 4~8자로 해 주세요.'), codeInput.focus()
    if (!name) return showError('반 이름을 넣어 주세요.'), nameInput.focus()
    if (![3, 4, 5, 6].includes(gradeLevel)) return showError('학년 수준을 골라 주세요.')
    if (ctx.classes.some((c) => c.classCode === classCode)) return showError('이미 내 반에 있는 코드예요. [다른 코드]를 눌러 주세요.')

    const btn = e.submitter
    if (btn) btn.disabled = true
    try {
      await createClass({ classCode, name, gradeLevel, teacherUid: ctx.user.uid })
      ctx.notify(`「${name}」 반을 만들었어요. 반 코드: ${classCode}`)
      ctx.setLeaveGuard?.(null) // 새 반으로 바로 넘어감
      await ctx.reloadClasses(classCode) // 새 반이 선택되고 화면을 다시 그림(새 반 만들기는 접힘)
    } catch (err) {
      console.error(err)
      showError(
        err?.code === 'permission-denied'
          ? '이 반 코드는 쓸 수 없어요(이미 다른 반이 쓰고 있을 수 있어요). [다른 코드]를 눌러 다시 해 주세요.'
          : '반을 만들지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.',
      )
      if (btn) btn.disabled = false
    }
  })

  // 왼쪽: 지금 고른 반의 설정
  renderClassSettings(panel.querySelector('[data-settings]'), ctx)
}
