// 편집 서랍 안의 "작품 설명" 칸 (description: 학년별 첫 글 + 질문·답, 낱말 풀이)
// - 3~4학년용 / 5~6학년용: 첫 글(lead), 질문·답(질문은 6가지 중에서 고름, 3~6개 권장)
// - 낱말 풀이: 낱말 + 뜻. 글에서 [[낱말]]로 감싼 곳이 학생 화면에서 점선 밑줄 + 말풍선
// get()은 src/lib/description.js의 normalizeDescription으로 정리한 값 (origin·sources는 서랍이 정함)
import { esc } from '../lib/dom.js'
import { QUESTIONS, MAX_QA, MAX_TERMS, normalizeDescription } from '../lib/description.js'

const GRADES = [
  ['g34', '3~4학년용'],
  ['g56', '5~6학년용'],
]

const qaRow = (q = QUESTIONS[0].q, a = '') => `
  <div class="de-qa" data-qa>
    <select class="de-q" data-q aria-label="질문">
      ${QUESTIONS.map((x) => `<option ${x.q === q ? 'selected' : ''}>${esc(x.q)}</option>`).join('')}
    </select>
    <textarea class="de-a" data-a rows="5" maxlength="1200" aria-label="답">${esc(a)}</textarea>
    <button type="button" class="de-del" data-del-row aria-label="이 질문 빼기">빼기</button>
  </div>`

const termRow = (word = '', meaning = '') => `
  <div class="de-term" data-term-row>
    <input type="text" class="de-word" data-word maxlength="20" placeholder="낱말" aria-label="낱말" value="${esc(word)}" />
    <input type="text" class="de-meaning" data-meaning maxlength="120" placeholder="쉬운 뜻" aria-label="뜻" value="${esc(meaning)}" />
    <button type="button" class="de-del" data-del-row aria-label="이 낱말 빼기">빼기</button>
  </div>`

/**
 * @param host 그릴 곳
 * @param opts.description 처음 값 (없으면 빈 칸)
 * @param opts.gradeLevel 지금 반 학년 → 그 학년 칸을 펼쳐 둠
 * @param opts.onChange 고칠 때마다
 */
export function createDescriptionEditor(host, { description, gradeLevel = 4, onChange = () => {} }) {
  const openKey = gradeLevel >= 5 ? 'g56' : 'g34'

  function draw(d) {
    host.innerHTML = `
      ${GRADES.map(
        ([key, label]) => `
        <details class="de-grade" data-grade="${key}" ${key === openKey ? 'open' : ''}>
          <summary>${label}</summary>
          <div class="aw-f"><label for="de-${key}-lead">첫 글 <span class="aw-sub">(화가 소개 + 작품 한 줄 + 다시 보게 하는 질문)</span></label>
            <textarea id="de-${key}-lead" data-lead rows="4" maxlength="600">${esc(d?.[key]?.lead ?? '')}</textarea></div>
          <p class="aw-f__title">질문 버튼 <span class="aw-sub">(누르면 답이 펼쳐져요, 3~6개)</span></p>
          <div class="de-list" data-qa-list>${(d?.[key]?.qa ?? []).map((x) => qaRow(x.q, x.a)).join('')}</div>
          <button type="button" class="aw-btn de-add" data-add-qa>+ 질문 추가</button>
        </details>`,
      ).join('')}
      <details class="de-grade" data-terms-box>
        <summary>낱말 풀이 <span class="aw-sub" data-term-count></span></summary>
        <p class="aw-hint">글에서 [[초상화]]처럼 대괄호 두 겹으로 감싼 낱말이 학생 화면에서 점선 밑줄로 보이고, 누르면 뜻이 말풍선으로 떠요.</p>
        <div class="de-list" data-term-list>${(d?.terms ?? []).map((t) => termRow(t.word, t.meaning)).join('')}</div>
        <button type="button" class="aw-btn de-add" data-add-term>+ 낱말 추가</button>
      </details>`
    refreshButtons()
  }

  function refreshButtons() {
    host.querySelectorAll('[data-grade]').forEach((g) => {
      const btn = g.querySelector('[data-add-qa]')
      if (btn) btn.disabled = g.querySelectorAll('[data-qa]').length >= MAX_QA
    })
    const terms = host.querySelectorAll('[data-term-row]').length
    host.querySelector('[data-add-term]').disabled = terms >= MAX_TERMS
    host.querySelector('[data-term-count]').textContent = `(${terms}개)`
  }

  host.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if ('addQa' in b.dataset) {
      const list = b.closest('[data-grade]').querySelector('[data-qa-list]')
      const used = new Set([...list.querySelectorAll('[data-q]')].map((s) => s.value))
      list.insertAdjacentHTML('beforeend', qaRow((QUESTIONS.find((x) => !used.has(x.q)) ?? QUESTIONS[0]).q))
      list.lastElementChild.querySelector('[data-a]').focus()
    } else if ('addTerm' in b.dataset) {
      const list = host.querySelector('[data-term-list]')
      list.insertAdjacentHTML('beforeend', termRow())
      list.lastElementChild.querySelector('[data-word]').focus()
    } else if ('delRow' in b.dataset) {
      b.closest('[data-qa], [data-term-row]').remove()
    } else return
    refreshButtons()
    onChange()
  })
  host.addEventListener('input', onChange)
  host.addEventListener('change', onChange)

  /** 지금 칸의 값 (정리한 것) */
  function get() {
    const grade = (key) => {
      const g = host.querySelector(`[data-grade="${key}"]`)
      return {
        lead: g.querySelector('[data-lead]').value,
        qa: [...g.querySelectorAll('[data-qa]')].map((row) => ({ q: row.querySelector('[data-q]').value, a: row.querySelector('[data-a]').value })),
      }
    }
    const terms = [...host.querySelectorAll('[data-term-row]')].map((row) => ({
      word: row.querySelector('[data-word]').value,
      meaning: row.querySelector('[data-meaning]').value,
    }))
    const d = normalizeDescription({ g34: grade('g34'), g56: grade('g56'), terms })
    const { origin: _o, sources: _s, ...rest } = d
    return rest
  }

  draw(description)
  return {
    get,
    set(d) {
      draw(d)
      onChange()
    },
  }
}

/** 두 설명이 내용이 같은지 (origin·sources는 빼고 비교) */
export function sameDescription(a, b) {
  const pick = (d) => JSON.stringify({ g34: d?.g34 ?? { lead: '', qa: [] }, g56: d?.g56 ?? { lead: '', qa: [] }, terms: d?.terms ?? [] })
  return pick(a) === pick(b)
}
