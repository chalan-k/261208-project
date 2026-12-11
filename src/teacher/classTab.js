// [반 설정] 탭: 내 반 목록 + 새 반 만들기
// 지금 고른 반의 설정(작품 고르기 화면, 갤러리, 루미 대화 횟수)은 classSettings.js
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

export function render(panel, ctx) {
  const { classes } = ctx

  panel.innerHTML = `
    <h2>반 설정</h2>

    <div data-settings></div>

    <section class="section">
      <h3>내 반</h3>
      ${
        classes.length
          ? `<table class="table">
               <thead><tr><th scope="col">반 코드</th><th scope="col">반 이름</th><th scope="col">학년</th><th scope="col">학생 수</th></tr></thead>
               <tbody>
                 ${classes
                   .map(
                     (c) => `<tr${c.classCode === ctx.currentClass?.classCode ? ' class="is-current"' : ''}>
                       <td class="mono">${esc(c.classCode)}</td><td>${esc(c.name)}</td>
                       <td>${esc(c.gradeLevel)}학년</td><td>${esc(c.studentCount ?? 0)}명</td></tr>`,
                   )
                   .join('')}
               </tbody>
             </table>`
          : '<p class="placeholder-text">아직 만든 반이 없어요. 아래에서 반을 만들어 주세요.</p>'
      }
    </section>

    <section class="section">
      <h3>새 반 만들기</h3>
      <form class="form" id="new-class" novalidate>
        <div class="field">
          <label for="nc-code">반 코드</label>
          <div class="row">
            <input id="nc-code" class="mono input-code" type="text" maxlength="8" autocomplete="off"
                   autocapitalize="characters" spellcheck="false" value="${newClassCode()}" />
            <button type="button" class="btn btn--ghost" data-regen>다른 코드</button>
          </div>
          <p class="help">학생이 입장할 때 넣는 코드예요. 헷갈리는 글자(0, O, 1, I, L)는 빼고 만들었어요.
            <b>반을 만든 뒤에는 바꿀 수 없어요.</b></p>
        </div>

        <div class="field">
          <label for="nc-name">반 이름</label>
          <input id="nc-name" type="text" maxlength="20" placeholder="예: 4학년 2반" />
        </div>

        <fieldset class="field">
          <legend>학년 수준</legend>
          <div class="choice">
            ${[3, 4, 5, 6]
              .map(
                (g) => `<label class="choice__item"><input type="radio" name="grade" value="${g}" ${g === 4 ? 'checked' : ''}><span>${g}학년</span></label>`,
              )
              .join('')}
          </div>
          <p class="help">루미 말투와 소개 글 수준이 정해져요 (3~4학년용 / 5~6학년용).</p>
        </fieldset>

        <p class="form-error" data-error role="alert" hidden></p>
        <button type="submit" class="btn btn--primary">반 만들기</button>
      </form>
    </section>`

  const form = panel.querySelector('#new-class')
  const codeInput = panel.querySelector('#nc-code')
  const nameInput = panel.querySelector('#nc-name')
  const error = panel.querySelector('[data-error]')
  const showError = (msg) => {
    error.textContent = msg || ''
    error.hidden = !msg
  }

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
      await ctx.reloadClasses(classCode)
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

  // 지금 고른 반의 설정 (작품 고르기 화면, 갤러리, 루미 대화 횟수)
  renderClassSettings(panel.querySelector('[data-settings]'), ctx)
}
